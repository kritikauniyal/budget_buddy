import io
import csv
import calendar
import datetime
from decimal import Decimal
from collections import defaultdict
from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.database import get_db
from app.models.models import (
    Income,
    Expense,
    IncomeCategory,
    ExpenseCategory,
    User,
    Group,
    GroupMember,
    GroupExpense,
    GroupExpenseSplit,
    GroupSettlement,
)
from app.dependencies.auth import get_current_user, get_current_user_from_header_or_query
from app.services.recurring_scheduler import get_configured_today

router = APIRouter(prefix="/api/reports", tags=["Reports & Analytics"])


class ReportSummary(BaseModel):
    mode: str = "personal"  # personal, groups, combined
    total_income: float
    total_expenses: float
    personal_expenses: float = 0.0
    group_expense_share: float = 0.0
    net_savings: float
    savings_rate: float
    transaction_count: int
    period: str
    start_date: str
    end_date: str
    average_daily_expense: float = 0.0
    highest_category: str = "None"


class ReportCategoryItem(BaseModel):
    category: str
    type: str
    amount: float
    percentage: float


class ReportPaymentMethodItem(BaseModel):
    payment_method: str
    amount: float
    percentage: float
    count: int


class FullReportData(BaseModel):
    summary: ReportSummary
    category_breakdown: List[ReportCategoryItem]
    payment_method_breakdown: List[ReportPaymentMethodItem] = []
    period_series: List[dict] = []
    comparison: dict = {}
    incomes: List[dict]
    expenses: List[dict]
    group_analytics: Optional[dict] = None


def _resolve_report_range(
    period: str,
    month: Optional[int],
    year: Optional[int],
    start_date: Optional[str],
    end_date: Optional[str],
) -> tuple[datetime.date, datetime.date, datetime.date, datetime.date]:
    """
    Returns (s_date, e_date, prev_s_date, prev_e_date) respecting Daily, Monthly, Yearly, Custom
    and backward-compatible period keys ('today', 'this_week', 'this_month', 'last_month').
    """
    today = get_configured_today()
    p = (period or "monthly").lower().strip()

    if p in ("daily", "today"):
        s = today
        if start_date:
            try:
                s = datetime.datetime.strptime(start_date, "%Y-%m-%d").date()
            except ValueError:
                pass
        prev = s - datetime.timedelta(days=1)
        return s, s, prev, prev

    if p == "this_week":
        s = today - datetime.timedelta(days=today.weekday())
        e = today
        prev_e = s - datetime.timedelta(days=1)
        prev_s = prev_e - datetime.timedelta(days=6)
        return s, e, prev_s, prev_e

    if p in ("yearly", "year"):
        y = year or today.year
        s = datetime.date(y, 1, 1)
        e = datetime.date(y, 12, 31)
        return s, e, datetime.date(y - 1, 1, 1), datetime.date(y - 1, 12, 31)

    if p == "custom" and start_date and end_date:
        try:
            s = datetime.datetime.strptime(start_date, "%Y-%m-%d").date()
            e = datetime.datetime.strptime(end_date, "%Y-%m-%d").date()
            if e < s:
                raise HTTPException(status_code=400, detail="end_date cannot be before start_date")
            span = (e - s).days + 1
            prev_e = s - datetime.timedelta(days=1)
            prev_s = prev_e - datetime.timedelta(days=span - 1)
            return s, e, prev_s, prev_e
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid custom date range format (expected YYYY-MM-DD)")

    if p == "last_month":
        first_this = datetime.date(today.year, today.month, 1)
        prev_e = first_this - datetime.timedelta(days=1)
        prev_s = datetime.date(prev_e.year, prev_e.month, 1)
        prev2_e = prev_s - datetime.timedelta(days=1)
        prev2_s = datetime.date(prev2_e.year, prev2_e.month, 1)
        return prev_s, prev_e, prev2_s, prev2_e

    # Default: monthly / this_month
    target_y = year or today.year
    target_m = month or today.month
    last_d = calendar.monthrange(target_y, target_m)[1]
    s = datetime.date(target_y, target_m, 1)
    e = datetime.date(target_y, target_m, last_d)
    prev_e = s - datetime.timedelta(days=1)
    prev_s = datetime.date(prev_e.year, prev_e.month, 1)
    return s, e, prev_s, prev_e


@router.get("/data", response_model=FullReportData)
def get_report_data(
    period: str = "this_month",
    mode: str = Query("personal", description="personal | groups | combined"),
    month: Optional[int] = None,
    year: Optional[int] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    group_id: Optional[int] = None,
    category: Optional[str] = None,
    payment_method: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user = current_user
    clean_mode = (mode or "personal").lower().strip()
    if clean_mode not in ("personal", "groups", "combined"):
        clean_mode = "personal"

    # Guest users can only report on groups they belong to
    if user.is_guest and clean_mode == "personal":
        clean_mode = "groups"

    s_date, e_date, prev_s, prev_e = _resolve_report_range(period, month, year, start_date, end_date)
    num_days = max(1, (e_date - s_date).days + 1)

    inc_cats = {c.id: c.name for c in db.query(IncomeCategory).all()}
    exp_cats = {c.id: c.name for c in db.query(ExpenseCategory).all()}

    cat_filter = category.strip().lower() if category and category.strip() else None
    pm_filter = payment_method.strip().lower() if payment_method and payment_method.strip() else None

    # 1. Personal Financial Data (strictly empty if mode == 'groups' or user is guest)
    incomes = []
    personal_expenses = []
    prev_personal_expenses = []
    prev_incomes = []

    if clean_mode in ("personal", "combined") and not user.is_guest:
        incomes = db.query(Income).filter(
            Income.user_id == user.id,
            Income.transaction_date >= s_date,
            Income.transaction_date <= e_date,
        ).all()
        prev_incomes = db.query(Income).filter(
            Income.user_id == user.id,
            Income.transaction_date >= prev_s,
            Income.transaction_date <= prev_e,
        ).all()

        p_exp_all = db.query(Expense).filter(
            Expense.user_id == user.id,
            Expense.transaction_date >= s_date,
            Expense.transaction_date <= e_date,
        ).all()
        for e in p_exp_all:
            cname = exp_cats.get(e.category_id, "Other")
            pm = (e.payment_method or "Cash")
            if cat_filter and cname.lower() != cat_filter:
                continue
            if pm_filter and pm.lower() != pm_filter:
                continue
            personal_expenses.append(e)

        prev_p_all = db.query(Expense).filter(
            Expense.user_id == user.id,
            Expense.transaction_date >= prev_s,
            Expense.transaction_date <= prev_e,
        ).all()
        for e in prev_p_all:
            cname = exp_cats.get(e.category_id, "Other")
            pm = (e.payment_method or "Cash")
            if cat_filter and cname.lower() != cat_filter:
                continue
            if pm_filter and pm.lower() != pm_filter:
                continue
            prev_personal_expenses.append(e)

    tot_inc = sum((Decimal(str(i.amount)) for i in incomes), Decimal("0.00"))
    tot_personal_exp = sum((Decimal(str(e.amount)) for e in personal_expenses), Decimal("0.00"))
    prev_tot_inc = sum((Decimal(str(i.amount)) for i in prev_incomes), Decimal("0.00"))
    prev_tot_personal = sum((Decimal(str(e.amount)) for e in prev_personal_expenses), Decimal("0.00"))

    # 2. Group Financial Data (confirmed GroupExpense ONLY; never pending_amount or cancelled!)
    memberships = db.query(GroupMember).filter(
        GroupMember.user_id == user.id,
        GroupMember.status == "active",
    ).all()
    user_group_ids = [m.group_id for m in memberships]

    if group_id is not None:
        if group_id not in user_group_ids:
            raise HTTPException(status_code=403, detail="You are not an active member of this group")
        target_group_ids = [group_id]
    else:
        target_group_ids = user_group_ids

    all_user_groups = db.query(Group).filter(Group.id.in_(user_group_ids)).all() if user_group_ids else []
    group_map = {g.id: g for g in all_user_groups}

    confirmed_group_exps = []
    prev_confirmed_group_exps = []
    splits_by_exp = defaultdict(list)
    user_map = {}
    group_settlements = []

    if clean_mode in ("groups", "combined") and target_group_ids:
        raw_ge = db.query(GroupExpense).filter(
            GroupExpense.group_id.in_(target_group_ids),
            GroupExpense.status == "confirmed",
            GroupExpense.amount.isnot(None),
            GroupExpense.expense_date >= s_date,
            GroupExpense.expense_date <= e_date,
        ).order_by(GroupExpense.expense_date.desc(), GroupExpense.id.desc()).all()

        for ge in raw_ge:
            cname = exp_cats.get(ge.category_id, "General")
            pm = (ge.payment_method or "UPI")
            if cat_filter and cname.lower() != cat_filter:
                continue
            if pm_filter and pm.lower() != pm_filter:
                continue
            confirmed_group_exps.append(ge)

        raw_prev_ge = db.query(GroupExpense).filter(
            GroupExpense.group_id.in_(target_group_ids),
            GroupExpense.status == "confirmed",
            GroupExpense.amount.isnot(None),
            GroupExpense.expense_date >= prev_s,
            GroupExpense.expense_date <= prev_e,
        ).all()
        for ge in raw_prev_ge:
            cname = exp_cats.get(ge.category_id, "General")
            pm = (ge.payment_method or "UPI")
            if cat_filter and cname.lower() != cat_filter:
                continue
            if pm_filter and pm.lower() != pm_filter:
                continue
            prev_confirmed_group_exps.append(ge)

        all_ge_ids = [ge.id for ge in confirmed_group_exps] + [ge.id for ge in prev_confirmed_group_exps]
        if all_ge_ids:
            for sp in db.query(GroupExpenseSplit).filter(GroupExpenseSplit.group_expense_id.in_(all_ge_ids)).all():
                splits_by_exp[sp.group_expense_id].append(sp)

        user_map = {u.id: u.full_name for u in db.query(User).all()}

        raw_setls = db.query(GroupSettlement).filter(
            GroupSettlement.group_id.in_(target_group_ids)
        ).order_by(GroupSettlement.settled_at.desc()).all()
        for s in raw_setls:
            s_date_val = s.payment_date or (s.settled_at.date() if s.settled_at else today)
            if s_date <= s_date_val <= e_date:
                group_settlements.append(s)

    # Calculate Group Contributions, My Shares, and Balances (without double counting settlements!)
    total_group_spend = Decimal("0.00")
    my_group_share = Decimal("0.00")
    my_group_paid = Decimal("0.00")
    prev_my_group_share = Decimal("0.00")
    member_contrib = defaultdict(lambda: {"paid": Decimal("0.00"), "share": Decimal("0.00"), "sent": Decimal("0.00"), "recv": Decimal("0.00")})

    group_exp_rows = []
    for ge in confirmed_group_exps:
        amt = Decimal(str(ge.amount))
        total_group_spend += amt
        if ge.paid_by == user.id:
            my_group_paid += amt
        member_contrib[ge.paid_by]["paid"] += amt

        my_sp_amt = Decimal("0.00")
        for sp in splits_by_exp.get(ge.id, []):
            o_amt = Decimal(str(sp.owed_amount))
            member_contrib[sp.user_id]["share"] += o_amt
            if sp.user_id == user.id:
                my_sp_amt += o_amt
                my_group_share += o_amt

        cname = exp_cats.get(ge.category_id, "General")
        group_exp_rows.append({
            "id": ge.id,
            "scope": "group_share",
            "group_id": ge.group_id,
            "group_name": group_map[ge.group_id].name if ge.group_id in group_map else "Group",
            "description": ge.title,
            "category": cname,
            "amount": float(amt),
            "my_share": float(my_sp_amt),
            "payer_name": user_map.get(ge.paid_by, "Member"),
            "payment_method": ge.payment_method or "UPI",
            "date": ge.expense_date.strftime("%Y-%m-%d"),
        })

    for ge in prev_confirmed_group_exps:
        for sp in splits_by_exp.get(ge.id, []):
            if sp.user_id == user.id:
                prev_my_group_share += Decimal(str(sp.owed_amount))

    settlement_rows = []
    for st in group_settlements:
        st_amt = Decimal(str(st.amount))
        member_contrib[st.payer_id]["sent"] += st_amt
        member_contrib[st.receiver_id]["recv"] += st_amt
        settlement_rows.append({
            "id": st.id,
            "group_id": st.group_id,
            "group_name": group_map[st.group_id].name if st.group_id in group_map else "Group",
            "payer_name": user_map.get(st.payer_id, "Member"),
            "receiver_name": user_map.get(st.receiver_id, "Member"),
            "amount": float(st_amt),
            "payment_method": st.payment_method or "UPI",
            "payment_date": (st.payment_date or st.settled_at.date()).strftime("%Y-%m-%d"),
            "status": st.status or "recorded",
        })

    member_contributions_out = []
    for uid, vals in member_contrib.items():
        net = (vals["paid"] - vals["share"]) + vals["sent"] - vals["recv"]
        member_contributions_out.append({
            "user_id": uid,
            "name": user_map.get(uid, "Member"),
            "total_paid": round(float(vals["paid"]), 2),
            "total_share": round(float(vals["share"]), 2),
            "net_balance": round(float(net), 2),
        })

    my_net_grp = (my_group_paid - my_group_share) + member_contrib[user.id]["sent"] - member_contrib[user.id]["recv"]
    amount_receivable = float(my_net_grp) if my_net_grp > Decimal("0.01") else 0.0
    amount_owed = float(abs(my_net_grp)) if my_net_grp < Decimal("-0.01") else 0.0

    # 3. Mode-Specific Aggregates
    cat_summary = defaultdict(Decimal)
    pm_summary = defaultdict(lambda: {"amount": Decimal("0.00"), "count": 0})
    series_map = defaultdict(lambda: {"income": Decimal("0.00"), "personal": Decimal("0.00"), "group_share": Decimal("0.00")})

    use_monthly_buckets = (period or "").lower().strip() in ("yearly", "year") or num_days > 60

    def _bucket_key(d: datetime.date) -> str:
        return d.strftime("%Y-%m") if use_monthly_buckets else d.strftime("%Y-%m-%d")

    for inc in incomes:
        series_map[_bucket_key(inc.transaction_date)]["income"] += Decimal(str(inc.amount))

    exp_list = []
    for e in personal_expenses:
        amt = Decimal(str(e.amount))
        cname = exp_cats.get(e.category_id, "Other")
        pm = e.payment_method or "Cash"
        cat_summary[cname] += amt
        pm_summary[pm]["amount"] += amt
        pm_summary[pm]["count"] += 1
        series_map[_bucket_key(e.transaction_date)]["personal"] += amt
        exp_list.append({
            "id": e.id,
            "scope": "personal",
            "description": e.description,
            "category": cname,
            "amount": float(amt),
            "payment_method": pm,
            "date": e.transaction_date.strftime("%Y-%m-%d"),
        })

    if clean_mode == "groups":
        for ge in confirmed_group_exps:
            amt = Decimal(str(ge.amount))
            cname = exp_cats.get(ge.category_id, "General")
            pm = ge.payment_method or "UPI"
            cat_summary[cname] += amt
            pm_summary[pm]["amount"] += amt
            pm_summary[pm]["count"] += 1
            series_map[_bucket_key(ge.expense_date)]["group_share"] += amt
        exp_list = [
            {
                "id": r["id"],
                "scope": "group",
                "description": f"[{r['group_name']}] {r['description']}",
                "category": r["category"],
                "amount": r["amount"],
                "payment_method": r["payment_method"],
                "date": r["date"],
            }
            for r in group_exp_rows
        ]
    elif clean_mode == "combined":
        for r in group_exp_rows:
            share_dec = Decimal(str(r["my_share"]))
            if share_dec <= 0:
                continue
            cname = r["category"]
            pm = r["payment_method"]
            cat_summary[cname] += share_dec
            pm_summary[pm]["amount"] += share_dec
            pm_summary[pm]["count"] += 1
            d_obj = datetime.datetime.strptime(r["date"], "%Y-%m-%d").date()
            series_map[_bucket_key(d_obj)]["group_share"] += share_dec
            exp_list.append({
                "id": 2000000 + r["id"],
                "scope": "group_share",
                "description": f"[Group Share • {r['group_name']}] {r['description']}",
                "category": cname,
                "amount": r["my_share"],
                "payment_method": pm,
                "date": r["date"],
            })
        exp_list.sort(key=lambda x: x["date"], reverse=True)

    if clean_mode == "personal":
        total_expenses_val = tot_personal_exp
        prev_total_exp = prev_tot_personal
    elif clean_mode == "groups":
        total_expenses_val = total_group_spend
        prev_total_exp = sum((Decimal(str(g.amount)) for g in prev_confirmed_group_exps), Decimal("0.00"))
    else:  # combined = personal + MY group shares
        total_expenses_val = tot_personal_exp + my_group_share
        prev_total_exp = prev_tot_personal + prev_my_group_share

    net_savings_val = tot_inc - total_expenses_val if clean_mode != "groups" else Decimal("0.00")
    savings_rate = (float(net_savings_val) / float(tot_inc) * 100.0) if tot_inc > 0 and clean_mode != "groups" else 0.0
    avg_daily = float(total_expenses_val) / num_days

    cat_items = []
    highest_cat = "None"
    for cname, amt in sorted(cat_summary.items(), key=lambda x: x[1], reverse=True):
        if highest_cat == "None":
            highest_cat = cname
        pct = (float(amt) / float(total_expenses_val) * 100.0) if total_expenses_val > 0 else 0.0
        cat_items.append(ReportCategoryItem(category=cname, type="expense", amount=round(float(amt), 2), percentage=round(pct, 1)))

    pm_items = []
    for pm_name, meta in sorted(pm_summary.items(), key=lambda x: x[1]["amount"], reverse=True):
        pct = (float(meta["amount"]) / float(total_expenses_val) * 100.0) if total_expenses_val > 0 else 0.0
        pm_items.append(ReportPaymentMethodItem(
            payment_method=pm_name,
            amount=round(float(meta["amount"]), 2),
            percentage=round(pct, 1),
            count=meta["count"],
        ))

    period_series = []
    highest_month = None
    lowest_month = None
    for key in sorted(series_map.keys()):
        b = series_map[key]
        tot_b = b["personal"] + b["group_share"]
        label = datetime.datetime.strptime(key, "%Y-%m").strftime("%b %Y") if use_monthly_buckets else key[5:]
        point = {
            "key": key,
            "label": label,
            "income": round(float(b["income"]), 2),
            "personal": round(float(b["personal"]), 2),
            "group_share": round(float(b["group_share"]), 2),
            "expense": round(float(tot_b), 2),
        }
        period_series.append(point)
        if tot_b > 0:
            if not highest_month or point["expense"] > highest_month["amount"]:
                highest_month = {"label": label, "amount": point["expense"]}
            if not lowest_month or point["expense"] < lowest_month["amount"]:
                lowest_month = {"label": label, "amount": point["expense"]}

    exp_change_pct = None
    if prev_total_exp > 0:
        exp_change_pct = round(((float(total_expenses_val) - float(prev_total_exp)) / float(prev_total_exp)) * 100.0, 1)

    inc_list = [
        {
            "id": i.id,
            "description": i.description,
            "category": inc_cats.get(i.category_id, "Salary"),
            "amount": float(i.amount),
            "date": i.transaction_date.strftime("%Y-%m-%d"),
        }
        for i in incomes
    ]

    group_analytics = None
    if clean_mode in ("groups", "combined"):
        group_analytics = {
            "selected_group_id": group_id,
            "groups_list": [{"id": g.id, "name": g.name} for g in all_user_groups],
            "total_group_expenses": round(float(total_group_spend), 2),
            "my_group_paid": round(float(my_group_paid), 2),
            "my_group_share": round(float(my_group_share), 2),
            "my_net_balance": round(float(my_net_grp), 2),
            "amount_owed": round(amount_owed, 2),
            "amount_receivable": round(amount_receivable, 2),
            "member_contributions": member_contributions_out,
            "settlements": settlement_rows,
            "group_expenses": group_exp_rows,
        }

    return FullReportData(
        summary=ReportSummary(
            mode=clean_mode,
            total_income=round(float(tot_inc), 2),
            total_expenses=round(float(total_expenses_val), 2),
            personal_expenses=round(float(tot_personal_exp), 2),
            group_expense_share=round(float(my_group_share), 2),
            net_savings=round(float(net_savings_val), 2),
            savings_rate=round(savings_rate, 1),
            transaction_count=len(inc_list) + len(exp_list),
            period=period,
            start_date=s_date.strftime("%Y-%m-%d"),
            end_date=e_date.strftime("%Y-%m-%d"),
            average_daily_expense=round(avg_daily, 2),
            highest_category=highest_cat,
        ),
        category_breakdown=cat_items,
        payment_method_breakdown=pm_items,
        period_series=period_series,
        comparison={
            "previous_expenses": round(float(prev_total_exp), 2),
            "previous_income": round(float(prev_tot_inc), 2),
            "expense_change_pct": exp_change_pct,
            "highest_period": highest_month,
            "lowest_period": lowest_month,
        },
        incomes=inc_list,
        expenses=exp_list,
        group_analytics=group_analytics,
    )


@router.get("/export/csv")
def export_csv(
    period: str = "this_month",
    mode: str = "personal",
    month: Optional[int] = None,
    year: Optional[int] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    group_id: Optional[int] = None,
    category: Optional[str] = None,
    payment_method: Optional[str] = None,
    current_user: User = Depends(get_current_user_from_header_or_query),
    db: Session = Depends(get_db),
):
    data = get_report_data(period, mode, month, year, start_date, end_date, group_id, category, payment_method, current_user, db)

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["FINMATE - FINANCIAL REPORT"])
    writer.writerow(["Mode", data.summary.mode.title()])
    writer.writerow(["Date Range", f"{data.summary.start_date} to {data.summary.end_date}"])
    writer.writerow(["Total Income (INR)", data.summary.total_income])
    writer.writerow(["Total Expenses (INR)", data.summary.total_expenses])
    if data.summary.mode == "combined":
        writer.writerow(["Personal Expenses (INR)", data.summary.personal_expenses])
        writer.writerow(["My Group Shares (INR)", data.summary.group_expense_share])
    writer.writerow(["Net Savings (INR)", data.summary.net_savings])
    writer.writerow([])

    writer.writerow(["INCOME TRANSACTIONS"])
    writer.writerow(["ID", "Date", "Description", "Category", "Amount (INR)"])
    for i in data.incomes:
        writer.writerow([i["id"], i["date"], i["description"], i["category"], i["amount"]])
    writer.writerow([])

    writer.writerow(["EXPENSE TRANSACTIONS"])
    writer.writerow(["ID", "Date", "Scope", "Description", "Category", "Payment Method", "Amount (INR)"])
    for e in data.expenses:
        writer.writerow([e["id"], e["date"], e.get("scope", "personal"), e["description"], e["category"], e["payment_method"], e["amount"]])

    output.seek(0)
    filename = f"finmate_{data.summary.mode}_report_{data.summary.start_date}_{data.summary.end_date}.csv"
    return StreamingResponse(
        io.BytesIO(output.getvalue().encode("utf-8-sig")),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )


@router.get("/export/excel")
def export_excel(
    period: str = "this_month",
    mode: str = "personal",
    month: Optional[int] = None,
    year: Optional[int] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    group_id: Optional[int] = None,
    category: Optional[str] = None,
    payment_method: Optional[str] = None,
    current_user: User = Depends(get_current_user_from_header_or_query),
    db: Session = Depends(get_db),
):
    """Exports real multi-sheet Excel (.xlsx) workbook matching the active Report filters and mode."""
    data = get_report_data(period, mode, month, year, start_date, end_date, group_id, category, payment_method, current_user, db)

    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill

    wb = Workbook()
    ws_sum = wb.active
    ws_sum.title = "Summary"

    header_fill = PatternFill(start_color="172554", end_color="172554", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF")

    ws_sum.append(["FinMate - Smart Finance. Better Living."])
    ws_sum["A1"].font = Font(bold=True, size=14, color="172554")
    ws_sum.append(["Report Mode", data.summary.mode.title()])
    ws_sum.append(["Period", f"{data.summary.start_date} to {data.summary.end_date}"])
    ws_sum.append(["Total Income (INR)", data.summary.total_income])
    ws_sum.append(["Total Expenses (INR)", data.summary.total_expenses])
    if data.summary.mode == "combined":
        ws_sum.append(["Confirmed Personal Expenses (INR)", data.summary.personal_expenses])
        ws_sum.append(["My Group Expense Share (INR)", data.summary.group_expense_share])
    ws_sum.append(["Net Savings (INR)", data.summary.net_savings])
    ws_sum.append(["Savings Rate (%)", data.summary.savings_rate])
    ws_sum.append([])
    ws_sum.append(["Category", "Amount (INR)", "Share (%)"])
    for cell in ws_sum[ws_sum.max_row]:
        cell.fill = header_fill
        cell.font = header_font
    for c in data.category_breakdown:
        ws_sum.append([c.category, c.amount, c.percentage])

    ws_tx = wb.create_sheet("Transactions")
    ws_tx.append(["Date", "Scope", "Description", "Category", "Payment Method", "Amount (INR)"])
    for cell in ws_tx[1]:
        cell.fill = header_fill
        cell.font = header_font
    for e in data.expenses:
        ws_tx.append([e["date"], e.get("scope", "personal"), e["description"], e["category"], e["payment_method"], e["amount"]])

    if data.group_analytics:
        ws_grp = wb.create_sheet("Groups & Settlements")
        ws_grp.append(["Member Name", "Total Paid (INR)", "Total Share (INR)", "Net Balance (INR)"])
        for cell in ws_grp[1]:
            cell.fill = header_fill
            cell.font = header_font
        for mc in data.group_analytics.get("member_contributions", []):
            ws_grp.append([mc["name"], mc["total_paid"], mc["total_share"], mc["net_balance"]])
        ws_grp.append([])
        ws_grp.append(["Settlement Date", "Group", "Payer", "Receiver", "Method", "Status", "Amount (INR)"])
        for st_row in data.group_analytics.get("settlements", []):
            ws_grp.append([st_row["payment_date"], st_row["group_name"], st_row["payer_name"], st_row["receiver_name"], st_row["payment_method"], st_row["status"], st_row["amount"]])

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    filename = f"finmate_{data.summary.mode}_report_{data.summary.start_date}.xlsx"
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )


@router.get("/export/pdf")
def export_pdf(
    period: str = "this_month",
    mode: str = "personal",
    month: Optional[int] = None,
    year: Optional[int] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    group_id: Optional[int] = None,
    category: Optional[str] = None,
    payment_method: Optional[str] = None,
    current_user: User = Depends(get_current_user_from_header_or_query),
    db: Session = Depends(get_db),
):
    """Generates a FinMate PDF Financial Statement matching the active Report mode & filters."""
    data = get_report_data(period, mode, month, year, start_date, end_date, group_id, category, payment_method, current_user, db)

    from reportlab.lib.pagesizes import letter
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib import colors

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=letter, rightMargin=36, leftMargin=36, topMargin=36, bottomMargin=36)
    elements = []
    styles = getSampleStyleSheet()

    title_style = ParagraphStyle(name="FinMateTitle", fontName="Helvetica-Bold", fontSize=18, leading=22, textColor=colors.HexColor("#172554"))
    elements.append(Paragraph(f"FINMATE — {data.summary.mode.upper()} FINANCIAL REPORT", title_style))
    elements.append(Paragraph(f"Smart Finance. Better Living. | Period: {data.summary.start_date} to {data.summary.end_date}", styles["Normal"]))
    elements.append(Spacer(1, 14))

    summary_data = [
        ["Metric", "Value (INR)"],
        ["Total Income", f"Rs. {data.summary.total_income:,.2f}"],
        ["Total Expenses", f"Rs. {data.summary.total_expenses:,.2f}"],
    ]
    if data.summary.mode == "combined":
        summary_data.append(["Personal Expenses", f"Rs. {data.summary.personal_expenses:,.2f}"])
        summary_data.append(["Group Expense Share", f"Rs. {data.summary.group_expense_share:,.2f}"])
    elif data.summary.mode == "groups" and data.group_analytics:
        summary_data.append(["Your Group Share", f"Rs. {data.group_analytics['my_group_share']:,.2f}"])
        summary_data.append(["Your Paid Total", f"Rs. {data.group_analytics['my_group_paid']:,.2f}"])
    summary_data.append(["Net Savings", f"Rs. {data.summary.net_savings:,.2f}"])
    summary_data.append(["Savings Rate", f"{data.summary.savings_rate}%"])

    t_summary = Table(summary_data, colWidths=[260, 240])
    t_summary.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#172554")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#e2e8f0")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
    ]))
    elements.append(t_summary)
    elements.append(Spacer(1, 18))

    elements.append(Paragraph("<b>Transactions Detail</b>", styles["Heading3"]))
    exp_table_data = [["Date", "Description", "Category", "Method", "Amount"]]
    for e in data.expenses[:30]:
        exp_table_data.append([
            e["date"],
            (e["description"] or "")[:28],
            e["category"][:14],
            e["payment_method"][:14],
            f"Rs. {e['amount']:,.2f}",
        ])
    if len(exp_table_data) == 1:
        exp_table_data.append(["-", "No expenses recorded", "-", "-", "Rs. 0.00"])

    t_exp = Table(exp_table_data, colWidths=[68, 175, 85, 82, 90])
    t_exp.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0D9488")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
        ("FONTSIZE", (0, 0), (-1, -1), 8.5),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
    ]))
    elements.append(t_exp)

    doc.build(elements)
    buffer.seek(0)
    filename = f"finmate_{data.summary.mode}_report_{data.summary.start_date}.pdf"
    return StreamingResponse(
        buffer,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )
