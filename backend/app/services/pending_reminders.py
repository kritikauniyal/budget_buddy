import datetime
import logging
import threading
from typing import Optional
from sqlalchemy.orm import Session

from app.config import settings
from app.database import SessionLocal
from app.models.models import (
    Group,
    GroupMember,
    GroupExpense,
    GroupExpenseReminder,
    Notification,
    User,
)

from app.services.activity_service import create_notification_if_enabled, is_notification_enabled
from app.services.master_report_service import dispatch_monthly_master_reports
from app.services.recurring_scheduler import process_due_recurring_expenses

logger = logging.getLogger("finmate.reminders")

_scheduler_stop_event: Optional[threading.Event] = None
_scheduler_thread: Optional[threading.Thread] = None


def _build_reminder_message(
    stage: int,
    expense: GroupExpense,
    group_name: str,
    reporter_name: str,
) -> tuple[str, str, str]:
    """
    Returns (notification_title, notification_message, notification_type)
    for reminder stages:
      1 = First reminder (24h) -> Reporter
      2 = Second reminder (48h) -> Reporter
      3 = Final overdue reminder (72h) -> Reporter
      4 = Admin overdue escalation (72h) -> Group Admin(s)
    """
    method = (expense.payment_method or "cash").strip().lower()
    if stage == 1:
        return (
            f"Pending Expense Reminder: {expense.title}",
            "You have a pending group expense. Please update the amount to complete the expense.",
            "pending_reminder",
        )
    if stage == 2:
        return (
            f"Second Reminder: {expense.title}",
            "Your group expense is still waiting for amount confirmation. Please update it.",
            "pending_reminder",
        )
    if stage == 3:
        return (
            f"Overdue Expense: {expense.title}",
            "This expense is overdue and still needs confirmation. Please update the amount or cancel it.",
            "pending_overdue",
        )
    return (
        f"Overdue Pending Expense in {group_name}",
        f"{reporter_name}'s {method} expense '{expense.title}' has been pending for over 72 hours and still needs confirmation.",
        "pending_overdue",
    )


def schedule_pending_expense_reminders(
    db: Session,
    expense: GroupExpense,
    base_time: Optional[datetime.datetime] = None,
):
    """
    Creates persistent MySQL reminder schedules (24h, 48h, 72h reporter, 72h admin)
    idempotently for a pending_amount expense.
    """
    if expense.status != "pending_amount":
        return

    anchor = base_time or expense.reported_at or expense.created_at or datetime.datetime.utcnow()
    reporter_id = expense.reported_by or expense.paid_by

    grp = db.query(Group).filter(Group.id == expense.group_id).first()
    reporter = db.query(User).filter(User.id == reporter_id).first()
    group_name = grp.name if grp else "Group"
    reporter_name = reporter.full_name if reporter else "A member"

    stage_specs = [
        (1, reporter_id, anchor + datetime.timedelta(hours=settings.PENDING_REMINDER_1_HOURS)),
        (2, reporter_id, anchor + datetime.timedelta(hours=settings.PENDING_REMINDER_2_HOURS)),
        (3, reporter_id, anchor + datetime.timedelta(hours=settings.PENDING_REMINDER_3_HOURS)),
    ]

    # Add 72h admin escalation for every active admin in the group
    admins = db.query(GroupMember).filter(
        GroupMember.group_id == expense.group_id,
        GroupMember.role == "admin",
        GroupMember.status == "active",
    ).all()
    for admin in admins:
        # Avoid sending two simultaneous 72h notifications if reporter is the admin
        if admin.user_id != reporter_id:
            stage_specs.append(
                (4, admin.user_id, anchor + datetime.timedelta(hours=settings.PENDING_REMINDER_3_HOURS))
            )

    for stage, recipient_id, sched_dt in stage_specs:
        r_key = f"exp_{expense.id}_stage_{stage}_user_{recipient_id}"
        exists = db.query(GroupExpenseReminder).filter(
            GroupExpenseReminder.reminder_key == r_key
        ).first()
        if exists:
            continue

        _, msg_preview, _ = _build_reminder_message(stage, expense, group_name, reporter_name)
        db.add(
            GroupExpenseReminder(
                group_expense_id=expense.id,
                group_id=expense.group_id,
                recipient_user_id=recipient_id,
                reminder_stage=stage,
                reminder_key=r_key,
                status="scheduled",
                scheduled_for=sched_dt,
                message=msg_preview[:255],
            )
        )


def cancel_pending_expense_reminders(
    db: Session,
    group_expense_id: int,
    now: Optional[datetime.datetime] = None,
):
    """Immediately cancels all scheduled future reminders once an expense is confirmed or cancelled."""
    ts = now or datetime.datetime.utcnow()
    db.query(GroupExpenseReminder).filter(
        GroupExpenseReminder.group_expense_id == group_expense_id,
        GroupExpenseReminder.status == "scheduled",
    ).update(
        {"status": "cancelled", "cancelled_at": ts},
        synchronize_session=False,
    )


def process_due_pending_reminders(
    db: Session,
    now: Optional[datetime.datetime] = None,
) -> dict:
    """
    Scans persisted MySQL reminders whose scheduled_for <= now.
    - Atomically transitions status 'scheduled' -> 'sent' to prevent duplicates across workers/restarts.
    - Skips and cancels reminders whose parent expense is no longer pending_amount.
    - Creates FinMate notifications linking directly to the pending expense.
    """
    current_time = now or datetime.datetime.utcnow()
    due_rows = (
        db.query(GroupExpenseReminder)
        .filter(
            GroupExpenseReminder.status == "scheduled",
            GroupExpenseReminder.scheduled_for <= current_time,
        )
        .order_by(GroupExpenseReminder.scheduled_for.asc(), GroupExpenseReminder.id.asc())
        .all()
    )

    sent_count = 0
    cancelled_count = 0

    for rem in due_rows:
        exp = db.query(GroupExpense).filter(GroupExpense.id == rem.group_expense_id).first()
        if not exp or exp.status != "pending_amount":
            updated = (
                db.query(GroupExpenseReminder)
                .filter(
                    GroupExpenseReminder.id == rem.id,
                    GroupExpenseReminder.status == "scheduled",
                )
                .update(
                    {"status": "cancelled", "cancelled_at": current_time},
                    synchronize_session=False,
                )
            )
            db.commit()
            if updated:
                cancelled_count += 1
            continue

        # Atomic guard: claim this scheduled reminder before creating any notification
        claimed = (
            db.query(GroupExpenseReminder)
            .filter(
                GroupExpenseReminder.id == rem.id,
                GroupExpenseReminder.status == "scheduled",
            )
            .update(
                {"status": "sent", "sent_at": current_time},
                synchronize_session=False,
            )
        )
        if claimed == 0:
            db.rollback()
            continue

        grp = db.query(Group).filter(Group.id == exp.group_id).first()
        reporter_id = exp.reported_by or exp.paid_by
        reporter = db.query(User).filter(User.id == reporter_id).first()

        title, message, note_type = _build_reminder_message(
            rem.reminder_stage,
            exp,
            grp.name if grp else "Group",
            reporter.full_name if reporter else "A member",
        )
        action_url = f"/groups/{exp.group_id}?tab=expenses&pending_expense={exp.id}"

        note = create_notification_if_enabled(
            db=db,
            user_id=rem.recipient_user_id,
            title=title[:150],
            message=message[:255],
            notif_type=note_type,
            action_url=action_url,
            pref_field="pending_reminders",
            dedupe_key=f"pend_rem:{rem.id}",
        )
        note_id = note.id if note else None

        db.query(GroupExpenseReminder).filter(GroupExpenseReminder.id == rem.id).update(
            {"notification_id": note_id, "message": message[:255]},
            synchronize_session=False,
        )
        db.commit()
        sent_count += 1

    return {"sent": sent_count, "cancelled": cancelled_count, "checked_at": current_time.isoformat()}


def _scheduler_loop(stop_event: threading.Event):
    poll_secs = max(10, int(settings.PENDING_REMINDER_POLL_SECONDS or 60))
    # Let uvicorn bind $PORT before starting periodic background DB cycles
    if stop_event.wait(5):
        return
    while not stop_event.is_set():
        db = SessionLocal()
        try:
            res = process_due_pending_reminders(db)
            rec_res = process_due_recurring_expenses(db)
            mr_res = dispatch_monthly_master_reports(db)
            if res["sent"] > 0 or res["cancelled"] > 0 or rec_res["executed"] > 0 or mr_res.get("sent", 0) > 0:
                logger.info("Background worker cycle: reminders=%s recurring=%s master_report=%s", res, rec_res, mr_res)
        except Exception as exc:
            logger.warning("Pending expense reminder cycle skipped: %s", exc)
            try:
                db.rollback()
            except Exception:
                pass
        finally:
            db.close()

        stop_event.wait(poll_secs)


def start_reminder_scheduler():
    """Starts the persistent background reminder worker thread safely once."""
    global _scheduler_stop_event, _scheduler_thread
    if _scheduler_thread and _scheduler_thread.is_alive():
        return
    _scheduler_stop_event = threading.Event()
    _scheduler_thread = threading.Thread(
        target=_scheduler_loop,
        args=(_scheduler_stop_event,),
        name="finmate-pending-reminder-worker",
        daemon=True,
    )
    _scheduler_thread.start()
    logger.info("Started FinMate pending expense reminder scheduler.")


def stop_reminder_scheduler():
    """Signals the background reminder worker thread to exit cleanly on shutdown."""
    global _scheduler_stop_event, _scheduler_thread
    if _scheduler_stop_event:
        _scheduler_stop_event.set()
    if _scheduler_thread and _scheduler_thread.is_alive():
        _scheduler_thread.join(timeout=2)
    _scheduler_stop_event = None
    _scheduler_thread = None
