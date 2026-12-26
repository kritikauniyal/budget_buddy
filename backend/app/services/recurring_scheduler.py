import calendar
import datetime
from decimal import Decimal, ROUND_HALF_UP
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


def advance_due_date(
    curr: datetime.date,
    frequency: str,
    anchor_day: Optional[int] = None,
) -> datetime.date:
    """
    Advances `curr` by one recurrence interval while respecting short months
    (including February / leap years) via `anchor_day` so day-of-month never drifts.
    """
    freq = (frequency or "monthly").lower().strip()
    target_day = anchor_day or curr.day
    if freq == "daily":
        return curr + datetime.timedelta(days=1)
    if freq == "weekly":
        return curr + datetime.timedelta(days=7)
    if freq == "yearly":
        next_y = curr.year + 1
        max_day = calendar.monthrange(next_y, curr.month)[1]
        return datetime.date(next_y, curr.month, min(target_day, max_day))
    # monthly default
    m = curr.month + 1
    y = curr.year
    if m > 12:
        m = 1
        y += 1
    max_day = calendar.monthrange(y, m)[1]
    return datetime.date(y, m, min(target_day, max_day))


def execute_single_recurring_occurrence(
    db: Session,
    rec: RecurringExpense,
    occ_date: datetime.date,
) -> Optional[RecurringExpenseExecution]:
    """
    Idempotently executes a single occurrence of a recurring expense using a unique execution_key.
    Supports both personal expenses and shared group expenses with exact equal splits.
    """
    if rec.end_date and occ_date > rec.end_date:
        return None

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

    tot = Decimal(str(rec.amount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    created_exp_id = None
    created_ge_id = None
    notif_action = "/recurring"
    currency_sym = "₹"

    if (rec.scope or "personal") == "group" and rec.group_id:
        grp = db.query(Group).filter(Group.id == rec.group_id).first()
        if not grp:
            return None
        currency_sym = grp.currency or "₹"

        members = db.query(GroupMember).filter(
            GroupMember.group_id == rec.group_id,
            GroupMember.status == "active",
        ).order_by(GroupMember.id.asc()).all()
        if not members or not any(m.user_id == rec.user_id for m in members):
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
            amount=tot,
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

        n = len(members)
        base = (tot / Decimal(n)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        rem = tot - (base * Decimal(n))
        pct_base = (Decimal("100.00") / Decimal(n)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        pct_rem = Decimal("100.00") - (pct_base * Decimal(n))

        for idx, m in enumerate(members):
            share = base + (rem if idx == 0 else Decimal("0.00"))
            pct_val = pct_base + (pct_rem if idx == 0 else Decimal("0.00"))
            db.add(GroupExpenseSplit(
                group_expense_id=ge.id,
                user_id=m.user_id,
                owed_amount=share,
                percentage=pct_val,
                is_settled=False,
            ))
    else:
        exp = Expense(
            user_id=rec.user_id,
            category_id=cat_id,
            amount=tot,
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
        notes=f"Auto-logged {currency_sym}{float(tot):,.2f} for {occ_date.isoformat()}",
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
        message=f"{currency_sym}{float(tot):,.2f} ({rec.frequency}) was automatically recorded for {occ_date.strftime('%b %d, %Y')}.",
        notif_type="recurring_reminder",
        action_url=notif_action,
        pref_field="recurring_alerts",
    )
    log_user_activity(
        db=db,
        user_id=rec.user_id,
        action="recurring_executed",
        summary=f"Auto-generated recurring expense '{rec.title}' ({currency_sym}{float(tot):,.2f})",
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
    Safe against server restarts, short months, and concurrent/duplicate runs.
    """
    today = target_date or get_configured_today()
    due_ids = [
        r[0]
        for r in db.query(RecurringExpense.id).filter(
            RecurringExpense.is_active == True,
            RecurringExpense.next_due_date <= today,
        ).all()
    ]

    executed_count = 0
    completed_count = 0

    for rec_id in due_ids:
        try:
            rec = (
                db.query(RecurringExpense)
                .filter(RecurringExpense.id == rec_id)
                .with_for_update()
                .first()
            )
            if not rec or not rec.is_active or (rec.status and rec.status != "active"):
                db.rollback()
                continue

            anchor_day = rec.start_date.day if rec.start_date else rec.next_due_date.day
            cycles = 0
            generated_personal_months: set[tuple[int, int]] = set()

            while rec.next_due_date <= today and cycles < 366:
                if rec.end_date and rec.next_due_date > rec.end_date:
                    rec.status = "completed"
                    rec.is_active = False
                    completed_count += 1
                    break

                occ_date = rec.next_due_date
                res = execute_single_recurring_occurrence(db, rec, occ_date)
                rec.last_run_at = datetime.datetime.utcnow()
                rec.next_due_date = advance_due_date(occ_date, rec.frequency, anchor_day=anchor_day)

                if res is not None:
                    executed_count += 1
                    if (rec.scope or "personal") == "personal":
                        generated_personal_months.add((occ_date.month, occ_date.year))

                if rec.end_date and rec.next_due_date > rec.end_date:
                    rec.status = "completed"
                    rec.is_active = False
                    completed_count += 1
                    break

                cycles += 1

            db.commit()

            if generated_personal_months:
                from app.services.smart_alerts import evaluate_budget_alerts
                for m_val, y_val in generated_personal_months:
                    try:
                        evaluate_budget_alerts(db, rec.user_id, m_val, y_val)
                    except Exception:
                        pass
        except Exception:
            db.rollback()

    return {"executed": executed_count, "completed": completed_count, "checked_date": today.isoformat()}
