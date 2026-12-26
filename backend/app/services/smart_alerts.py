import datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from collections import defaultdict
from typing import Optional, List
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError

from app.models.models import (
    MonthlyBudget,
    CategoryBudget,
    BudgetAlertHistory,
    Expense,
    ExpenseCategory,
    Notification,
    UnusualSpendingAlert,
)
from app.services.activity_service import create_notification_if_enabled, is_notification_enabled
from app.services.recurring_scheduler import get_configured_today


def _dec(val) -> Decimal:
    try:
        d = Decimal(str(val or 0))
    except (InvalidOperation, ValueError, TypeError):
        return Decimal("0.00")
    if not d.is_finite():
        return Decimal("0.00")
    return d.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _eval_threshold(spent: Decimal, limit: Decimal) -> int:
    if limit <= Decimal("0.00"):
        return 0
    if spent > limit:
        return 101
    if spent == limit:
        return 100
    if (spent * Decimal("100")) >= (limit * Decimal("80")):
        return 80
    return 0


def _prune_unreached_alerts(
    db: Session,
    user_id: int,
    mb_id: int,
    cat_id: Optional[int],
    month: int,
    year: int,
    active_threshold: int,
):
    q = db.query(BudgetAlertHistory).filter(
        BudgetAlertHistory.user_id == user_id,
        BudgetAlertHistory.monthly_budget_id == mb_id,
        BudgetAlertHistory.month == month,
        BudgetAlertHistory.year == year,
        BudgetAlertHistory.threshold > active_threshold,
    )
    if cat_id is None:
        q = q.filter(BudgetAlertHistory.category_id.is_(None))
    else:
        q = q.filter(BudgetAlertHistory.category_id == cat_id)
    deleted = q.delete(synchronize_session=False)
    if deleted:
        db.commit()


def _get_period_bounds(mb: MonthlyBudget) -> tuple[datetime.date, datetime.date]:
    if mb.start_date and mb.end_date:
        return mb.start_date, mb.end_date
    import calendar
    last_day = calendar.monthrange(mb.year, mb.month)[1]
    return datetime.date(mb.year, mb.month, 1), datetime.date(mb.year, mb.month, last_day)


def _record_budget_alert(
    db: Session,
    user_id: int,
    mb_id: int,
    cat_id: Optional[int],
    month: int,
    year: int,
    threshold: int,
    title: str,
    message: str,
    notif_type: str,
):
    alert_key = f"u_{user_id}_b_{mb_id}_c_{cat_id or 0}_{year}_{month}_t_{threshold}"
    exists = db.query(BudgetAlertHistory).filter(BudgetAlertHistory.alert_key == alert_key).first()
    if exists:
        return

    note = create_notification_if_enabled(
        db=db,
        user_id=user_id,
        title=title,
        message=message,
        notif_type=notif_type,
        action_url="/budgets",
        pref_field="budget_alerts",
    )
    db.flush()

    hist = BudgetAlertHistory(
        user_id=user_id,
        monthly_budget_id=mb_id,
        category_id=cat_id,
        month=month,
        year=year,
        threshold=threshold,
        alert_key=alert_key,
        notification_id=note.id if note else None,
    )
    db.add(hist)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()


def evaluate_budget_alerts(
    db: Session,
    user_id: int,
    month: Optional[int] = None,
    year: Optional[int] = None,
    currency: str = "₹",
):
    """
    Evaluates Monthly & Category budgets strictly from confirmed personal Expense rows.
    Fires deduplicated alerts at 80%, 100%, and >100% overspending using Decimal math.
    """
    today = get_configured_today()
    m = month or today.month
    y = year or today.year

    mb = db.query(MonthlyBudget).filter(
        MonthlyBudget.user_id == user_id,
        MonthlyBudget.month == m,
        MonthlyBudget.year == y,
    ).first()
    if not mb:
        return

    s_date, e_date = _get_period_bounds(mb)
    expenses = db.query(Expense).filter(
        Expense.user_id == user_id,
        Expense.transaction_date >= s_date,
        Expense.transaction_date <= e_date,
    ).all()

    total_spent = sum((_dec(e.amount) for e in expenses), Decimal("0.00"))
    total_budget = _dec(mb.total_budget)
    period_label = datetime.date(y, m, 1).strftime("%B %Y")

    overall_thresh = _eval_threshold(total_spent, total_budget)
    _prune_unreached_alerts(db, user_id, mb.id, None, m, y, overall_thresh)

    if total_budget > Decimal("0.00") and overall_thresh > 0:
        pct = float((total_spent / total_budget) * Decimal("100"))
        if overall_thresh == 101:
            _record_budget_alert(
                db, user_id, mb.id, None, m, y, 101,
                f"Overspending Alert - {period_label}",
                f"You have exceeded your monthly budget ({currency}{float(total_spent):,.2f} of {currency}{float(total_budget):,.2f}).",
                "budget_exceeded",
            )
        elif overall_thresh == 100:
            _record_budget_alert(
                db, user_id, mb.id, None, m, y, 100,
                f"Monthly Budget Limit Reached - {period_label}",
                "Your monthly budget limit has been reached.",
                "budget_exceeded",
            )
        elif overall_thresh == 80:
            _record_budget_alert(
                db, user_id, mb.id, None, m, y, 80,
                f"Budget Warning (80% Used) - {period_label}",
                f"You have used {pct:.0f}% of your monthly budget.",
                "budget_warning",
            )

    # Category-level budgets
    cat_map = {c.id: c.name for c in db.query(ExpenseCategory).all()}
    cat_spent = defaultdict(lambda: Decimal("0.00"))
    for exp in expenses:
        if exp.category_id:
            cat_spent[exp.category_id] += _dec(exp.amount)

    for cb in mb.category_budgets:
        cb_amt = _dec(cb.budgeted_amount)
        if cb_amt <= Decimal("0.00"):
            continue
        spent = cat_spent.get(cb.category_id, Decimal("0.00"))
        cname = cat_map.get(cb.category_id, "Category")
        c_thresh = _eval_threshold(spent, cb_amt)
        _prune_unreached_alerts(db, user_id, mb.id, cb.category_id, m, y, c_thresh)

        if c_thresh == 0:
            continue
        c_pct = float((spent / cb_amt) * Decimal("100"))

        if c_thresh == 101:
            _record_budget_alert(
                db, user_id, mb.id, cb.category_id, m, y, 101,
                f"{cname} Overspending Alert",
                f"You have exceeded your {cname} budget ({currency}{float(spent):,.2f} of {currency}{float(cb_amt):,.2f}).",
                "budget_exceeded",
            )
        elif c_thresh == 100:
            _record_budget_alert(
                db, user_id, mb.id, cb.category_id, m, y, 100,
                f"{cname} Budget Limit Reached",
                f"Your {cname} budget limit has been reached.",
                "budget_exceeded",
            )
        elif c_thresh == 80:
            _record_budget_alert(
                db, user_id, mb.id, cb.category_id, m, y, 80,
                f"{cname} Budget Alert (80%)",
                f"You have used {c_pct:.0f}% of your {cname} budget.",
                "budget_warning",
            )


def _format_ym(ym: tuple) -> str:
    return datetime.date(ym[0], ym[1], 1).strftime("%b %Y")


def _upsert_unusual_alert(
    db: Session,
    user_id: int,
    event_key: str,
    period_key: str,
    category_id: Optional[int],
    category_name: str,
    title: str,
    reason: str,
    comparison_period: str,
    current_amount: Decimal,
    baseline_amount: Decimal,
    spending_difference: Decimal,
    percent_increase: Decimal,
    action_url: str = "/dashboard",
):
    existing = db.query(UnusualSpendingAlert).filter(
        UnusualSpendingAlert.user_id == user_id,
        UnusualSpendingAlert.event_key == event_key,
    ).first()

    if existing:
        existing.title = title
        existing.reason = reason
        existing.comparison_period = comparison_period
        existing.current_amount = current_amount
        existing.baseline_amount = baseline_amount
        existing.spending_difference = spending_difference
        existing.percent_increase = percent_increase
        db.commit()
        return

    alert_row = UnusualSpendingAlert(
        user_id=user_id,
        category_id=category_id,
        category_name=category_name,
        period_key=period_key,
        event_key=event_key,
        title=title,
        reason=reason,
        comparison_period=comparison_period,
        current_amount=current_amount,
        baseline_amount=baseline_amount,
        spending_difference=spending_difference,
        percent_increase=percent_increase,
        is_dismissed=False,
    )
    db.add(alert_row)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        return

    # Send one in-app notification for this spending event (duplicate prevented by UnusualSpendingAlert)
    create_notification_if_enabled(
        db=db,
        user_id=user_id,
        title=title,
        message=reason,
        notif_type="unusual_spending",
        action_url=action_url,
        pref_field="unusual_spending_alerts",
    )
    db.commit()


def evaluate_unusual_spending(
    db: Session,
    user_id: int,
    category_id: Optional[int] = None,
    tx_date: Optional[datetime.date] = None,
):
    """
    Rule-based comparison of confirmed personal expenses against prior months' historical averages.
    Excludes pending/cancelled group records and requires >= 2 historical months and >= 3 prior expenses.
    """
    if not is_notification_enabled(db, user_id, "unusual_spending_alerts"):
        return

    ref_date = tx_date or get_configured_today()
    cur_ym = (ref_date.year, ref_date.month)
    period_key = f"{ref_date.year:04d}-{ref_date.month:02d}"
    month_label = ref_date.strftime("%B %Y")

    all_expenses = db.query(Expense).filter(Expense.user_id == user_id).all()
    prior_expenses = [
        e for e in all_expenses
        if e.transaction_date and (e.transaction_date.year, e.transaction_date.month) < cur_ym
    ]

    monthly_totals = defaultdict(lambda: Decimal("0.00"))
    cat_monthly = defaultdict(lambda: defaultdict(lambda: Decimal("0.00")))
    cat_prior_counts = defaultdict(int)

    for e in all_expenses:
        if not e.transaction_date:
            continue
        ym = (e.transaction_date.year, e.transaction_date.month)
        amt = _dec(e.amount)
        monthly_totals[ym] += amt
        if e.category_id:
            cat_monthly[e.category_id][ym] += amt
            if ym < cur_ym:
                cat_prior_counts[e.category_id] += 1

    past_months = sorted(ym for ym in monthly_totals if ym < cur_ym)
    overall_event_key = f"overall:{period_key}"

    if len(past_months) >= 2 and len(prior_expenses) >= 3:
        hist_avg = _dec(sum(monthly_totals[ym] for ym in past_months) / Decimal(len(past_months)))
        cur_tot = _dec(monthly_totals.get(cur_ym, Decimal("0.00")))
        diff = _dec(cur_tot - hist_avg)
        if hist_avg > Decimal("0.00") and cur_tot >= _dec(hist_avg * Decimal("1.4")) and diff >= Decimal("1000.00"):
            pct_over = _dec((diff / hist_avg) * Decimal("100"))
            comp_period = f"{month_label} vs {len(past_months)}-month avg ({_format_ym(past_months[0])}–{_format_ym(past_months[-1])})"
            _upsert_unusual_alert(
                db=db,
                user_id=user_id,
                event_key=overall_event_key,
                period_key=period_key,
                category_id=None,
                category_name="Overall Monthly Spending",
                title=f"Unusual Monthly Spending ({month_label})",
                reason=f"Confirmed spending in {month_label} reached ₹{float(cur_tot):,.2f}, which is {float(pct_over):.0f}% (₹{float(diff):,.2f}) above your {len(past_months)}-month average of ₹{float(hist_avg):,.2f}.",
                comparison_period=comp_period,
                current_amount=cur_tot,
                baseline_amount=hist_avg,
                spending_difference=diff,
                percent_increase=pct_over,
                action_url="/dashboard",
            )
        else:
            db.query(UnusualSpendingAlert).filter(
                UnusualSpendingAlert.user_id == user_id,
                UnusualSpendingAlert.event_key == overall_event_key,
            ).delete(synchronize_session=False)
            db.commit()
    else:
        db.query(UnusualSpendingAlert).filter(
            UnusualSpendingAlert.user_id == user_id,
            UnusualSpendingAlert.event_key == overall_event_key,
        ).delete(synchronize_session=False)
        db.commit()

    # Evaluate specified category or all categories active in current month
    if category_id:
        target_cids = [category_id]
    else:
        target_cids = [cid for cid, ym_map in cat_monthly.items() if cur_ym in ym_map]

    cat_map = {c.id: c.name for c in db.query(ExpenseCategory).all()}
    for cid in target_cids:
        ym_map = cat_monthly.get(cid, {})
        past_cat_months = sorted(ym for ym in ym_map if ym < cur_ym)
        cat_event_key = f"cat:{cid}:{period_key}"
        if len(past_cat_months) >= 2 and cat_prior_counts.get(cid, 0) >= 2:
            cat_hist_avg = _dec(sum(ym_map[ym] for ym in past_cat_months) / Decimal(len(past_cat_months)))
            cur_cat_tot = _dec(ym_map.get(cur_ym, Decimal("0.00")))
            cat_diff = _dec(cur_cat_tot - cat_hist_avg)
            if cat_hist_avg > Decimal("0.00") and cur_cat_tot >= _dec(cat_hist_avg * Decimal("1.5")) and cat_diff >= Decimal("500.00"):
                cname = cat_map.get(cid, "Category")
                pct_over = _dec((cat_diff / cat_hist_avg) * Decimal("100"))
                comp_period = f"{month_label} vs {len(past_cat_months)}-month {cname} avg ({_format_ym(past_cat_months[0])}–{_format_ym(past_cat_months[-1])})"
                _upsert_unusual_alert(
                    db=db,
                    user_id=user_id,
                    event_key=cat_event_key,
                    period_key=period_key,
                    category_id=cid,
                    category_name=cname,
                    title=f"Unusual {cname} Spending ({month_label})",
                    reason=f"Confirmed {cname} spending in {month_label} reached ₹{float(cur_cat_tot):,.2f}, which is {float(pct_over):.0f}% (₹{float(cat_diff):,.2f}) above your {len(past_cat_months)}-month {cname} average of ₹{float(cat_hist_avg):,.2f}.",
                    comparison_period=comp_period,
                    current_amount=cur_cat_tot,
                    baseline_amount=cat_hist_avg,
                    spending_difference=cat_diff,
                    percent_increase=pct_over,
                    action_url="/dashboard",
                )
                continue

        db.query(UnusualSpendingAlert).filter(
            UnusualSpendingAlert.user_id == user_id,
            UnusualSpendingAlert.event_key == cat_event_key,
        ).delete(synchronize_session=False)
        db.commit()


def get_user_unusual_spending_alerts(db: Session, user_id: int) -> List[dict]:
    if not is_notification_enabled(db, user_id, "unusual_spending_alerts"):
        return []
    try:
        evaluate_unusual_spending(db, user_id)
    except Exception:
        pass
    rows = db.query(UnusualSpendingAlert).filter(
        UnusualSpendingAlert.user_id == user_id,
        UnusualSpendingAlert.is_dismissed == False,
    ).order_by(UnusualSpendingAlert.generated_at.desc(), UnusualSpendingAlert.id.desc()).all()
    return [
        {
            "id": r.id,
            "title": r.title,
            "reason": r.reason,
            "category": r.category_name,
            "comparison_period": r.comparison_period,
            "current_amount": float(r.current_amount),
            "baseline_amount": float(r.baseline_amount),
            "spending_difference": float(r.spending_difference),
            "percent_increase": float(r.percent_increase),
            "generated_at": r.generated_at.strftime("%b %d, %Y") if r.generated_at else "",
        }
        for r in rows
    ]
