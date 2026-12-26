import calendar
import datetime
import io
import logging
from collections import defaultdict
from decimal import Decimal
from typing import Optional
from xml.sax.saxutils import escape as xml_escape

from sqlalchemy.orm import Session

from app.models.models import (
    CategoryBudget,
    Expense,
    ExpenseCategory,
    Group,
    GroupExpense,
    GroupExpenseSplit,
    GroupMember,
    GroupSettlement,
    Income,
    IncomeCategory,
    MonthlyBudget,
    User,
)
from app.services.activity_service import create_notification_if_enabled
from app.services.recurring_scheduler import get_configured_today

logger = logging.getLogger("finmate.master_report")


def get_previous_month(today: datetime.date) -> tuple[int, int]:
    """Returns (year, month) for the completed month immediately preceding `today`."""
    if today.month == 1:
        return today.year - 1, 12
    return today.year, today.month - 1


def _currency_prefix(currency: str) -> str:
    c = (currency or "₹").strip()
    return c if c in ("₹", "$", "€", "£") else "₹"


def _pdf_currency_prefix(currency: str) -> str:
    """ReportLab built-in Helvetica works reliably with INR / ASCII prefixes."""
    c = (currency or "₹").strip()
    return "Rs. " if c in ("₹", "INR") else f"{c} "


def _pdf_safe(val: object, fallback: str = "") -> str:
    txt = str(val if val is not None else "").strip()
    return xml_escape(txt or fallback)


def build_master_report_payload(
    db: Session,
    user: User,
    month: Optional[int] = None,
    year: Optional[int] = None,
) -> dict:
    """
    Builds a comprehensive single-page Monthly Master Report containing both:
      1. Personal financial statement (income, confirmed expenses, budgets, categories, methods, entries)
      2. All active groups financial statement (aggregate totals + per-group summary, members, debts, settlements, bills)
    """
    today = get_configured_today()
    def_y, def_m = get_previous_month(today)
    target_y = int(year) if year is not None else def_y
    target_m = int(month) if month is not None else def_m

    if not (1 <= target_m <= 12) or not (2000 <= target_y <= 2100):
        raise ValueError("Invalid report month or year")

    last_day = calendar.monthrange(target_y, target_m)[1]
    s_date = datetime.date(target_y, target_m, 1)
    e_date = datetime.date(target_y, target_m, last_day)
    period_label = s_date.strftime("%B %Y")
    cur_sym = _currency_prefix(getattr(user, "preferred_currency", None) or "₹")

    inc_cats = {c.id: c.name for c in db.query(IncomeCategory).all()}
    exp_cats = {c.id: c.name for c in db.query(ExpenseCategory).all()}

    # --- 1. Personal Data ---
    incomes = (
        db.query(Income)
        .filter(
            Income.user_id == user.id,
            Income.transaction_date >= s_date,
            Income.transaction_date <= e_date,
        )
        .order_by(Income.transaction_date.desc(), Income.id.desc())
        .all()
    )
    personal_expenses = (
        db.query(Expense)
        .filter(
            Expense.user_id == user.id,
            Expense.transaction_date >= s_date,
            Expense.transaction_date <= e_date,
        )
        .order_by(Expense.transaction_date.desc(), Expense.id.desc())
        .all()
    )

    p_inc_dec = sum((Decimal(str(i.amount)) for i in incomes), Decimal("0.00"))
    p_exp_dec = sum((Decimal(str(e.amount)) for e in personal_expenses), Decimal("0.00"))
    p_net_dec = p_inc_dec - p_exp_dec

    p_cat_map: dict[str, Decimal] = defaultdict(Decimal)
    p_pm_map: dict[str, dict] = defaultdict(lambda: {"amount": Decimal("0.00"), "count": 0})
    p_expense_rows = []
    for e in personal_expenses:
        amt = Decimal(str(e.amount))
        cname = exp_cats.get(e.category_id, "Other")
        pm = e.payment_method or "Cash"
        p_cat_map[cname] += amt
        p_pm_map[pm]["amount"] += amt
        p_pm_map[pm]["count"] += 1
        p_expense_rows.append(
            {
                "id": e.id,
                "date": e.transaction_date.strftime("%Y-%m-%d"),
                "title": e.description or cname or "Expense",
                "category": cname,
                "payment_method": pm,
                "amount": round(float(amt), 2),
            }
        )

    p_income_rows = [
        {
            "id": i.id,
            "date": i.transaction_date.strftime("%Y-%m-%d"),
            "title": i.description or inc_cats.get(i.category_id, "Income"),
            "category": inc_cats.get(i.category_id, "Income"),
            "amount": round(float(i.amount), 2),
        }
        for i in incomes
    ]

    p_categories = [
        {
            "category": cname,
            "amount": round(float(val), 2),
            "percentage": round(float((val / p_exp_dec * 100) if p_exp_dec > 0 else Decimal("0")), 1),
        }
        for cname, val in sorted(p_cat_map.items(), key=lambda x: x[1], reverse=True)
    ]

    p_methods = [
        {
            "payment_method": pm,
            "count": info["count"],
            "amount": round(float(info["amount"]), 2),
            "percentage": round(float((info["amount"] / p_exp_dec * 100) if p_exp_dec > 0 else Decimal("0")), 1),
        }
        for pm, info in sorted(p_pm_map.items(), key=lambda x: x[1]["amount"], reverse=True)
    ]

    # Personal budget performance for that exact month
    mb = (
        db.query(MonthlyBudget)
        .filter(
            MonthlyBudget.user_id == user.id,
            MonthlyBudget.month == target_m,
            MonthlyBudget.year == target_y,
        )
        .first()
    )
    budget_perf: dict = {"has_budget": False, "overall": None, "categories": []}
    if mb:
        cat_budgets = db.query(CategoryBudget).filter(CategoryBudget.monthly_budget_id == mb.id).all()
        ov_lim = float(mb.total_budget or 0)
        ov_spent = round(float(p_exp_dec), 2)
        ov_pct = round((ov_spent / ov_lim * 100) if ov_lim > 0 else 0.0, 1)
        budget_perf = {
            "has_budget": True,
            "overall": {
                "budgeted": round(ov_lim, 2),
                "spent": ov_spent,
                "remaining": round(ov_lim - ov_spent, 2),
                "utilization_pct": ov_pct,
                "status": "exceeded" if ov_pct > 100 else "limit_reached" if ov_pct >= 100 else "warning" if ov_pct >= 80 else "within_budget",
            },
            "categories": [
                {
                    "category_name": exp_cats.get(cb.category_id, "Category"),
                    "budgeted": round(float(cb.budgeted_amount or 0), 2),
                    "spent": round(float(p_cat_map.get(exp_cats.get(cb.category_id, ""), Decimal("0.00"))), 2),
                    "remaining": round(float(cb.budgeted_amount or 0) - float(p_cat_map.get(exp_cats.get(cb.category_id, ""), Decimal("0.00"))), 2),
                }
                for cb in cat_budgets
            ],
        }

    # --- 2. All Active Groups Data ---
    memberships = (
        db.query(GroupMember)
        .filter(GroupMember.user_id == user.id, GroupMember.status == "active")
        .all()
    )
    user_group_ids = [m.group_id for m in memberships]
    role_by_gid = {m.group_id: m.role for m in memberships}
    groups_objs = (
        db.query(Group).filter(Group.id.in_(user_group_ids)).order_by(Group.id.asc()).all()
        if user_group_ids
        else []
    )
    all_users = {u.id: u.full_name for u in db.query(User).all()}

    total_grp_period_spend = Decimal("0.00")
    total_your_paid = Decimal("0.00")
    total_your_share = Decimal("0.00")
    total_you_owe = Decimal("0.00")
    total_you_get = Decimal("0.00")
    groups_out = []

    from app.routers.groups import calculate_net_balances

    for grp in groups_objs:
        lifetime_exp, member_balances, suggested_debts = calculate_net_balances(db, grp.id)
        my_bal_row = next((b for b in member_balances if b.user_id == user.id), None)
        my_net = Decimal(str(my_bal_row.net_balance if my_bal_row else 0.0))
        if my_net > Decimal("0.01"):
            total_you_get += my_net
        elif my_net < Decimal("-0.01"):
            total_you_owe += abs(my_net)

        period_ges = (
            db.query(GroupExpense)
            .filter(
                GroupExpense.group_id == grp.id,
                GroupExpense.status == "confirmed",
                GroupExpense.amount.isnot(None),
                GroupExpense.expense_date >= s_date,
                GroupExpense.expense_date <= e_date,
            )
            .order_by(GroupExpense.expense_date.desc(), GroupExpense.id.desc())
            .all()
        )
        ge_ids = [ge.id for ge in period_ges]
        splits_by_ge: dict[int, list] = defaultdict(list)
        if ge_ids:
            for sp in db.query(GroupExpenseSplit).filter(GroupExpenseSplit.group_expense_id.in_(ge_ids)).all():
                splits_by_ge[sp.group_expense_id].append(sp)

        grp_period_spend = Decimal("0.00")
        grp_your_paid = Decimal("0.00")
        grp_your_share = Decimal("0.00")
        bills_out = []
        for ge in period_ges:
            amt = Decimal(str(ge.amount))
            grp_period_spend += amt
            if ge.paid_by == user.id:
                grp_your_paid += amt
            my_sp = Decimal("0.00")
            for sp in splits_by_ge.get(ge.id, []):
                if sp.user_id == user.id:
                    my_sp += Decimal(str(sp.owed_amount))
            grp_your_share += my_sp
            bills_out.append(
                {
                    "id": ge.id,
                    "date": ge.expense_date.strftime("%Y-%m-%d"),
                    "title": ge.title,
                    "category": exp_cats.get(ge.category_id, "General"),
                    "paid_by": all_users.get(ge.paid_by, "Member"),
                    "payment_method": ge.payment_method or "UPI",
                    "amount": round(float(amt), 2),
                    "your_share": round(float(my_sp), 2),
                }
            )

        total_grp_period_spend += grp_period_spend
        total_your_paid += grp_your_paid
        total_your_share += grp_your_share

        raw_sets = (
            db.query(GroupSettlement)
            .filter(GroupSettlement.group_id == grp.id)
            .order_by(GroupSettlement.settled_at.desc(), GroupSettlement.id.desc())
            .all()
        )
        settlements_out = []
        for st in raw_sets:
            st_status = (st.status or "recorded").lower()
            if st_status == "cancelled":
                continue
            st_dt = st.payment_date or (st.settled_at.date() if st.settled_at else today)
            if s_date <= st_dt <= e_date:
                settlements_out.append(
                    {
                        "id": st.id,
                        "date": st_dt.strftime("%Y-%m-%d"),
                        "payer": all_users.get(st.payer_id, "Member"),
                        "receiver": all_users.get(st.receiver_id, "Member"),
                        "payment_method": st.payment_method or "UPI",
                        "status": st_status,
                        "amount": round(float(st.amount), 2),
                    }
                )

        groups_out.append(
            {
                "id": grp.id,
                "name": grp.name,
                "group_type": grp.group_type or "Friends",
                "my_role": role_by_gid.get(grp.id, "member"),
                "currency": grp.currency or cur_sym,
                "member_count": len(member_balances),
                "period_total_spend": round(float(grp_period_spend), 2),
                "period_bill_count": len(bills_out),
                "period_your_paid": round(float(grp_your_paid), 2),
                "period_your_share": round(float(grp_your_share), 2),
                "lifetime_total_spend": round(float(lifetime_exp), 2),
                "net_balance": round(float(my_net), 2),
                "members": [
                    {
                        "user_id": mb_row.user_id,
                        "name": getattr(mb_row, "user_name", None) or getattr(mb_row, "full_name", "Member"),
                        "total_paid": mb_row.total_paid,
                        "total_share": mb_row.total_share,
                        "net_balance": mb_row.net_balance,
                    }
                    for mb_row in member_balances
                ],
                "debts": [
                    {
                        "from_user_id": d["from_user_id"] if isinstance(d, dict) else d.from_user_id,
                        "from_name": (d.get("from_user_name") or d.get("from_name") or "Member") if isinstance(d, dict) else d.from_user_name,
                        "to_user_id": d["to_user_id"] if isinstance(d, dict) else d.to_user_id,
                        "to_name": (d.get("to_user_name") or d.get("to_name") or "Member") if isinstance(d, dict) else d.to_user_name,
                        "amount": float(d["amount"] if isinstance(d, dict) else d.amount),
                    }
                    for d in suggested_debts
                ],
                "bills": bills_out,
                "settlements": settlements_out,
            }
        )

    combined_outflow = p_exp_dec + total_your_share
    master_net = p_inc_dec - combined_outflow
    savings_rate = round(float((master_net / p_inc_dec * 100) if p_inc_dec > 0 else Decimal("0")), 1)

    return {
        "meta": {
            "year": target_y,
            "month": target_m,
            "period_label": period_label,
            "start_date": s_date.isoformat(),
            "end_date": e_date.isoformat(),
            "generated_at": datetime.datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC"),
            "user_id": user.id,
            "user_name": user.full_name,
            "user_email": user.email,
            "currency": cur_sym,
            "is_verified_session": True,
        },
        "overview": {
            "total_income": round(float(p_inc_dec), 2),
            "personal_expenses": round(float(p_exp_dec), 2),
            "group_expense_share": round(float(total_your_share), 2),
            "combined_expenses": round(float(combined_outflow), 2),
            "net_savings": round(float(master_net), 2),
            "savings_rate": savings_rate,
            "total_group_spend": round(float(total_grp_period_spend), 2),
            "total_you_owe": round(float(total_you_owe), 2),
            "total_you_get_back": round(float(total_you_get), 2),
            "active_groups_count": len(groups_out),
        },
        "personal": {
            "total_income": round(float(p_inc_dec), 2),
            "total_expenses": round(float(p_exp_dec), 2),
            "net_savings": round(float(p_net_dec), 2),
            "category_breakdown": p_categories,
            "payment_method_breakdown": p_methods,
            "budget_performance": budget_perf,
            "incomes": p_income_rows,
            "expenses": p_expense_rows,
        },
        "groups_summary": {
            "group_count": len(groups_out),
            "total_group_spend": round(float(total_grp_period_spend), 2),
            "total_your_paid": round(float(total_your_paid), 2),
            "total_your_share": round(float(total_your_share), 2),
            "total_you_owe": round(float(total_you_owe), 2),
            "total_you_get_back": round(float(total_you_get), 2),
        },
        "groups": groups_out,
    }


def render_master_report_pdf(payload: dict) -> bytes:
    """Renders the complete Personal + All Groups Monthly Master Report as a formatted PDF."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import letter
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    meta = payload["meta"]
    ov = payload["overview"]
    pers = payload["personal"]
    gs = payload["groups_summary"]
    groups = payload["groups"]
    cur = _pdf_currency_prefix(meta.get("currency", "₹"))

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=letter, rightMargin=36, leftMargin=36, topMargin=36, bottomMargin=42)
    elements = []
    getSampleStyleSheet()

    navy = colors.HexColor("#172554")
    teal = colors.HexColor("#0D9488")
    slate_bg = colors.HexColor("#F8FAFC")
    border_clr = colors.HexColor("#CBD5E1")

    brand_style = ParagraphStyle(name="MRBrand", fontName="Helvetica-Bold", fontSize=17, leading=20, textColor=colors.white)
    tagline_style = ParagraphStyle(name="MRTag", fontName="Helvetica", fontSize=9.5, leading=13, textColor=colors.HexColor("#CCFBF1"))
    meta_style = ParagraphStyle(name="MRMeta", fontName="Helvetica", fontSize=9, leading=13, textColor=colors.HexColor("#334155"))
    cell_style = ParagraphStyle(name="MRCell", fontName="Helvetica", fontSize=8.3, leading=11, textColor=colors.HexColor("#0F172A"))
    sec_style = ParagraphStyle(name="MRSec", fontName="Helvetica-Bold", fontSize=12, leading=16, textColor=navy, spaceBefore=8, spaceAfter=6)
    sub_style = ParagraphStyle(name="MRSub", fontName="Helvetica-Bold", fontSize=10, leading=14, textColor=teal, spaceBefore=6, spaceAfter=4)

    banner = Table(
        [
            [
                Paragraph("FINMATE", brand_style),
                Paragraph(
                    "MONTHLY MASTER REPORT",
                    ParagraphStyle(name="MRTitleR", fontName="Helvetica-Bold", fontSize=11, alignment=2, textColor=colors.white),
                ),
            ],
            [
                Paragraph("Personal + All Groups Consolidated Statement", tagline_style),
                Paragraph(
                    f"{meta['period_label']} ({meta['start_date']} to {meta['end_date']})",
                    ParagraphStyle(name="MRDateR", fontName="Helvetica", fontSize=9, alignment=2, textColor=colors.HexColor("#E2E8F0")),
                ),
            ],
        ],
        colWidths=[270, 270],
    )
    banner.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), navy),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 8),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
                ("LEFTPADDING", (0, 0), (-1, -1), 12),
                ("RIGHTPADDING", (0, 0), (-1, -1), 12),
                ("LINEBELOW", (0, 1), (-1, 1), 2.5, teal),
            ]
        )
    )
    elements.append(banner)
    elements.append(Spacer(1, 8))
    elements.append(
        Paragraph(
            f"<b>Account Holder:</b> {_pdf_safe(meta.get('user_name'), 'Member')} ({_pdf_safe(meta.get('user_email'))}) &nbsp;&nbsp;|&nbsp;&nbsp; <b>Generated:</b> {_pdf_safe(meta.get('generated_at'))}",
            meta_style,
        )
    )
    elements.append(Spacer(1, 10))

    # Executive Overview
    elements.append(Paragraph("Executive Master Overview", sec_style))
    ov_rows = [
        ["Metric", "Amount"],
        ["Personal Income", f"{cur}{ov['total_income']:,.2f}"],
        ["Personal Expenses", f"{cur}{ov['personal_expenses']:,.2f}"],
        ["Your Share Across All Groups", f"{cur}{ov['group_expense_share']:,.2f}"],
        ["Combined Outflow (Personal + Group Share)", f"{cur}{ov['combined_expenses']:,.2f}"],
        ["Net Monthly Position", f"{cur}{ov['net_savings']:,.2f} ({ov['savings_rate']}%)"],
        ["Total You Owe Across Groups", f"{cur}{ov['total_you_owe']:,.2f}"],
        ["Total Receivable Across Groups", f"{cur}{ov['total_you_get_back']:,.2f}"],
    ]
    t_ov = Table(ov_rows, colWidths=[300, 240], repeatRows=1)
    t_ov.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), navy),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("GRID", (0, 0), (-1, -1), 0.5, border_clr),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, slate_bg]),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    elements.append(t_ov)
    elements.append(Spacer(1, 12))

    # Section 1: Personal Report
    elements.append(Paragraph("1. Personal Financial Report", sec_style))
    if pers["category_breakdown"]:
        cat_rows = [["Category", "Amount", "Share (%)"]]
        for c in pers["category_breakdown"]:
            cat_rows.append([c["category"], f"{cur}{c['amount']:,.2f}", f"{c['percentage']}%"])
        t_cat = Table(cat_rows, colWidths=[240, 160, 140], repeatRows=1)
        t_cat.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), teal),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                    ("GRID", (0, 0), (-1, -1), 0.5, border_clr),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, slate_bg]),
                ]
            )
        )
        elements.append(t_cat)
        elements.append(Spacer(1, 10))

    if pers["incomes"]:
        elements.append(Paragraph(f"Personal Income Entries ({len(pers['incomes'])})", sub_style))
        inc_rows = [["Date", "Description", "Category", "Amount"]]
        for i in pers["incomes"]:
            inc_rows.append([i["date"], Paragraph(_pdf_safe(i.get("title"), "Income"), cell_style), i["category"], f"+{cur}{i['amount']:,.2f}"])
        t_inc = Table(inc_rows, colWidths=[72, 248, 110, 110], repeatRows=1)
        t_inc.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), navy),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 8.3),
                    ("GRID", (0, 0), (-1, -1), 0.5, border_clr),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, slate_bg]),
                ]
            )
        )
        elements.append(t_inc)
        elements.append(Spacer(1, 10))

    elements.append(Paragraph(f"Personal Expense Entries ({len(pers['expenses'])})", sub_style))
    exp_rows = [["Date", "Description", "Category", "Method", "Amount"]]
    for e in pers["expenses"]:
        exp_rows.append([e["date"], Paragraph(_pdf_safe(e.get("title"), "Expense"), cell_style), e["category"], e["payment_method"], f"{cur}{e['amount']:,.2f}"])
    if len(exp_rows) == 1:
        exp_rows.append(["-", "No personal expenses in this month", "-", "-", f"{cur}0.00"])
    t_pexp = Table(exp_rows, colWidths=[70, 200, 90, 80, 100], repeatRows=1)
    t_pexp.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), navy),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8.2),
                ("GRID", (0, 0), (-1, -1), 0.5, border_clr),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, slate_bg]),
            ]
        )
    )
    elements.append(t_pexp)
    elements.append(Spacer(1, 14))

    # Section 2: All Groups Report
    elements.append(Paragraph(f"2. All Groups Financial Report ({gs['group_count']} Active Groups)", sec_style))
    if not groups:
        elements.append(Paragraph("No active groups during this period.", meta_style))
    else:
        for grp in groups:
            g_cur = _pdf_currency_prefix(grp.get("currency", "₹"))
            bal_word = "Get back" if grp["net_balance"] > 0.01 else "Owe" if grp["net_balance"] < -0.01 else "Settled"
            elements.append(
                Paragraph(
                    f"{_pdf_safe(grp.get('name'), 'Group')} ({_pdf_safe(grp.get('group_type'), 'Friends')}) — Period Spend: {g_cur}{grp['period_total_spend']:,.2f} | Your Share: {g_cur}{grp['period_your_share']:,.2f} | Net: {bal_word} {g_cur}{abs(grp['net_balance']):,.2f}",
                    sub_style,
                )
            )
            mb_rows = [["Member", "Lifetime Paid", "Lifetime Share", "Net Balance"]]
            for m in grp["members"]:
                sign = "+" if m["net_balance"] >= 0 else "-"
                mb_rows.append([m["name"], f"{g_cur}{m['total_paid']:,.2f}", f"{g_cur}{m['total_share']:,.2f}", f"{sign}{g_cur}{abs(m['net_balance']):,.2f}"])
            t_mb = Table(mb_rows, colWidths=[180, 120, 120, 120], repeatRows=1)
            t_mb.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, 0), teal),
                        ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
                        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                        ("FONTSIZE", (0, 0), (-1, -1), 8.2),
                        ("GRID", (0, 0), (-1, -1), 0.5, border_clr),
                        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, slate_bg]),
                    ]
                )
            )
            elements.append(t_mb)
            elements.append(Spacer(1, 6))

            if grp["bills"]:
                gb_rows = [["Date", "Bill", "Paid By", "Total", "Your Share"]]
                for gb in grp["bills"]:
                    gb_rows.append([gb["date"], Paragraph(_pdf_safe(gb.get("title"), "Group bill"), cell_style), _pdf_safe(gb.get("paid_by"), "Member"), f"{g_cur}{gb['amount']:,.2f}", f"{g_cur}{gb['your_share']:,.2f}"])
                t_gb = Table(gb_rows, colWidths=[70, 210, 90, 85, 85], repeatRows=1)
                t_gb.setStyle(
                    TableStyle(
                        [
                            ("BACKGROUND", (0, 0), (-1, 0), navy),
                            ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
                            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                            ("FONTSIZE", (0, 0), (-1, -1), 8),
                            ("GRID", (0, 0), (-1, -1), 0.5, border_clr),
                            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, slate_bg]),
                        ]
                    )
                )
                elements.append(t_gb)
                elements.append(Spacer(1, 10))

    def _footer(canvas, doc_obj):
        canvas.saveState()
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(colors.HexColor("#64748B"))
        canvas.drawString(36, 22, "FinMate | Authenticated Monthly Master Report | Private Statement")
        canvas.drawRightString(letter[0] - 36, 22, f"Page {doc_obj.page}")
        canvas.restoreState()

    doc.build(elements, onFirstPage=_footer, onLaterPages=_footer)
    return buffer.getvalue()


def dispatch_monthly_master_reports(
    db: Session,
    current_date: Optional[datetime.date] = None,
    force: bool = False,
    target_user_id: Optional[int] = None,
) -> dict:
    """
    Runs automatically in the background scheduler on the 1st day of every month
    (in the configured app timezone). Sends In-App + Firebase Push + WhatsApp
    notifications once per user per (year, month) via idempotent dedupe_key.
    """
    today = current_date or get_configured_today()
    if not force and today.day != 1:
        return {"ran": False, "reason": "not_first_day", "date": today.isoformat(), "sent": 0}

    target_y, target_m = get_previous_month(today)
    last_day = calendar.monthrange(target_y, target_m)[1]
    s_date = datetime.date(target_y, target_m, 1)
    e_date = datetime.date(target_y, target_m, last_day)
    period_label = s_date.strftime("%B %Y")

    uq = db.query(User).filter(User.is_active == True, User.is_guest == False)
    if target_user_id is not None:
        uq = uq.filter(User.id == target_user_id)
    users = uq.all()

    sent_cnt = 0
    for u in users:
        dedupe = f"master_report:{u.id}:{target_y:04d}-{target_m:02d}"
        cur_sym = _currency_prefix(getattr(u, "preferred_currency", None) or "₹")

        p_exp = sum(
            (
                Decimal(str(e.amount))
                for e in db.query(Expense)
                .filter(
                    Expense.user_id == u.id,
                    Expense.transaction_date >= s_date,
                    Expense.transaction_date <= e_date,
                )
                .all()
            ),
            Decimal("0.00"),
        )
        p_inc = sum(
            (
                Decimal(str(i.amount))
                for i in db.query(Income)
                .filter(
                    Income.user_id == u.id,
                    Income.transaction_date >= s_date,
                    Income.transaction_date <= e_date,
                )
                .all()
            ),
            Decimal("0.00"),
        )

        g_ids = [
            gm.group_id
            for gm in db.query(GroupMember)
            .filter(GroupMember.user_id == u.id, GroupMember.status == "active")
            .all()
        ]
        g_share = Decimal("0.00")
        if g_ids:
            ge_ids = [
                ge.id
                for ge in db.query(GroupExpense)
                .filter(
                    GroupExpense.group_id.in_(g_ids),
                    GroupExpense.status == "confirmed",
                    GroupExpense.amount.isnot(None),
                    GroupExpense.expense_date >= s_date,
                    GroupExpense.expense_date <= e_date,
                )
                .all()
            ]
            if ge_ids:
                g_share = sum(
                    (
                        Decimal(str(sp.owed_amount))
                        for sp in db.query(GroupExpenseSplit)
                        .filter(
                            GroupExpenseSplit.group_expense_id.in_(ge_ids),
                            GroupExpenseSplit.user_id == u.id,
                        )
                        .all()
                    ),
                    Decimal("0.00"),
                )

        net = p_inc - (p_exp + g_share)
        action_url = f"/master-report?year={target_y}&month={target_m:02d}"
        title = f"{period_label} Master Report Ready"
        msg = (
            f"Personal: {cur_sym}{float(p_exp):,.0f} | Group share: {cur_sym}{float(g_share):,.0f} | "
            f"Net: {cur_sym}{float(net):,.0f}. Open in FinMate to view & download PDF."
        )
        note = create_notification_if_enabled(
            db=db,
            user_id=u.id,
            title=title,
            message=msg,
            notif_type="master_report",
            action_url=action_url,
            dedupe_key=dedupe,
        )
        if note:
            sent_cnt += 1

    if sent_cnt > 0:
        db.commit()

    return {
        "ran": True,
        "date": today.isoformat(),
        "report_month": f"{target_y:04d}-{target_m:02d}",
        "sent": sent_cnt,
    }
