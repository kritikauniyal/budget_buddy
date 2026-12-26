import io
import csv
import calendar
import datetime
from xml.sax.saxutils import escape as xml_escape
from decimal import Decimal
from collections import defaultdict
from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.database import get_db
from app.models.models import (
    Income,
    Expense,
    IncomeCategory,
    ExpenseCategory,
    MonthlyBudget,
    CategoryBudget,
    User,
    Group,
    GroupMember,
    GroupExpense,
    GroupExpenseSplit,
    GroupSettlement,
)
from app.dependencies.auth import get_current_user, get_current_user_from_header_or_query, require_registered_user
from app.services.master_report_service import build_master_report_payload, render_master_report_pdf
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
    personal_amount: float = 0.0
    group_share_amount: float = 0.0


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
    budget_performance: Optional[dict] = None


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
    if user.is_guest:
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
            if (s.status or "recorded").lower() == "cancelled":
                continue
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
    # Group balances & member contributions use all confirmed expenses & active settlements in target_group_ids
    # within the date window (ignoring category/payment filters so owed & receivable balances stay financially accurate)
    if clean_mode in ("groups", "combined") and target_group_ids:
        unfiltered_ge = [
            ge for ge in db.query(GroupExpense).filter(
                GroupExpense.group_id.in_(target_group_ids),
                GroupExpense.status == "confirmed",
                GroupExpense.amount.isnot(None),
            ).all()
            if s_date <= ge.expense_date <= e_date
        ]
        unf_ids = [ge.id for ge in unfiltered_ge]
        unf_splits = defaultdict(list)
        if unf_ids:
            for sp in db.query(GroupExpenseSplit).filter(GroupExpenseSplit.group_expense_id.in_(unf_ids)).all():
                unf_splits[sp.group_expense_id].append(sp)
        for ge in unfiltered_ge:
            amt = Decimal(str(ge.amount))
            member_contrib[ge.paid_by]["paid"] += amt
            for sp in unf_splits.get(ge.id, []):
                member_contrib[sp.user_id]["share"] += Decimal(str(sp.owed_amount))

    for ge in confirmed_group_exps:
        amt = Decimal(str(ge.amount))
        total_group_spend += amt
        if ge.paid_by == user.id:
            my_group_paid += amt

        my_sp_amt = Decimal("0.00")
        for sp in splits_by_exp.get(ge.id, []):
            o_amt = Decimal(str(sp.owed_amount))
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

    my_paid_net_basis = member_contrib[user.id]["paid"]
    my_share_net_basis = member_contrib[user.id]["share"]
    my_net_grp = (my_paid_net_basis - my_share_net_basis) + member_contrib[user.id]["sent"] - member_contrib[user.id]["recv"]
    amount_receivable = float(my_net_grp) if my_net_grp > Decimal("0.01") else 0.0
    amount_owed = float(abs(my_net_grp)) if my_net_grp < Decimal("-0.01") else 0.0

    # 3. Mode-Specific Aggregates
    cat_summary = defaultdict(Decimal)
    cat_personal = defaultdict(Decimal)
    cat_group_share = defaultdict(Decimal)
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
        cat_personal[cname] += amt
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
            cat_group_share[cname] += amt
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
                "my_share": r["my_share"],
                "payer_name": r["payer_name"],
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
            cat_group_share[cname] += share_dec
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
        cat_items.append(
            ReportCategoryItem(
                category=cname,
                type="expense",
                amount=round(float(amt), 2),
                percentage=round(pct, 1),
                personal_amount=round(float(cat_personal[cname]), 2),
                group_share_amount=round(float(cat_group_share[cname]), 2),
            )
        )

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

    budget_perf = None
    if clean_mode in ("personal", "combined") and not user.is_guest:
        # Build Personal Budget Performance strictly from confirmed personal expenses & budgets for the target month(s)
        b_month = e_date.month
        b_year = e_date.year
        mb = db.query(MonthlyBudget).filter(
            MonthlyBudget.user_id == user.id,
            MonthlyBudget.month == b_month,
            MonthlyBudget.year == b_year,
        ).first()
        if mb:
            m_start = datetime.date(b_year, b_month, 1)
            m_end = datetime.date(b_year, b_month, calendar.monthrange(b_year, b_month)[1])
            month_personal = db.query(Expense).filter(
                Expense.user_id == user.id,
                Expense.transaction_date >= m_start,
                Expense.transaction_date <= m_end,
            ).all()
            m_spent = sum((Decimal(str(e.amount)) for e in month_personal), Decimal("0.00"))
            m_cat_spent = defaultdict(lambda: Decimal("0.00"))
            for e in month_personal:
                m_cat_spent[e.category_id] += Decimal(str(e.amount))

            b_limit = Decimal(str(mb.total_budget))
            b_rem = b_limit - m_spent
            b_pct = round(float(m_spent / b_limit * Decimal("100")), 1) if b_limit > 0 else 0.0
            b_status = (
                "exceeded" if b_pct > 100.0 else
                "limit_reached" if b_pct >= 100.0 else
                "warning" if b_pct >= 80.0 else
                "on_track"
            )

            cb_rows = db.query(CategoryBudget).filter(CategoryBudget.monthly_budget_id == mb.id).all()
            cb_out = []
            for cb in cb_rows:
                c_limit = Decimal(str(cb.budgeted_amount))
                c_spent = m_cat_spent.get(cb.category_id, Decimal("0.00"))
                c_pct = round(float(c_spent / c_limit * Decimal("100")), 1) if c_limit > 0 else 0.0
                c_status = (
                    "exceeded" if c_pct > 100.0 else
                    "limit_reached" if c_pct >= 100.0 else
                    "warning" if c_pct >= 80.0 else
                    "on_track"
                )
                cb_out.append({
                    "category_id": cb.category_id,
                    "category_name": exp_cats.get(cb.category_id, "Category"),
                    "budgeted": round(float(c_limit), 2),
                    "spent": round(float(c_spent), 2),
                    "remaining": round(float(c_limit - c_spent), 2),
                    "utilization_pct": c_pct,
                    "status": c_status,
                })

            budget_perf = {
                "has_budget": True,
                "month_label": datetime.date(b_year, b_month, 1).strftime("%B %Y"),
                "overall": {
                    "budgeted": round(float(b_limit), 2),
                    "spent": round(float(m_spent), 2),
                    "remaining": round(float(b_rem), 2),
                    "utilization_pct": b_pct,
                    "status": b_status,
                },
                "categories": cb_out,
            }
        else:
            budget_perf = {
                "has_budget": False,
                "month_label": datetime.date(b_year, b_month, 1).strftime("%B %Y"),
                "overall": None,
                "categories": [],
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
        budget_performance=budget_perf,
    )


def _currency_meta(currency: Optional[str]) -> tuple[str, str]:
    c = (currency or "₹").strip()
    mapping = {
        "₹": ("INR", "Rs. "),
        "inr": ("INR", "Rs. "),
        "$": ("USD", "$"),
        "usd": ("USD", "$"),
        "€": ("EUR", "EUR "),
        "eur": ("EUR", "EUR "),
        "£": ("GBP", "GBP "),
        "gbp": ("GBP", "GBP "),
    }
    return mapping.get(c.lower(), (c.upper()[:6] or "INR", f"{c} "))


def _resolve_filter_summary(
    data: FullReportData,
    group_id: Optional[int],
    category: Optional[str],
    payment_method: Optional[str],
) -> str:
    grp_label = "All Groups"
    if group_id and data.group_analytics:
        found = next((g["name"] for g in data.group_analytics.get("groups_list", []) if g["id"] == group_id), None)
        grp_label = found or f"Group #{group_id}"
    elif data.summary.mode == "personal":
        grp_label = "Personal Only"
    cat_label = category.strip() if category and category.strip() else "All Categories"
    pm_label = payment_method.strip() if payment_method and payment_method.strip() else "All Payment Methods"
    return f"Group: {grp_label} | Category: {cat_label} | Payment Method: {pm_label}"


def _build_summary_rows(data: FullReportData, cur_code: str, cur_prefix: str) -> List[tuple[str, Any, str]]:
    s = data.summary
    rows: List[tuple[str, Any, str]] = []
    if s.mode == "groups" and data.group_analytics:
        ga = data.group_analytics
        rows.extend([
            (f"Total Group Expenses ({cur_code})", ga.get("total_group_expenses", 0.0), f"{cur_prefix}{ga.get('total_group_expenses', 0.0):,.2f}"),
            (f"Your Paid Total ({cur_code})", ga.get("my_group_paid", 0.0), f"{cur_prefix}{ga.get('my_group_paid', 0.0):,.2f}"),
            (f"Your Actual Share ({cur_code})", ga.get("my_group_share", 0.0), f"{cur_prefix}{ga.get('my_group_share', 0.0):,.2f}"),
            (f"Amount Owed ({cur_code})", ga.get("amount_owed", 0.0), f"{cur_prefix}{ga.get('amount_owed', 0.0):,.2f}"),
            (f"Amount Receivable ({cur_code})", ga.get("amount_receivable", 0.0), f"{cur_prefix}{ga.get('amount_receivable', 0.0):,.2f}"),
        ])
    elif s.mode == "combined":
        rows.extend([
            (f"Total Income ({cur_code})", s.total_income, f"{cur_prefix}{s.total_income:,.2f}"),
            (f"Combined Expenses ({cur_code})", s.total_expenses, f"{cur_prefix}{s.total_expenses:,.2f}"),
            (f"Confirmed Personal Expenses ({cur_code})", s.personal_expenses, f"{cur_prefix}{s.personal_expenses:,.2f}"),
            (f"My Group Expense Share ({cur_code})", s.group_expense_share, f"{cur_prefix}{s.group_expense_share:,.2f}"),
            (f"Net Savings ({cur_code})", s.net_savings, f"{cur_prefix}{s.net_savings:,.2f}"),
            ("Savings Rate (%)", s.savings_rate, f"{s.savings_rate}%"),
        ])
    else:
        rows.extend([
            (f"Total Income ({cur_code})", s.total_income, f"{cur_prefix}{s.total_income:,.2f}"),
            (f"Personal Expenses ({cur_code})", s.total_expenses, f"{cur_prefix}{s.total_expenses:,.2f}"),
            (f"Net Savings ({cur_code})", s.net_savings, f"{cur_prefix}{s.net_savings:,.2f}"),
            ("Savings Rate (%)", s.savings_rate, f"{s.savings_rate}%"),
            (f"Average Daily Expense ({cur_code})", s.average_daily_expense, f"{cur_prefix}{s.average_daily_expense:,.2f}"),
            ("Highest Spending Category", s.highest_category, s.highest_category),
        ])
    return rows


def _csv_safe(val: Any) -> Any:
    """Neutralizes spreadsheet formula injection (CWE-1236) on untrusted text cells."""
    if isinstance(val, str) and val and val[0] in ("=", "+", "-", "@", "\t", "\r"):
        return f"'{val}"
    return val


def _csv_row(values: List[Any]) -> List[Any]:
    return [_csv_safe(v) for v in values]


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
    currency: Optional[str] = None,
    current_user: User = Depends(get_current_user_from_header_or_query),
    db: Session = Depends(get_db),
):
    data = get_report_data(period, mode, month, year, start_date, end_date, group_id, category, payment_method, current_user, db)
    cur_code, cur_prefix = _currency_meta(currency)
    filters_str = _resolve_filter_summary(data, group_id, category, payment_method)
    gen_ts = datetime.datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC")

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["FINMATE - FINANCIAL REPORT (Smart Finance. Better Living.)"])
    writer.writerow(_csv_row(["Prepared For", current_user.full_name]))
    writer.writerow(["Mode", data.summary.mode.title()])
    writer.writerow(["Date Range", f"{data.summary.start_date} to {data.summary.end_date}"])
    writer.writerow(_csv_row(["Filters", filters_str]))
    writer.writerow(["Generated At", gen_ts])
    writer.writerow([])

    writer.writerow(["FINANCIAL SUMMARY"])
    for label, raw_val, _ in _build_summary_rows(data, cur_code, cur_prefix):
        writer.writerow(_csv_row([label, raw_val]))
    writer.writerow([])

    writer.writerow(["CATEGORY BREAKDOWN"])
    if data.summary.mode == "combined":
        writer.writerow(["Category", f"Personal ({cur_code})", f"Group Share ({cur_code})", f"Total ({cur_code})", "Share (%)"])
        for c in data.category_breakdown:
            writer.writerow(_csv_row([c.category, c.personal_amount, c.group_share_amount, c.amount, c.percentage]))
    else:
        writer.writerow(["Category", f"Amount ({cur_code})", "Share (%)"])
        for c in data.category_breakdown:
            writer.writerow(_csv_row([c.category, c.amount, c.percentage]))
    writer.writerow([])

    writer.writerow(["PAYMENT METHOD BREAKDOWN"])
    writer.writerow(["Payment Method", "Transactions", f"Amount ({cur_code})", "Share (%)"])
    for pm in data.payment_method_breakdown:
        writer.writerow(_csv_row([pm.payment_method, pm.count, pm.amount, pm.percentage]))
    writer.writerow([])

    if data.budget_performance and data.budget_performance.get("has_budget"):
        bp = data.budget_performance
        writer.writerow([f"PERSONAL BUDGET PERFORMANCE ({bp.get('month_label', '')})"])
        writer.writerow(["Scope", f"Budgeted ({cur_code})", f"Spent ({cur_code})", f"Remaining ({cur_code})", "Used (%)", "Status"])
        ov = bp.get("overall")
        if ov:
            writer.writerow(_csv_row(["Overall Monthly Budget", ov["budgeted"], ov["spent"], ov["remaining"], ov["utilization_pct"], ov["status"]]))
        for cb in bp.get("categories", []):
            writer.writerow(_csv_row([cb["category_name"], cb["budgeted"], cb["spent"], cb["remaining"], cb["utilization_pct"], cb["status"]]))
        writer.writerow([])

    if data.summary.mode != "groups":
        writer.writerow(["INCOME TRANSACTIONS"])
        writer.writerow(["ID", "Date", "Description", "Category", f"Amount ({cur_code})"])
        for i in data.incomes:
            writer.writerow(_csv_row([i["id"], i["date"], i["description"], i["category"], i["amount"]]))
        writer.writerow([])

    writer.writerow(["EXPENSE TRANSACTIONS"])
    writer.writerow(["ID", "Date", "Scope", "Description", "Category", "Payment Method", f"Amount ({cur_code})"])
    for e in data.expenses:
        writer.writerow(_csv_row([e["id"], e["date"], e.get("scope", "personal"), e["description"], e["category"], e["payment_method"], e["amount"]]))

    if data.group_analytics:
        writer.writerow([])
        writer.writerow(["GROUP MEMBER CONTRIBUTIONS"])
        writer.writerow(["Member", f"Total Paid ({cur_code})", f"Total Share ({cur_code})", f"Net Balance ({cur_code})"])
        for mc in data.group_analytics.get("member_contributions", []):
            writer.writerow(_csv_row([mc["name"], mc["total_paid"], mc["total_share"], mc["net_balance"]]))
        writer.writerow([])
        writer.writerow(["SETTLEMENT HISTORY"])
        writer.writerow(["Date", "Group", "Payer", "Receiver", "Method", "Status", f"Amount ({cur_code})"])
        for st_row in data.group_analytics.get("settlements", []):
            writer.writerow(_csv_row([st_row["payment_date"], st_row["group_name"], st_row["payer_name"], st_row["receiver_name"], st_row["payment_method"], st_row["status"], st_row["amount"]]))

    output.seek(0)
    filename = f"finmate_{data.summary.mode}_report_{data.summary.start_date}_{data.summary.end_date}.csv"
    return StreamingResponse(
        io.BytesIO(output.getvalue().encode("utf-8-sig")),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )


def _excel_auto_fit(ws):
    for col in ws.columns:
        max_len = 0
        col_letter = col[0].column_letter
        for cell in col:
            val_len = len(str(cell.value or ""))
            if val_len > max_len:
                max_len = val_len
        ws.column_dimensions[col_letter].width = min(44, max(12, max_len + 4))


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
    currency: Optional[str] = None,
    current_user: User = Depends(get_current_user_from_header_or_query),
    db: Session = Depends(get_db),
):
    """Exports real multi-sheet Excel (.xlsx) workbook matching the active Report filters and mode."""
    data = get_report_data(period, mode, month, year, start_date, end_date, group_id, category, payment_method, current_user, db)
    cur_code, cur_prefix = _currency_meta(currency)
    filters_str = _resolve_filter_summary(data, group_id, category, payment_method)
    gen_ts = datetime.datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC")

    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side

    wb = Workbook()
    ws_sum = wb.active
    ws_sum.title = "Summary"

    navy_fill = PatternFill(start_color="172554", end_color="172554", fill_type="solid")
    teal_fill = PatternFill(start_color="0D9488", end_color="0D9488", fill_type="solid")
    alt_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF")
    bold_font = Font(bold=True, color="0F172A")
    thin_border = Border(
        left=Side(style="thin", color="E2E8F0"),
        right=Side(style="thin", color="E2E8F0"),
        top=Side(style="thin", color="E2E8F0"),
        bottom=Side(style="thin", color="E2E8F0"),
    )

    def _style_header(row_cells, fill=navy_fill):
        for cell in row_cells:
            cell.fill = fill
            cell.font = header_font
            cell.alignment = Alignment(vertical="center")

    ws_sum.append(["FinMate — Financial Report", "Smart Finance. Better Living."])
    ws_sum["A1"].font = Font(bold=True, size=14, color="172554")
    ws_sum["B1"].font = Font(italic=True, size=10, color="0D9488")
    ws_sum.append(_csv_row(["Prepared For", current_user.full_name]))
    ws_sum.append(["Report Mode", data.summary.mode.title()])
    ws_sum.append(["Date Range", f"{data.summary.start_date} to {data.summary.end_date}"])
    ws_sum.append(_csv_row(["Active Filters", filters_str]))
    ws_sum.append(["Generated At", gen_ts])
    ws_sum.append([])

    ws_sum.append(["Executive Summary", f"Value ({cur_code})"])
    _style_header(ws_sum[ws_sum.max_row])
    for label, raw_val, _ in _build_summary_rows(data, cur_code, cur_prefix):
        ws_sum.append(_csv_row([label, raw_val]))
        r = ws_sum[ws_sum.max_row]
        r[0].font = bold_font
        r[0].border = thin_border
        r[1].border = thin_border
        if isinstance(raw_val, (int, float)) and "(%)" not in label:
            r[1].number_format = "#,##0.00"

    ws_sum.append([])
    if data.summary.mode == "combined":
        ws_sum.append(["Category", f"Personal ({cur_code})", f"Group Share ({cur_code})", f"Total ({cur_code})", "Share (%)"])
    else:
        ws_sum.append(["Category", f"Amount ({cur_code})", "Share (%)"])
    _style_header(ws_sum[ws_sum.max_row], teal_fill)
    for c in data.category_breakdown:
        if data.summary.mode == "combined":
            ws_sum.append(_csv_row([c.category, c.personal_amount, c.group_share_amount, c.amount, c.percentage]))
            for idx in (1, 2, 3):
                ws_sum[ws_sum.max_row][idx].number_format = "#,##0.00"
        else:
            ws_sum.append(_csv_row([c.category, c.amount, c.percentage]))
            ws_sum[ws_sum.max_row][1].number_format = "#,##0.00"

    ws_sum.append([])
    ws_sum.append(["Payment Method", "Count", f"Amount ({cur_code})", "Share (%)"])
    _style_header(ws_sum[ws_sum.max_row])
    for pm in data.payment_method_breakdown:
        ws_sum.append(_csv_row([pm.payment_method, pm.count, pm.amount, pm.percentage]))
        ws_sum[ws_sum.max_row][2].number_format = "#,##0.00"
    _excel_auto_fit(ws_sum)

    # Sheet 2: Expenses Transactions
    ws_tx = wb.create_sheet("Expenses")
    if data.summary.mode == "groups":
        ws_tx.append(["Date", "Description", "Category", "Paid By", "Payment Method", f"Total ({cur_code})", f"Your Share ({cur_code})"])
    else:
        ws_tx.append(["Date", "Scope", "Description", "Category", "Payment Method", f"Amount ({cur_code})"])
    _style_header(ws_tx[1])
    for i, e in enumerate(data.expenses):
        if data.summary.mode == "groups":
            ws_tx.append(_csv_row([
                e["date"],
                e["description"],
                e["category"],
                e.get("payer_name", "Member"),
                e["payment_method"],
                e["amount"],
                e.get("my_share", 0.0),
            ]))
            ws_tx[ws_tx.max_row][5].number_format = "#,##0.00"
            ws_tx[ws_tx.max_row][6].number_format = "#,##0.00"
        else:
            ws_tx.append(_csv_row([e["date"], e.get("scope", "personal"), e["description"], e["category"], e["payment_method"], e["amount"]]))
            ws_tx[ws_tx.max_row][5].number_format = "#,##0.00"
        if i % 2 == 1:
            for cell in ws_tx[ws_tx.max_row]:
                cell.fill = alt_fill
    _excel_auto_fit(ws_tx)

    # Sheet 3: Incomes (Personal & Combined)
    if data.summary.mode != "groups":
        ws_inc = wb.create_sheet("Incomes")
        ws_inc.append(["Date", "Description", "Category", f"Amount ({cur_code})"])
        _style_header(ws_inc[1], teal_fill)
        for inc in data.incomes:
            ws_inc.append(_csv_row([inc["date"], inc["description"], inc["category"], inc["amount"]]))
            ws_inc[ws_inc.max_row][3].number_format = "#,##0.00"
        _excel_auto_fit(ws_inc)

    # Sheet 4: Budget Performance (Personal & Combined when configured)
    if data.budget_performance and data.budget_performance.get("has_budget"):
        bp = data.budget_performance
        ws_bdg = wb.create_sheet("Budget Performance")
        ws_bdg.append([f"Budget Performance — {bp.get('month_label', '')}"])
        ws_bdg["A1"].font = bold_font
        ws_bdg.append(["Category / Scope", f"Budgeted ({cur_code})", f"Spent ({cur_code})", f"Remaining ({cur_code})", "Used (%)", "Status"])
        _style_header(ws_bdg[2])
        ov = bp.get("overall")
        if ov:
            ws_bdg.append(_csv_row(["Overall Monthly Budget", ov["budgeted"], ov["spent"], ov["remaining"], ov["utilization_pct"], ov["status"]]))
            for idx in (1, 2, 3):
                ws_bdg[ws_bdg.max_row][idx].number_format = "#,##0.00"
        for cb in bp.get("categories", []):
            ws_bdg.append(_csv_row([cb["category_name"], cb["budgeted"], cb["spent"], cb["remaining"], cb["utilization_pct"], cb["status"]]))
            for idx in (1, 2, 3):
                ws_bdg[ws_bdg.max_row][idx].number_format = "#,##0.00"
        _excel_auto_fit(ws_bdg)

    # Sheet 5: Groups & Settlements
    if data.group_analytics:
        ws_grp = wb.create_sheet("Groups & Settlements")
        ws_grp.append(["Member Name", f"Total Paid ({cur_code})", f"Total Share ({cur_code})", f"Net Balance ({cur_code})"])
        _style_header(ws_grp[1])
        for mc in data.group_analytics.get("member_contributions", []):
            ws_grp.append(_csv_row([mc["name"], mc["total_paid"], mc["total_share"], mc["net_balance"]]))
            for idx in (1, 2, 3):
                ws_grp[ws_grp.max_row][idx].number_format = "#,##0.00"
        ws_grp.append([])
        ws_grp.append(["Settlement Date", "Group", "Payer", "Receiver", "Method", "Status", f"Amount ({cur_code})"])
        _style_header(ws_grp[ws_grp.max_row], teal_fill)
        for st_row in data.group_analytics.get("settlements", []):
            ws_grp.append(_csv_row([st_row["payment_date"], st_row["group_name"], st_row["payer_name"], st_row["receiver_name"], st_row["payment_method"], st_row["status"], st_row["amount"]]))
            ws_grp[ws_grp.max_row][6].number_format = "#,##0.00"
        _excel_auto_fit(ws_grp)

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    filename = f"finmate_{data.summary.mode}_report_{data.summary.start_date}_{data.summary.end_date}.xlsx"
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
    currency: Optional[str] = None,
    current_user: User = Depends(get_current_user_from_header_or_query),
    db: Session = Depends(get_db),
):
    """Generates a complete paginated FinMate PDF Financial Statement matching the active Report mode & filters."""
    data = get_report_data(period, mode, month, year, start_date, end_date, group_id, category, payment_method, current_user, db)
    cur_code, cur_prefix = _currency_meta(currency)
    filters_str = _resolve_filter_summary(data, group_id, category, payment_method)
    gen_ts = datetime.datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC")

    from reportlab.lib.pagesizes import letter
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib import colors

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=letter, rightMargin=36, leftMargin=36, topMargin=36, bottomMargin=42)
    elements = []
    styles = getSampleStyleSheet()

    navy = colors.HexColor("#172554")
    teal = colors.HexColor("#0D9488")
    slate_bg = colors.HexColor("#F8FAFC")
    border_clr = colors.HexColor("#CBD5E1")

    brand_style = ParagraphStyle(name="FinMateBrand", fontName="Helvetica-Bold", fontSize=17, leading=20, textColor=colors.white)
    tagline_style = ParagraphStyle(name="FinMateTag", fontName="Helvetica", fontSize=9.5, leading=13, textColor=colors.HexColor("#CCFBF1"))
    meta_style = ParagraphStyle(name="FinMateMeta", fontName="Helvetica", fontSize=9, leading=13, textColor=colors.HexColor("#334155"))
    cell_style = ParagraphStyle(name="FinMateCell", fontName="Helvetica", fontSize=8.5, leading=11, textColor=colors.HexColor("#0F172A"))
    sec_style = ParagraphStyle(name="FinMateSec", fontName="Helvetica-Bold", fontSize=11.5, leading=15, textColor=navy, spaceBefore=6, spaceAfter=6)

    banner = Table(
        [
            [
                Paragraph("FINMATE", brand_style),
                Paragraph(f"{data.summary.mode.upper()} FINANCIAL REPORT", ParagraphStyle(name="ModeR", fontName="Helvetica-Bold", fontSize=11, alignment=2, textColor=colors.white)),
            ],
            [
                Paragraph("Smart Finance. Better Living.", tagline_style),
                Paragraph(f"{data.summary.start_date} to {data.summary.end_date}", ParagraphStyle(name="DateR", fontName="Helvetica", fontSize=9, alignment=2, textColor=colors.HexColor("#E2E8F0"))),
            ],
        ],
        colWidths=[270, 270],
    )
    banner.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), navy),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
        ("LEFTPADDING", (0, 0), (-1, -1), 12),
        ("RIGHTPADDING", (0, 0), (-1, -1), 12),
        ("LINEBELOW", (0, 1), (-1, 1), 2.5, teal),
    ]))
    elements.append(banner)
    elements.append(Spacer(1, 8))
    elements.append(Paragraph(f"<b>Prepared For:</b> {xml_escape(str(current_user.full_name or ''))} &nbsp;&nbsp;|&nbsp;&nbsp; <b>Generated:</b> {gen_ts}", meta_style))
    elements.append(Paragraph(f"<b>Applied Filters:</b> {xml_escape(str(filters_str or ''))}", meta_style))
    elements.append(Spacer(1, 12))

    # Executive Financial Summary
    elements.append(Paragraph("Executive Summary", sec_style))
    summary_data = [["Metric", f"Value ({cur_code})"]]
    for label, _, formatted_val in _build_summary_rows(data, cur_code, cur_prefix):
        summary_data.append([label, formatted_val])

    t_summary = Table(summary_data, colWidths=[300, 240], repeatRows=1)
    t_summary.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), navy),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("GRID", (0, 0), (-1, -1), 0.5, border_clr),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, slate_bg]),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    elements.append(t_summary)
    elements.append(Spacer(1, 12))

    # Category & Payment Method Breakdown
    if data.category_breakdown:
        elements.append(Paragraph("Category Breakdown", sec_style))
        if data.summary.mode == "combined":
            cat_rows = [["Category", "Personal", "Group Share", "Total", "Share (%)"]]
            for c in data.category_breakdown:
                cat_rows.append([c.category, f"{cur_prefix}{c.personal_amount:,.2f}", f"{cur_prefix}{c.group_share_amount:,.2f}", f"{cur_prefix}{c.amount:,.2f}", f"{c.percentage}%"])
            cat_widths = [140, 100, 100, 110, 90]
        else:
            cat_rows = [["Category", f"Amount ({cur_code})", "Share (%)"]]
            for c in data.category_breakdown:
                cat_rows.append([c.category, f"{cur_prefix}{c.amount:,.2f}", f"{c.percentage}%"])
            cat_widths = [240, 160, 140]
        t_cat = Table(cat_rows, colWidths=cat_widths, repeatRows=1)
        t_cat.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), teal),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 8.5),
            ("GRID", (0, 0), (-1, -1), 0.5, border_clr),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, slate_bg]),
        ]))
        elements.append(t_cat)
        elements.append(Spacer(1, 12))

    if data.payment_method_breakdown:
        elements.append(Paragraph("Payment Method Breakdown", sec_style))
        pm_rows = [["Payment Method", "Count", f"Amount ({cur_code})", "Share (%)"]]
        for pm in data.payment_method_breakdown:
            pm_rows.append([pm.payment_method, str(pm.count), f"{cur_prefix}{pm.amount:,.2f}", f"{pm.percentage}%"])
        t_pm = Table(pm_rows, colWidths=[180, 90, 150, 120], repeatRows=1)
        t_pm.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), navy),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 8.5),
            ("GRID", (0, 0), (-1, -1), 0.5, border_clr),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, slate_bg]),
        ]))
        elements.append(t_pm)
        elements.append(Spacer(1, 12))

    # Personal Budget Performance
    if data.budget_performance and data.budget_performance.get("has_budget"):
        bp = data.budget_performance
        elements.append(Paragraph(f"Personal Budget Performance ({bp.get('month_label', '')})", sec_style))
        bp_rows = [["Budget Scope", "Limit", "Spent", "Remaining", "Used", "Status"]]
        ov = bp.get("overall")
        if ov:
            bp_rows.append(["Overall Monthly", f"{cur_prefix}{ov['budgeted']:,.2f}", f"{cur_prefix}{ov['spent']:,.2f}", f"{cur_prefix}{ov['remaining']:,.2f}", f"{ov['utilization_pct']}%", ov["status"].replace("_", " ").title()])
        for cb in bp.get("categories", []):
            bp_rows.append([cb["category_name"], f"{cur_prefix}{cb['budgeted']:,.2f}", f"{cur_prefix}{cb['spent']:,.2f}", f"{cur_prefix}{cb['remaining']:,.2f}", f"{cb['utilization_pct']}%", cb["status"].replace("_", " ").title()])
        t_bp = Table(bp_rows, colWidths=[130, 85, 85, 85, 55, 100], repeatRows=1)
        t_bp.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), teal),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("GRID", (0, 0), (-1, -1), 0.5, border_clr),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, slate_bg]),
        ]))
        elements.append(t_bp)
        elements.append(Spacer(1, 12))

    # Group Member Contributions & Settlements
    if data.group_analytics:
        mc_list = data.group_analytics.get("member_contributions", [])
        if mc_list:
            elements.append(Paragraph("Group Member Contributions", sec_style))
            mc_rows = [["Member", "Paid", "Actual Share", "Net Balance"]]
            for mc in mc_list:
                sign = "+" if mc["net_balance"] >= 0 else "-"
                mc_rows.append([mc["name"], f"{cur_prefix}{mc['total_paid']:,.2f}", f"{cur_prefix}{mc['total_share']:,.2f}", f"{sign}{cur_prefix}{abs(mc['net_balance']):,.2f}"])
            t_mc = Table(mc_rows, colWidths=[180, 120, 120, 120], repeatRows=1)
            t_mc.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), navy),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("GRID", (0, 0), (-1, -1), 0.5, border_clr),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, slate_bg]),
            ]))
            elements.append(t_mc)
            elements.append(Spacer(1, 12))

        st_list = data.group_analytics.get("settlements", [])
        if st_list:
            elements.append(Paragraph("Settlement History", sec_style))
            st_rows = [["Date", "Group", "Payer -> Receiver", "Method", "Status", "Amount"]]
            for sr in st_list:
                st_rows.append([
                    sr["payment_date"],
                    Paragraph(xml_escape(str(sr["group_name"] or "")), cell_style),
                    Paragraph(xml_escape(f"{sr['payer_name']} -> {sr['receiver_name']}"), cell_style),
                    sr["payment_method"],
                    sr["status"].title(),
                    f"{cur_prefix}{sr['amount']:,.2f}",
                ])
            t_st = Table(st_rows, colWidths=[68, 95, 165, 72, 60, 80], repeatRows=1)
            t_st.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), teal),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("GRID", (0, 0), (-1, -1), 0.5, border_clr),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, slate_bg]),
            ]))
            elements.append(t_st)
            elements.append(Spacer(1, 12))

    # Income Transactions (Personal & Combined)
    if data.summary.mode != "groups" and data.incomes:
        elements.append(Paragraph(f"Income Transactions ({len(data.incomes)})", sec_style))
        inc_rows = [["Date", "Description", "Category", "Amount"]]
        for inc in data.incomes:
            inc_rows.append([
                inc["date"],
                Paragraph(xml_escape(str(inc["description"] or "")), cell_style),
                inc["category"],
                f"+{cur_prefix}{inc['amount']:,.2f}",
            ])
        t_inc = Table(inc_rows, colWidths=[72, 248, 110, 110], repeatRows=1)
        t_inc.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), navy),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 8.5),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("GRID", (0, 0), (-1, -1), 0.5, border_clr),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, slate_bg]),
        ]))
        elements.append(t_inc)
        elements.append(Spacer(1, 12))

    # Full Expense Transactions (untruncated, repeating headers)
    elements.append(Paragraph(f"Expense Transactions ({len(data.expenses)})", sec_style))
    exp_table_data = [["Date", "Description", "Category", "Method", "Amount"]]
    for e in data.expenses:
        amt_txt = f"{cur_prefix}{e['amount']:,.2f}"
        if data.summary.mode == "groups" and e.get("my_share") is not None:
            amt_txt = f"{cur_prefix}{e['amount']:,.2f} (Share: {cur_prefix}{e['my_share']:,.2f})"
        exp_table_data.append([
            e["date"],
            Paragraph(xml_escape(str(e["description"] or "")), cell_style),
            e["category"],
            e["payment_method"],
            amt_txt,
        ])
    if len(exp_table_data) == 1:
        exp_table_data.append(["-", "No expenses recorded", "-", "-", f"{cur_prefix}0.00"])

    t_exp = Table(exp_table_data, colWidths=[68, 182, 85, 80, 125], repeatRows=1)
    t_exp.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), teal),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 8.2),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("GRID", (0, 0), (-1, -1), 0.5, border_clr),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, slate_bg]),
    ]))
    elements.append(t_exp)

    def _draw_footer(canvas, doc_obj):
        canvas.saveState()
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(colors.HexColor("#64748B"))
        canvas.drawString(36, 22, "FinMate | Smart Finance. Better Living. | Database-Verified Report")
        canvas.drawRightString(letter[0] - 36, 22, f"Page {doc_obj.page}")
        canvas.restoreState()

    doc.build(elements, onFirstPage=_draw_footer, onLaterPages=_draw_footer)
    buffer.seek(0)
    filename = f"finmate_{data.summary.mode}_report_{data.summary.start_date}_{data.summary.end_date}.pdf"
    return StreamingResponse(
        buffer,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )


@router.get("/master")
def get_monthly_master_report(
    month: Optional[int] = Query(None, ge=1, le=12),
    year: Optional[int] = Query(None, ge=2000, le=2100),
    current_user: User = Depends(require_registered_user),
    db: Session = Depends(get_db),
):
    """
    Returns the authenticated user's Monthly Master Report containing both:
    - Personal financial statement
    - All active groups consolidated and per-group statements
    Requires a verified active registered user session (never cached).
    """
    try:
        payload = build_master_report_payload(db, current_user, month=month, year=year)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return JSONResponse(
        content=payload,
        headers={
            "Cache-Control": "no-store, private, max-age=0",
            "Pragma": "no-cache",
        },
    )


@router.get("/master/export/pdf")
def export_monthly_master_report_pdf(
    month: Optional[int] = Query(None, ge=1, le=12),
    year: Optional[int] = Query(None, ge=2000, le=2100),
    current_user: User = Depends(require_registered_user),
    db: Session = Depends(get_db),
):
    """Downloads the Monthly Master Report PDF using strict verified session authentication."""
    try:
        payload = build_master_report_payload(db, current_user, month=month, year=year)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    pdf_bytes = render_master_report_pdf(payload)
    meta = payload["meta"]
    filename = f"finmate_master_report_{meta['year']:04d}_{meta['month']:02d}.pdf"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f"attachment; filename={filename}",
            "Cache-Control": "no-store, private, max-age=0",
            "Pragma": "no-cache",
        },
    )
