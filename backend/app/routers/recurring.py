import datetime
from typing import List, Optional
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException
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
from app.services.activity_service import log_user_activity

router = APIRouter(prefix="/api/recurring", tags=["Recurring Expenses"])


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
    execution_date: str
    expense_id: Optional[int] = None
    group_expense_id: Optional[int] = None
    status: str
    notes: Optional[str] = None
    executed_at: str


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
    items = (
        db.query(RecurringExpense)
        .filter(RecurringExpense.user_id == current_user.id)
        .order_by(RecurringExpense.next_due_date.asc(), RecurringExpense.id.desc())
        .all()
    )
    gids = list({i.group_id for i in items if i.group_id})
    group_map = {g.id: g for g in db.query(Group).filter(Group.id.in_(gids)).all()} if gids else {}
    return [_to_recurring_out(it, group_map) for it in items]


@router.post("", response_model=RecurringOut)
def create_recurring_expense(
    body: RecurringCreateIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if body.amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than 0")

    scope = (body.scope or "personal").lower().strip()
    if scope not in ("personal", "group"):
        raise HTTPException(status_code=400, detail="Scope must be 'personal' or 'group'")

    if scope == "group":
        if not body.group_id:
            raise HTTPException(status_code=400, detail="group_id is required for group recurring expenses")
        mem = db.query(GroupMember).filter(
            GroupMember.group_id == body.group_id,
            GroupMember.user_id == current_user.id,
            GroupMember.status == "active",
        ).first()
        if not mem:
            raise HTTPException(status_code=403, detail="You are not an active member of this group")

    today = get_configured_today()
    start_d = today
    if body.start_date:
        try:
            start_d = datetime.datetime.strptime(body.start_date, "%Y-%m-%d").date()
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid start_date format")

    next_d = start_d
    if body.next_due_date:
        try:
            next_d = datetime.datetime.strptime(body.next_due_date, "%Y-%m-%d").date()
        except ValueError:
            next_d = start_d

    end_d = None
    if body.end_date:
        try:
            end_d = datetime.datetime.strptime(body.end_date, "%Y-%m-%d").date()
            if end_d < start_d:
                raise HTTPException(status_code=400, detail="end_date cannot be before start_date")
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid end_date format")

    item = RecurringExpense(
        user_id=current_user.id,
        title=body.title.strip(),
        amount=body.amount,
        category_name=body.category_name or "Bills",
        frequency=(body.frequency or "monthly").lower(),
        scope=scope,
        group_id=body.group_id if scope == "group" else None,
        payment_method=body.payment_method or "UPI",
        start_date=start_d,
        end_date=end_d,
        next_due_date=next_d,
        status="active",
        is_active=True,
        notes=body.notes.strip() if body.notes else None,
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
    group_map = {item.group_id: db.query(Group).filter(Group.id == item.group_id).first()} if item.group_id else {}
    return _to_recurring_out(item, group_map)


@router.put("/{recurring_id}", response_model=RecurringOut)
def update_recurring_expense(
    recurring_id: int,
    body: RecurringUpdateIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.query(RecurringExpense).filter(
        RecurringExpense.id == recurring_id,
        RecurringExpense.user_id == current_user.id,
    ).first()
    if not item:
        raise HTTPException(status_code=404, detail="Recurring expense not found")

    if body.title is not None and body.title.strip():
        item.title = body.title.strip()
    if body.amount is not None:
        if body.amount <= 0:
            raise HTTPException(status_code=400, detail="Amount must be greater than 0")
        item.amount = body.amount
    if body.category_name is not None:
        item.category_name = body.category_name
    if body.frequency is not None:
        item.frequency = body.frequency.lower()
    if body.payment_method is not None:
        item.payment_method = body.payment_method
    if body.next_due_date:
        try:
            item.next_due_date = datetime.datetime.strptime(body.next_due_date, "%Y-%m-%d").date()
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid next_due_date")
    if body.end_date is not None:
        if body.end_date == "":
            item.end_date = None
        else:
            try:
                item.end_date = datetime.datetime.strptime(body.end_date, "%Y-%m-%d").date()
            except ValueError:
                raise HTTPException(status_code=400, detail="Invalid end_date")
    if body.notes is not None:
        item.notes = body.notes.strip() or None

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
    group_map = {item.group_id: db.query(Group).filter(Group.id == item.group_id).first()} if item.group_id else {}
    return _to_recurring_out(item, group_map)


@router.post("/{recurring_id}/pause", response_model=RecurringOut)
def pause_recurring(
    recurring_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.query(RecurringExpense).filter(
        RecurringExpense.id == recurring_id,
        RecurringExpense.user_id == current_user.id,
    ).first()
    if not item:
        raise HTTPException(status_code=404, detail="Recurring expense not found")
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
    item = db.query(RecurringExpense).filter(
        RecurringExpense.id == recurring_id,
        RecurringExpense.user_id == current_user.id,
    ).first()
    if not item:
        raise HTTPException(status_code=404, detail="Recurring expense not found")
    if item.status == "cancelled":
        raise HTTPException(status_code=400, detail="Cancelled recurring expenses cannot be resumed")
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
    item = db.query(RecurringExpense).filter(
        RecurringExpense.id == recurring_id,
        RecurringExpense.user_id == current_user.id,
    ).first()
    if not item:
        raise HTTPException(status_code=404, detail="Recurring expense not found")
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
    item = db.query(RecurringExpense).filter(
        RecurringExpense.id == recurring_id,
        RecurringExpense.user_id == current_user.id,
    ).first()
    if not item:
        raise HTTPException(status_code=404, detail="Recurring expense not found")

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
    item = db.query(RecurringExpense).filter(
        RecurringExpense.id == recurring_id,
        RecurringExpense.user_id == current_user.id,
    ).first()
    if not item:
        raise HTTPException(status_code=404, detail="Recurring expense not found")

    db.delete(item)
    db.commit()
    return {"message": "Recurring expense deleted successfully"}


@router.post("/{recurring_id}/log-now")
def log_recurring_expense_now(
    recurring_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.query(RecurringExpense).filter(
        RecurringExpense.id == recurring_id,
        RecurringExpense.user_id == current_user.id,
    ).first()
    if not item:
        raise HTTPException(status_code=404, detail="Recurring expense not found")
    if item.status == "cancelled":
        raise HTTPException(status_code=400, detail="Cannot log a cancelled recurring expense")

    today = get_configured_today()
    occ_date = today if item.next_due_date > today else item.next_due_date
    res = execute_single_recurring_occurrence(db, item, occ_date)
    if res is None:
        # Advance date cleanly if same date already logged
        occ_date = advance_due_date(item.next_due_date, item.frequency)
        res = execute_single_recurring_occurrence(db, item, occ_date)

    item.last_run_at = datetime.datetime.utcnow()
    item.next_due_date = advance_due_date(occ_date, item.frequency)
    if item.end_date and item.next_due_date > item.end_date:
        item.status = "completed"
        item.is_active = False
    db.commit()

    return {
        "message": f"Successfully recorded '{item.title}' (₹{float(item.amount):,.2f})! Next due: {item.next_due_date.strftime('%b %d, %Y')}",
        "next_due_date": item.next_due_date.strftime("%Y-%m-%d"),
    }
