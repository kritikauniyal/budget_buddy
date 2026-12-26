import datetime
from typing import List, Optional
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.database import get_db
from app.models.models import (
    RecurringExpense,
    RecurringExpenseExecution,
    Group,
    GroupMember,
    User,
)
from app.dependencies.auth import get_current_user
from app.services.recurring_scheduler import (
    execute_single_recurring_occurrence,
    advance_due_date,
    get_configured_today,
)
from app.services.smart_alerts import evaluate_budget_alerts
from app.services.activity_service import log_user_activity

router = APIRouter(prefix="/api/recurring", tags=["Recurring Expenses"])

VALID_FREQUENCIES = {"daily", "weekly", "monthly", "yearly"}
VALID_SCOPES = {"personal", "group"}


class RecurringCreateIn(BaseModel):
    title: str
    amount: Decimal
    category_name: Optional[str] = "Bills"
    frequency: Optional[str] = "monthly"  # daily, weekly, monthly, yearly
    scope: Optional[str] = "personal"  # personal, group
    group_id: Optional[int] = None
    payment_method: Optional[str] = "UPI"
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    next_due_date: Optional[str] = None
    notes: Optional[str] = None


class RecurringUpdateIn(BaseModel):
    title: Optional[str] = None
    amount: Optional[Decimal] = None
    category_name: Optional[str] = None
    frequency: Optional[str] = None
    scope: Optional[str] = None
    group_id: Optional[int] = None
    payment_method: Optional[str] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    next_due_date: Optional[str] = None
    notes: Optional[str] = None


class RecurringOut(BaseModel):
    id: int
    user_id: int
    title: str
    amount: float
    category_name: str
    frequency: str
    scope: str = "personal"
    group_id: Optional[int] = None
    group_name: Optional[str] = None
    payment_method: str = "UPI"
    start_date: str
    end_date: Optional[str] = None
    next_due_date: str
    status: str = "active"
    is_active: bool
    notes: Optional[str] = None
    created_at: str


class RecurringHistoryOut(BaseModel):
    id: int
    recurring_expense_id: int
    recurring_title: Optional[str] = None
    scope: Optional[str] = None
    group_name: Optional[str] = None
    amount: Optional[float] = None
    frequency: Optional[str] = None
    execution_date: str
    expense_id: Optional[int] = None
    group_expense_id: Optional[int] = None
    status: str
    notes: Optional[str] = None
    executed_at: str


def _money_pos(val) -> Decimal:
    try:
        dec = Decimal(str(val))
    except (InvalidOperation, ValueError, TypeError):
        raise HTTPException(status_code=400, detail="Invalid monetary amount.")
    if not dec.is_finite() or dec <= Decimal("0.00"):
        raise HTTPException(status_code=400, detail="Amount must be greater than 0.")
    return dec.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _parse_date(val: str, field_name: str) -> datetime.date:
    try:
        return datetime.datetime.strptime(val, "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Invalid {field_name} format (expected YYYY-MM-DD)")


def _active_group_ids(db: Session, user_id: int) -> List[int]:
    return [
        r[0]
        for r in db.query(GroupMember.group_id).filter(
            GroupMember.user_id == user_id,
            GroupMember.status == "active",
        ).all()
    ]


def _verify_group_access(db: Session, group_id: Optional[int], user_id: int) -> Group:
    if not group_id:
        raise HTTPException(status_code=400, detail="group_id is required for group recurring expenses")
    grp = db.query(Group).filter(Group.id == group_id).first()
    if not grp:
        raise HTTPException(status_code=404, detail="Group not found")
    mem = db.query(GroupMember).filter(
        GroupMember.group_id == group_id,
        GroupMember.user_id == user_id,
        GroupMember.status == "active",
    ).first()
    if not mem:
        raise HTTPException(status_code=403, detail="You are not an active member of this group")
    return grp


def _get_authorized_recurring(
    db: Session,
    recurring_id: int,
    current_user: User,
    for_update: bool = False,
) -> RecurringExpense:
    q = db.query(RecurringExpense).filter(RecurringExpense.id == recurring_id)
    if for_update:
        q = q.with_for_update()
    item = q.first()
    if not item:
        raise HTTPException(status_code=404, detail="Recurring expense not found")

    if item.user_id == current_user.id:
        return item

    if (item.scope or "personal") == "group" and item.group_id:
        mem = db.query(GroupMember).filter(
            GroupMember.group_id == item.group_id,
            GroupMember.user_id == current_user.id,
            GroupMember.status == "active",
        ).first()
        if mem:
            return item

    raise HTTPException(status_code=404, detail="Recurring expense not found")


def _to_recurring_out(it: RecurringExpense, group_map: dict) -> RecurringOut:
    grp = group_map.get(it.group_id) if it.group_id else None
    return RecurringOut(
        id=it.id,
        user_id=it.user_id,
        title=it.title,
        amount=float(it.amount),
        category_name=it.category_name,
        frequency=it.frequency,
        scope=it.scope or "personal",
        group_id=it.group_id,
        group_name=grp.name if grp else None,
        payment_method=it.payment_method or "UPI",
        start_date=it.start_date.strftime("%Y-%m-%d"),
        end_date=it.end_date.strftime("%Y-%m-%d") if it.end_date else None,
        next_due_date=it.next_due_date.strftime("%Y-%m-%d"),
        status=it.status or ("active" if it.is_active else "paused"),
        is_active=bool(it.is_active),
        notes=it.notes,
        created_at=it.created_at.strftime("%b %d, %Y") if it.created_at else "",
    )


@router.get("", response_model=List[RecurringOut])
def get_recurring_expenses(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    gids_member = _active_group_ids(db, current_user.id)
    if current_user.is_guest:
        if not gids_member:
            return []
        items = (
            db.query(RecurringExpense)
            .filter(
                RecurringExpense.scope == "group",
                RecurringExpense.group_id.in_(gids_member),
            )
            .order_by(RecurringExpense.next_due_date.asc(), RecurringExpense.id.desc())
            .all()
        )
    else:
        cond = RecurringExpense.user_id == current_user.id
        if gids_member:
            cond = or_(
                RecurringExpense.user_id == current_user.id,
                (RecurringExpense.scope == "group") & (RecurringExpense.group_id.in_(gids_member)),
            )
        items = (
            db.query(RecurringExpense)
            .filter(cond)
            .order_by(RecurringExpense.next_due_date.asc(), RecurringExpense.id.desc())
            .all()
        )

    gids = list({i.group_id for i in items if i.group_id})
    group_map = {g.id: g for g in db.query(Group).filter(Group.id.in_(gids)).all()} if gids else {}
    return [_to_recurring_out(it, group_map) for it in items]


@router.get("/executions", response_model=List[RecurringHistoryOut])
def get_all_recurring_executions(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    gids_member = _active_group_ids(db, current_user.id)
    if current_user.is_guest:
        if not gids_member:
            return []
        schedules = (
            db.query(RecurringExpense)
            .filter(RecurringExpense.scope == "group", RecurringExpense.group_id.in_(gids_member))
            .all()
        )
    else:
        cond = RecurringExpense.user_id == current_user.id
        if gids_member:
            cond = or_(
                RecurringExpense.user_id == current_user.id,
                (RecurringExpense.scope == "group") & (RecurringExpense.group_id.in_(gids_member)),
            )
        schedules = db.query(RecurringExpense).filter(cond).all()

    if not schedules:
        return []

    sched_map = {s.id: s for s in schedules}
    gids = list({s.group_id for s in schedules if s.group_id})
    group_map = {g.id: g for g in db.query(Group).filter(Group.id.in_(gids)).all()} if gids else {}

    rows = (
        db.query(RecurringExpenseExecution)
        .filter(RecurringExpenseExecution.recurring_expense_id.in_(list(sched_map.keys())))
        .order_by(RecurringExpenseExecution.execution_date.desc(), RecurringExpenseExecution.id.desc())
        .limit(100)
        .all()
    )
    out = []
    for r in rows:
        sc = sched_map.get(r.recurring_expense_id)
        grp = group_map.get(sc.group_id) if sc and sc.group_id else None
        out.append(
            RecurringHistoryOut(
                id=r.id,
                recurring_expense_id=r.recurring_expense_id,
                recurring_title=sc.title if sc else None,
                scope=sc.scope if sc else None,
                group_name=grp.name if grp else None,
                amount=float(sc.amount) if sc else None,
                frequency=sc.frequency if sc else None,
                execution_date=r.execution_date.strftime("%b %d, %Y"),
                expense_id=r.expense_id,
                group_expense_id=r.group_expense_id,
                status=r.status,
                notes=r.notes,
                executed_at=r.executed_at.strftime("%b %d, %Y - %I:%M %p") if r.executed_at else "",
            )
        )
    return out


@router.post("", response_model=RecurringOut)
def create_recurring_expense(
    body: RecurringCreateIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    clean_title = (body.title or "").strip()
    if not clean_title:
        raise HTTPException(status_code=400, detail="Expense title is required.")
    if len(clean_title) > 150:
        raise HTTPException(status_code=400, detail="Title must be 150 characters or fewer.")

    clean_amt = _money_pos(body.amount)
    freq = (body.frequency or "monthly").lower().strip()
    if freq not in VALID_FREQUENCIES:
        raise HTTPException(status_code=400, detail="Frequency must be daily, weekly, monthly, or yearly.")

    scope = (body.scope or "personal").lower().strip()
    if scope not in VALID_SCOPES:
        raise HTTPException(status_code=400, detail="Scope must be 'personal' or 'group'")

    if current_user.is_guest and scope != "group":
        raise HTTPException(status_code=403, detail="Guest accounts can only create recurring expenses inside their invited group.")

    grp = None
    if scope == "group":
        grp = _verify_group_access(db, body.group_id, current_user.id)

    today = get_configured_today()
    start_d = _parse_date(body.start_date, "start_date") if body.start_date else today
    next_d = _parse_date(body.next_due_date, "next_due_date") if body.next_due_date else start_d
    if next_d < start_d:
        raise HTTPException(status_code=400, detail="next_due_date cannot be before start_date")

    end_d = None
    if body.end_date:
        end_d = _parse_date(body.end_date, "end_date")
        if end_d < start_d:
            raise HTTPException(status_code=400, detail="end_date cannot be before start_date")

    try:
        item = RecurringExpense(
            user_id=current_user.id,
            title=clean_title,
            amount=clean_amt,
            category_name=(body.category_name or "Bills").strip() or "Bills",
            frequency=freq,
            scope=scope,
            group_id=grp.id if grp else None,
            payment_method=(body.payment_method or "UPI").strip() or "UPI",
            start_date=start_d,
            end_date=end_d,
            next_due_date=next_d,
            status="active",
            is_active=True,
            notes=body.notes.strip()[:255] if body.notes and body.notes.strip() else None,
        )
        db.add(item)
        db.flush()
        log_user_activity(
            db,
            current_user.id,
            "recurring_created",
            f"Created {item.frequency} recurring expense '{item.title}' (₹{float(item.amount):,.2f})",
            entity_type="recurring_expense",
            entity_id=item.id,
        )
        db.commit()
        db.refresh(item)
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise

    group_map = {grp.id: grp} if grp else {}
    return _to_recurring_out(item, group_map)


@router.put("/{recurring_id}", response_model=RecurringOut)
def update_recurring_expense(
    recurring_id: int,
    body: RecurringUpdateIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        item = _get_authorized_recurring(db, recurring_id, current_user, for_update=True)
        if item.status == "cancelled":
            raise HTTPException(status_code=400, detail="Cancelled recurring schedules cannot be edited.")

        if body.title is not None:
            clean_title = body.title.strip()
            if not clean_title:
                raise HTTPException(status_code=400, detail="Expense title cannot be empty.")
            if len(clean_title) > 150:
                raise HTTPException(status_code=400, detail="Title must be 150 characters or fewer.")
            item.title = clean_title
        if body.amount is not None:
            item.amount = _money_pos(body.amount)
        if body.category_name is not None:
            item.category_name = body.category_name.strip() or "Bills"
        if body.frequency is not None:
            freq = body.frequency.lower().strip()
            if freq not in VALID_FREQUENCIES:
                raise HTTPException(status_code=400, detail="Frequency must be daily, weekly, monthly, or yearly.")
            item.frequency = freq
        if body.scope is not None:
            sc = body.scope.lower().strip()
            if sc not in VALID_SCOPES:
                raise HTTPException(status_code=400, detail="Scope must be 'personal' or 'group'")
            if current_user.is_guest and sc != "group":
                raise HTTPException(status_code=403, detail="Guest accounts can only manage group recurring schedules.")
            item.scope = sc
            if sc == "personal":
                item.group_id = None
        if item.scope == "group":
            target_gid = body.group_id if body.group_id is not None else item.group_id
            _verify_group_access(db, target_gid, current_user.id)
            item.group_id = target_gid

        if body.payment_method is not None:
            item.payment_method = body.payment_method.strip() or "UPI"
        if body.start_date:
            item.start_date = _parse_date(body.start_date, "start_date")
        if body.next_due_date:
            item.next_due_date = _parse_date(body.next_due_date, "next_due_date")
        if body.end_date is not None:
            if body.end_date == "":
                item.end_date = None
            else:
                item.end_date = _parse_date(body.end_date, "end_date")

        if item.end_date and item.end_date < item.start_date:
            raise HTTPException(status_code=400, detail="end_date cannot be before start_date")
        if body.notes is not None:
            item.notes = body.notes.strip()[:255] or None

        log_user_activity(
            db,
            current_user.id,
            "recurring_updated",
            f"Updated recurring expense '{item.title}'",
            entity_type="recurring_expense",
            entity_id=item.id,
        )
        db.commit()
        db.refresh(item)
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise

    group_map = {item.group_id: db.query(Group).filter(Group.id == item.group_id).first()} if item.group_id else {}
    return _to_recurring_out(item, group_map)


@router.post("/{recurring_id}/pause", response_model=RecurringOut)
def pause_recurring(
    recurring_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = _get_authorized_recurring(db, recurring_id, current_user, for_update=True)
    if item.status in ("cancelled", "completed"):
        raise HTTPException(status_code=400, detail=f"{item.status.title()} schedules cannot be paused.")
    item.status = "paused"
    item.is_active = False
    db.commit()
    db.refresh(item)
    group_map = {item.group_id: db.query(Group).filter(Group.id == item.group_id).first()} if item.group_id else {}
    return _to_recurring_out(item, group_map)


@router.post("/{recurring_id}/resume", response_model=RecurringOut)
def resume_recurring(
    recurring_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = _get_authorized_recurring(db, recurring_id, current_user, for_update=True)
    if item.status in ("cancelled", "completed"):
        raise HTTPException(status_code=400, detail=f"{item.status.title()} recurring expenses cannot be resumed")
    item.status = "active"
    item.is_active = True
    db.commit()
    db.refresh(item)
    group_map = {item.group_id: db.query(Group).filter(Group.id == item.group_id).first()} if item.group_id else {}
    return _to_recurring_out(item, group_map)


@router.post("/{recurring_id}/cancel", response_model=RecurringOut)
def cancel_recurring(
    recurring_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = _get_authorized_recurring(db, recurring_id, current_user, for_update=True)
    item.status = "cancelled"
    item.is_active = False
    log_user_activity(
        db,
        current_user.id,
        "recurring_cancelled",
        f"Cancelled recurring expense '{item.title}'",
        entity_type="recurring_expense",
        entity_id=item.id,
    )
    db.commit()
    db.refresh(item)
    group_map = {item.group_id: db.query(Group).filter(Group.id == item.group_id).first()} if item.group_id else {}
    return _to_recurring_out(item, group_map)


@router.get("/{recurring_id}/history", response_model=List[RecurringHistoryOut])
def get_recurring_history(
    recurring_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = _get_authorized_recurring(db, recurring_id, current_user)
    grp = db.query(Group).filter(Group.id == item.group_id).first() if item.group_id else None

    rows = (
        db.query(RecurringExpenseExecution)
        .filter(RecurringExpenseExecution.recurring_expense_id == recurring_id)
        .order_by(RecurringExpenseExecution.execution_date.desc(), RecurringExpenseExecution.id.desc())
        .all()
    )
    return [
        RecurringHistoryOut(
            id=r.id,
            recurring_expense_id=r.recurring_expense_id,
            recurring_title=item.title,
            scope=item.scope,
            group_name=grp.name if grp else None,
            amount=float(item.amount),
            frequency=item.frequency,
            execution_date=r.execution_date.strftime("%b %d, %Y"),
            expense_id=r.expense_id,
            group_expense_id=r.group_expense_id,
            status=r.status,
            notes=r.notes,
            executed_at=r.executed_at.strftime("%b %d, %Y - %I:%M %p") if r.executed_at else "",
        )
        for r in rows
    ]


@router.delete("/{recurring_id}")
def delete_recurring_expense(
    recurring_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = _get_authorized_recurring(db, recurring_id, current_user, for_update=True)
    try:
        title = item.title
        db.delete(item)
        log_user_activity(
            db,
            current_user.id,
            "recurring_deleted",
            f"Deleted recurring expense '{title}'",
            entity_type="recurring_expense",
            entity_id=recurring_id,
        )
        db.commit()
    except Exception:
        db.rollback()
        raise
    return {"message": "Recurring expense deleted successfully"}


@router.post("/{recurring_id}/log-now")
def log_recurring_expense_now(
    recurring_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        item = _get_authorized_recurring(db, recurring_id, current_user, for_update=True)
        if item.status in ("cancelled", "paused", "completed") or not item.is_active:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot log a {item.status or 'inactive'} recurring expense",
            )

        today = get_configured_today()
        anchor_day = item.start_date.day if item.start_date else item.next_due_date.day
        occ_date = today if item.next_due_date > today else item.next_due_date

        if item.end_date and occ_date > item.end_date:
            raise HTTPException(status_code=400, detail="Schedule has already reached its end date")

        res = execute_single_recurring_occurrence(db, item, occ_date)
        if res is None:
            occ_date = advance_due_date(item.next_due_date, item.frequency, anchor_day=anchor_day)
            if item.end_date and occ_date > item.end_date:
                raise HTTPException(status_code=400, detail="Next occurrence exceeds the schedule end date")
            res = execute_single_recurring_occurrence(db, item, occ_date)

        if res is None:
            raise HTTPException(status_code=400, detail="Could not record recurring expense occurrence")

        item.last_run_at = datetime.datetime.utcnow()
        item.next_due_date = advance_due_date(occ_date, item.frequency, anchor_day=anchor_day)
        if item.end_date and item.next_due_date > item.end_date:
            item.status = "completed"
            item.is_active = False
        db.commit()

        if (item.scope or "personal") == "personal":
            try:
                evaluate_budget_alerts(db, item.user_id, occ_date.month, occ_date.year)
            except Exception:
                pass
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise

    return {
        "message": f"Successfully recorded '{item.title}' (₹{float(item.amount):,.2f})! Next due: {item.next_due_date.strftime('%b %d, %Y')}",
        "next_due_date": item.next_due_date.strftime("%Y-%m-%d"),
    }
