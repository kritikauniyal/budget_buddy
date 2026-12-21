import datetime
from decimal import Decimal
from collections import defaultdict
from typing import Optional
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError

from app.models.models import (
    MonthlyBudget,
    CategoryBudget,
    BudgetAlertHistory,
    Expense,
    ExpenseCategory,
    Notification,
)
from app.services.activity_service import create_notification_if_enabled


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
):
    """
    Evaluates Monthly & Category budgets strictly from confirmed personal Expense rows.
    Fires deduplicated alerts at 80%, 100%, and >100% overspending.
    """
    today = datetime.date.today()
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

    total_spent = sum((Decimal(str(e.amount)) for e in expenses), Decimal("0.00"))
    total_budget = Decimal(str(mb.total_budget or 0))
    period_label = datetime.date(y, m, 1).strftime("%B %Y")

    if total_budget > 0:
        pct = float((total_spent / total_budget) * Decimal("100"))
        if pct > 100.0:
            _record_budget_alert(
                db, user_id, mb.id, None, m, y, 101,
                f"Overspending Alert - {period_label}",
                f"You have spent ₹{float(total_spent):,.2f}, exceeding your ₹{float(total_budget):,.2f} monthly budget ({pct:.1f}%).",
                "budget_exceeded",
            )
        elif abs(pct - 100.0) < 0.01 or pct >= 100.0:
            _record_budget_alert(
                db, user_id, mb.id, None, m, y, 100,
                f"Monthly Budget Limit Reached - {period_label}",
                f"Your monthly budget of ₹{float(total_budget):,.2f} has been reached (100% used).",
                "budget_exceeded",
            )
        elif pct >= 80.0:
            _record_budget_alert(
                db, user_id, mb.id, None, m, y, 80,
                f"Budget Warning (80% Used) - {period_label}",
                f"You have used {pct:.1f}% of your monthly budget.",
                "budget_warning",
            )

    # Category-level budgets
    cat_map = {c.id: c.name for c in db.query(ExpenseCategory).all()}
    cat_spent = defaultdict(lambda: Decimal("0.00"))
    for exp in expenses:
        if exp.category_id:
            cat_spent[exp.category_id] += Decimal(str(exp.amount))

    for cb in mb.category_budgets:
        cb_amt = Decimal(str(cb.budgeted_amount or 0))
        if cb_amt <= 0:
            continue
        spent = cat_spent.get(cb.category_id, Decimal("0.00"))
        cname = cat_map.get(cb.category_id, "Category")
        c_pct = float((spent / cb_amt) * Decimal("100"))

        if c_pct > 100.0:
            _record_budget_alert(
                db, user_id, mb.id, cb.category_id, m, y, 101,
                f"{cname} Overspending Alert",
                f"You spent ₹{float(spent):,.2f} on {cname}, surpassing your ₹{float(cb_amt):,.2f} budget.",
                "budget_exceeded",
            )
        elif c_pct >= 100.0:
            _record_budget_alert(
                db, user_id, mb.id, cb.category_id, m, y, 100,
                f"{cname} Budget Limit Reached",
                f"Your {cname} budget limit has been reached.",
                "budget_exceeded",
            )
        elif c_pct >= 80.0:
            _record_budget_alert(
                db, user_id, mb.id, cb.category_id, m, y, 80,
                f"{cname} Budget Alert (80%)",
                f"You have used {c_pct:.0f}% of your {cname} budget.",
                "budget_warning",
            )


def evaluate_unusual_spending(
    db: Session,
    user_id: int,
    category_id: Optional[int] = None,
    tx_date: Optional[datetime.date] = None,
):
    """
    Compares current month's confirmed spending against historical monthly averages.
    Requires at least 2 historical months of recorded spending before alerting to prevent false positives.
    """
    ref_date = tx_date or datetime.date.today()
    cur_ym = (ref_date.year, ref_date.month)

    all_expenses = db.query(Expense).filter(Expense.user_id == user_id).all()
    if len(all_expenses) < 4:
        return

    monthly_totals = defaultdict(lambda: Decimal("0.00"))
    cat_monthly = defaultdict(lambda: Decimal("0.00"))

    for e in all_expenses:
        ym = (e.transaction_date.year, e.transaction_date.month)
        monthly_totals[ym] += Decimal(str(e.amount))
        if category_id and e.category_id == category_id:
            cat_monthly[ym] += Decimal(str(e.amount))

    past_months = [ym for ym in monthly_totals if ym < cur_ym]
    if len(past_months) >= 2:
        hist_avg = float(sum(monthly_totals[ym] for ym in past_months)) / len(past_months)
        cur_tot = float(monthly_totals.get(cur_ym, Decimal("0.00")))
        if hist_avg > 0 and cur_tot >= hist_avg * 1.4 and (cur_tot - hist_avg) >= 1000.0:
            title = f"Unusual Monthly Spending ({ref_date.strftime('%B %Y')})"
            dup = db.query(Notification).filter(
                Notification.user_id == user_id,
                Notification.type == "unusual_spending",
                Notification.title == title,
            ).first()
            if not dup:
                pct_over = ((cur_tot - hist_avg) / hist_avg) * 100.0
                create_notification_if_enabled(
                    db=db,
                    user_id=user_id,
                    title=title,
                    message=f"Total spending this month (₹{cur_tot:,.0f}) is {pct_over:.0f}% above your {len(past_months)}-month average (₹{hist_avg:,.0f}).",
                    notif_type="unusual_spending",
                    action_url="/reports",
                    pref_field="unusual_spending_alerts",
                )
                db.commit()

    if category_id:
        past_cat_months = [ym for ym in cat_monthly if ym < cur_ym]
        if len(past_cat_months) >= 2:
            cat_hist_avg = float(sum(cat_monthly[ym] for ym in past_cat_months)) / len(past_cat_months)
            cur_cat_tot = float(cat_monthly.get(cur_ym, Decimal("0.00")))
            if cat_hist_avg > 0 and cur_cat_tot >= cat_hist_avg * 1.5 and (cur_cat_tot - cat_hist_avg) >= 500.0:
                cat = db.query(ExpenseCategory).filter(ExpenseCategory.id == category_id).first()
                cname = cat.name if cat else "Category"
                title = f"Unusual {cname} Spending ({ref_date.strftime('%B %Y')})"
                dup = db.query(Notification).filter(
                    Notification.user_id == user_id,
                    Notification.type == "unusual_spending",
                    Notification.title == title,
                ).first()
                if not dup:
                    pct_over = ((cur_cat_tot - cat_hist_avg) / cat_hist_avg) * 100.0
                    create_notification_if_enabled(
                        db=db,
                        user_id=user_id,
                        title=title,
                        message=f"Your {cname} spending (₹{cur_cat_tot:,.0f}) is {pct_over:.0f}% higher than your historical average (₹{cat_hist_avg:,.0f}).",
                        notif_type="unusual_spending",
                        action_url="/reports",
                        pref_field="unusual_spending_alerts",
                    )
                    db.commit()
