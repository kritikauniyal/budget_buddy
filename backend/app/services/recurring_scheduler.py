import calendar
import datetime
from typing import Optional
from zoneinfo import ZoneInfo
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError

from app.config import settings
from app.models.models import (
    RecurringExpense,
    RecurringExpenseExecution,
    Expense,
    ExpenseCategory,
    Group,
    GroupMember,
    GroupExpense,
    GroupExpenseSplit,
)
from app.services.activity_service import create_notification_if_enabled, log_user_activity


def get_configured_today() -> datetime.date:
    try:
        tz = ZoneInfo(settings.APP_TIMEZONE or "Asia/Kolkata")
        return datetime.datetime.now(tz).date()
    except Exception:
        return datetime.date.today()


def advance_due_date(curr: datetime.date, frequency: str) -> datetime.date:
    freq = (frequency or "monthly").lower().strip()
    if freq == "daily":
        return curr + datetime.timedelta(days=1)
    if freq == "weekly":
        return curr + datetime.timedelta(days=7)
    if freq == "yearly":
        next_y = curr.year + 1
        max_day = calendar.monthrange(next_y, curr.month)[1]
        return datetime.date(next_y, curr.month, min(curr.day, max_day))
    # monthly default
    m = curr.month + 1
    y = curr.year
    if m > 12:
        m = 1
        y += 1
    max_day = calendar.monthrange(y, m)[1]
    return datetime.date(y, m, min(curr.day, max_day))


def execute_single_recurring_occurrence(
    db: Session,
    rec: RecurringExpense,
    occ_date: datetime.date,
) -> Optional[RecurringExpenseExecution]:
    """
    Idempotently executes a single occurrence of a recurring expense using a unique execution_key.
    Supports both personal expenses and shared group expenses with equal splits.
    """
    exec_key = f"rec_{rec.id}_{occ_date.isoformat()}"
    already = db.query(RecurringExpenseExecution).filter(
        RecurringExpenseExecution.execution_key == exec_key
    ).first()
    if already:
        return None

    cat = db.query(ExpenseCategory).filter(
        ExpenseCategory.name.ilike(rec.category_name or "Bills")
    ).first()
    cat_id = cat.id if cat else None

    created_exp_id = None
    created_ge_id = None
    notif_action = "/recurring"

    if (rec.scope or "personal") == "group" and rec.group_id:
        members = db.query(GroupMember).filter(
            GroupMember.group_id == rec.group_id,
            GroupMember.status == "active",
        ).all()
        if not members:
            return None

        now_utc = datetime.datetime.utcnow()
        ge = GroupExpense(
            group_id=rec.group_id,
            paid_by=rec.user_id,
            reported_by=rec.user_id,
            confirmed_by=rec.user_id,
            confirmed_at=now_utc,
            reported_at=now_utc,
            category_id=cat_id,
            title=rec.title,
            amount=rec.amount,
            status="confirmed",
            split_type="equal",
            expense_date=occ_date,
            payment_method=rec.payment_method or "UPI",
            description=rec.notes or f"Auto-generated ({rec.frequency} recurring)",
        )
        db.add(ge)
        db.flush()
        created_ge_id = ge.id
        notif_action = f"/groups/{rec.group_id}"

        from decimal import Decimal
        tot = Decimal(str(rec.amount))
        n = len(members)
        base = (tot / Decimal(n)).quantize(Decimal("0.01"))
        rem = tot - (base * Decimal(n))
        for idx, m in enumerate(members):
            share = base + (rem if idx == 0 else Decimal("0.00"))
            db.add(GroupExpenseSplit(
                group_expense_id=ge.id,
                user_id=m.user_id,
                owed_amount=share,
                percentage=(Decimal("100.00") / Decimal(n)).quantize(Decimal("0.01")),
                is_settled=False,
            ))
    else:
        exp = Expense(
            user_id=rec.user_id,
            category_id=cat_id,
            amount=rec.amount,
            payment_method=rec.payment_method or "UPI",
            description=f"{rec.title} ({rec.frequency} recurring)",
            transaction_date=occ_date,
        )
        db.add(exp)
        db.flush()
        created_exp_id = exp.id
        notif_action = "/expenses"

    execution = RecurringExpenseExecution(
        recurring_expense_id=rec.id,
        execution_date=occ_date,
        execution_key=exec_key,
        expense_id=created_exp_id,
        group_expense_id=created_ge_id,
        status="executed",
        notes=f"Auto-logged ₹{float(rec.amount):,.2f} for {occ_date.isoformat()}",
    )
    db.add(execution)

    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        return None

    create_notification_if_enabled(
        db=db,
        user_id=rec.user_id,
        title=f"Recurring Expense Logged: {rec.title}",
        message=f"₹{float(rec.amount):,.2f} ({rec.frequency}) was automatically recorded for {occ_date.strftime('%b %d, %Y')}.",
        notif_type="recurring_reminder",
        action_url=notif_action,
        pref_field="recurring_alerts",
    )
    log_user_activity(
        db=db,
        user_id=rec.user_id,
        action="recurring_executed",
        summary=f"Auto-generated recurring expense '{rec.title}' (₹{float(rec.amount):,.2f})",
        entity_type="recurring_expense",
        entity_id=rec.id,
    )
    return execution


def process_due_recurring_expenses(
    db: Session,
    target_date: Optional[datetime.date] = None,
) -> dict:
    """
    Processes all active recurring expenses whose next_due_date <= target_date.
    Safe against server restarts and duplicate runs.
    """
    today = target_date or get_configured_today()
    active_items = db.query(RecurringExpense).filter(
        RecurringExpense.is_active == True,
        RecurringExpense.next_due_date <= today,
    ).all()

    executed_count = 0
    completed_count = 0

    for rec in active_items:
        if rec.status and rec.status != "active":
            continue

        cycles = 0
        while rec.next_due_date <= today and cycles < 12:
            if rec.end_date and rec.next_due_date > rec.end_date:
                rec.status = "completed"
                rec.is_active = False
                completed_count += 1
                break

            res = execute_single_recurring_occurrence(db, rec, rec.next_due_date)
            rec.last_run_at = datetime.datetime.utcnow()
            rec.next_due_date = advance_due_date(rec.next_due_date, rec.frequency)

            if rec.end_date and rec.next_due_date > rec.end_date:
                rec.status = "completed"
                rec.is_active = False
                completed_count += 1

            db.commit()
            if res is not None:
                executed_count += 1
            cycles += 1

    return {"executed": executed_count, "completed": completed_count, "checked_date": today.isoformat()}
