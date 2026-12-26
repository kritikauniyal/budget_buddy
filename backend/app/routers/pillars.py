import datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies.auth import get_current_user, require_registered_user
from app.models.models import (
    Expense,
    Group,
    GroupExpense,
    GroupExpenseValidation,
    GroupMember,
    GroupRentContribution,
    GroupRentPool,
    MonthlyBudget,
    SavingsGoal,
    SupportTicket,
    User,
)
from app.services.activity_service import create_notification_if_enabled, log_user_activity
from app.services.recurring_scheduler import get_configured_today

router = APIRouter(prefix="/api/pillars", tags=["Peer Validation, Rent Pool & Welfare Pillars"])


def _pos_amount(raw) -> Decimal:
    try:
        dec = Decimal(str(raw))
    except (InvalidOperation, ValueError, TypeError):
        raise HTTPException(status_code=400, detail="Enter a valid positive amount.")
    if not dec.is_finite() or dec <= Decimal("0.00"):
        raise HTTPException(status_code=400, detail="Amount must be greater than zero.")
    return dec.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _nonneg_amount(raw) -> Decimal:
    try:
        dec = Decimal(str(raw))
    except (InvalidOperation, ValueError, TypeError):
        raise HTTPException(status_code=400, detail="Enter a valid non-negative amount.")
    if not dec.is_finite() or dec < Decimal("0.00"):
        raise HTTPException(status_code=400, detail="Reserve amount cannot be negative.")
    return dec.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _require_group_member(db: Session, group_id: int, user_id: int) -> Group:
    grp = db.query(Group).filter(Group.id == group_id).first()
    if not grp:
        raise HTTPException(status_code=404, detail="Group not found.")
    member = (
        db.query(GroupMember)
        .filter(GroupMember.group_id == group_id, GroupMember.user_id == user_id, GroupMember.status == "active")
        .first()
    )
    if not member:
        raise HTTPException(status_code=403, detail="You are not an active member of this group.")
    return grp


# =====================================================================
# 1. PEER VALIDATION & REACTIONS ON SHARED BILLS
# =====================================================================

class ValidateBillRequest(BaseModel):
    status: str = "validated"  # validated | flagged
    reaction: Optional[str] = "👍"
    note: Optional[str] = None


@router.get("/groups/{group_id}/validations")
def get_group_validations(
    group_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_group_member(db, group_id, current_user.id)
    rows = db.query(GroupExpenseValidation).filter(GroupExpenseValidation.group_id == group_id).all()
    user_ids = {r.user_id for r in rows}
    users = {u.id: u.full_name for u in db.query(User).filter(User.id.in_(user_ids)).all()} if user_ids else {}

    by_exp: dict[int, dict] = {}
    for r in rows:
        bucket = by_exp.setdefault(
            r.group_expense_id,
            {"group_expense_id": r.group_expense_id, "validated_count": 0, "flagged_count": 0, "my_validation": None, "items": []},
        )
        if r.status == "flagged":
            bucket["flagged_count"] += 1
        else:
            bucket["validated_count"] += 1
        entry = {
            "user_id": r.user_id,
            "user_name": "You" if r.user_id == current_user.id else users.get(r.user_id, "Member"),
            "status": r.status,
            "reaction": r.reaction or "",
            "note": r.note or "",
        }
        bucket["items"].append(entry)
        if r.user_id == current_user.id:
            bucket["my_validation"] = entry

    return {"group_id": group_id, "validations": list(by_exp.values())}


@router.post("/groups/{group_id}/expenses/{expense_id}/validate")
def validate_group_expense(
    group_id: int,
    expense_id: int,
    payload: ValidateBillRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    grp = _require_group_member(db, group_id, current_user.id)
    exp = db.query(GroupExpense).filter(GroupExpense.id == expense_id, GroupExpense.group_id == group_id).first()
    if not exp or exp.status == "cancelled":
        raise HTTPException(status_code=404, detail="Group expense not found.")

    clean_status = (payload.status or "validated").strip().lower()
    if clean_status not in ("validated", "flagged"):
        raise HTTPException(status_code=400, detail="Status must be 'validated' or 'flagged'.")

    existing = (
        db.query(GroupExpenseValidation)
        .filter(GroupExpenseValidation.group_expense_id == expense_id, GroupExpenseValidation.user_id == current_user.id)
        .first()
    )
    if existing:
        existing.status = clean_status
        existing.reaction = (payload.reaction or "")[:16] or None
        existing.note = (payload.note or "").strip()[:255] or None
    else:
        existing = GroupExpenseValidation(
            group_id=group_id,
            group_expense_id=expense_id,
            user_id=current_user.id,
            status=clean_status,
            reaction=(payload.reaction or "")[:16] or None,
            note=(payload.note or "").strip()[:255] or None,
        )
        db.add(existing)

    if clean_status == "flagged" and exp.paid_by and exp.paid_by != current_user.id:
        create_notification_if_enabled(
            db=db,
            user_id=exp.paid_by,
            title=f"Check requested on {exp.title}",
            message=f"{current_user.full_name} asked to review '{exp.title}' in {grp.name}.",
            notif_type="group_expense",
            action_url=f"/groups/{group_id}",
            pref_field="group_updates",
            dedupe_key=f"peer_flag:{expense_id}:{current_user.id}",
        )

    db.commit()
    return {
        "group_expense_id": expense_id,
        "status": existing.status,
        "reaction": existing.reaction,
        "note": existing.note,
    }


# =====================================================================
# 2. SHARED RENT POOL & COUNTDOWN
# =====================================================================

class RentPoolUpsert(BaseModel):
    title: str = "Monthly Rent Pool"
    target_amount: Decimal
    due_day: int = 5
    month: Optional[int] = None
    year: Optional[int] = None


class RentContributionCreate(BaseModel):
    amount: Decimal
    payment_method: str = "UPI"
    note: Optional[str] = None


def _serialize_pool(db: Session, pool: GroupRentPool, current_user_id: int) -> dict:
    today = get_configured_today()
    last_dom = (datetime.date(pool.year + (1 if pool.month == 12 else 0), 1 if pool.month == 12 else pool.month + 1, 1) - datetime.timedelta(days=1)).day
    due_date = datetime.date(pool.year, pool.month, min(max(1, pool.due_day), last_dom))
    if due_date < today and today.month == pool.month and today.year == pool.year:
        next_m = 1 if pool.month == 12 else pool.month + 1
        next_y = pool.year + (1 if pool.month == 12 else 0)
        next_last = (datetime.date(next_y + (1 if next_m == 12 else 0), 1 if next_m == 12 else next_m + 1, 1) - datetime.timedelta(days=1)).day
        due_date = datetime.date(next_y, next_m, min(max(1, pool.due_day), next_last))
    days_left = (due_date - today).days

    contribs = db.query(GroupRentContribution).filter(GroupRentContribution.pool_id == pool.id).order_by(GroupRentContribution.paid_at.desc()).all()
    uids = {c.user_id for c in contribs}
    users = {u.id: u.full_name for u in db.query(User).filter(User.id.in_(uids)).all()} if uids else {}

    total_collected = sum((Decimal(str(c.amount)) for c in contribs), Decimal("0.00"))
    target = Decimal(str(pool.target_amount))
    pct = float(min(Decimal("100.00"), (total_collected / target) * Decimal("100.00"))) if target > 0 else 0.0

    return {
        "id": pool.id,
        "group_id": pool.group_id,
        "title": pool.title,
        "target_amount": float(target),
        "total_collected": float(total_collected),
        "remaining_amount": float(max(Decimal("0.00"), target - total_collected)),
        "progress_percent": round(pct, 1),
        "due_day": pool.due_day,
        "due_date": due_date.isoformat(),
        "days_until_due": days_left,
        "month": pool.month,
        "year": pool.year,
        "contributions": [
            {
                "id": c.id,
                "user_id": c.user_id,
                "user_name": "You" if c.user_id == current_user_id else users.get(c.user_id, "Member"),
                "amount": float(c.amount),
                "payment_method": c.payment_method,
                "note": c.note or "",
                "paid_at": c.paid_at.isoformat() if c.paid_at else "",
            }
            for c in contribs
        ],
    }


@router.get("/groups/{group_id}/rent-pool")
def get_rent_pool(
    group_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_group_member(db, group_id, current_user.id)
    pool = (
        db.query(GroupRentPool)
        .filter(GroupRentPool.group_id == group_id)
        .order_by(GroupRentPool.year.desc(), GroupRentPool.month.desc(), GroupRentPool.id.desc())
        .first()
    )
    if not pool:
        return {"pool": None}
    return {"pool": _serialize_pool(db, pool, current_user.id)}


@router.post("/groups/{group_id}/rent-pool")
def upsert_rent_pool(
    group_id: int,
    payload: RentPoolUpsert,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_group_member(db, group_id, current_user.id)
    target = _pos_amount(payload.target_amount)
    if not (1 <= int(payload.due_day) <= 28):
        raise HTTPException(status_code=400, detail="Due day must be between 1 and 28.")
    today = get_configured_today()
    m = payload.month or today.month
    y = payload.year or today.year

    pool = (
        db.query(GroupRentPool)
        .filter(GroupRentPool.group_id == group_id, GroupRentPool.month == m, GroupRentPool.year == y)
        .first()
    )
    if pool:
        pool.title = (payload.title or "Monthly Rent Pool").strip()[:150]
        pool.target_amount = target
        pool.due_day = int(payload.due_day)
    else:
        pool = GroupRentPool(
            group_id=group_id,
            title=(payload.title or "Monthly Rent Pool").strip()[:150],
            target_amount=target,
            due_day=int(payload.due_day),
            month=m,
            year=y,
            created_by=current_user.id,
        )
        db.add(pool)
    db.commit()
    db.refresh(pool)
    return {"pool": _serialize_pool(db, pool, current_user.id)}


@router.post("/groups/{group_id}/rent-pool/{pool_id}/contribute")
def contribute_rent_pool(
    group_id: int,
    pool_id: int,
    payload: RentContributionCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_group_member(db, group_id, current_user.id)
    pool = db.query(GroupRentPool).filter(GroupRentPool.id == pool_id, GroupRentPool.group_id == group_id).first()
    if not pool:
        raise HTTPException(status_code=404, detail="Rent pool not found.")
    amt = _pos_amount(payload.amount)
    db.add(
        GroupRentContribution(
            pool_id=pool.id,
            group_id=group_id,
            user_id=current_user.id,
            amount=amt,
            payment_method=(payload.payment_method or "UPI")[:50],
            note=(payload.note or "").strip()[:255] or None,
        )
    )
    db.commit()
    return {"pool": _serialize_pool(db, pool, current_user.id)}


# =====================================================================
# 3. FINANCIAL WELFARE GUARDRAIL (ESSENTIALS / EMERGENCY BUFFER)
# =====================================================================

class WelfareUpdate(BaseModel):
    enabled: bool
    reserve_amount: Decimal = Decimal("0.00")


@router.get("/welfare")
def get_welfare_guardrail(current_user: User = Depends(require_registered_user), db: Session = Depends(get_db)):
    today = get_configured_today()
    budget = (
        db.query(MonthlyBudget)
        .filter(MonthlyBudget.user_id == current_user.id, MonthlyBudget.month == today.month, MonthlyBudget.year == today.year)
        .first()
    )
    total_budget = Decimal(str(budget.total_budget)) if budget else Decimal("0.00")
    start = datetime.date(today.year, today.month, 1)
    spent_rows = (
        db.query(Expense)
        .filter(Expense.user_id == current_user.id, Expense.transaction_date >= start, Expense.transaction_date <= today)
        .all()
    )
    spent = sum((Decimal(str(e.amount)) for e in spent_rows), Decimal("0.00"))
    reserve = Decimal(str(current_user.welfare_reserve_amount or 0))
    enabled = bool(current_user.welfare_reserve_enabled)
    active_reserve = reserve if enabled else Decimal("0.00")
    safe_remaining = max(Decimal("0.00"), total_budget - spent - active_reserve)
    status_label = "healthy"
    if enabled and total_budget > 0 and (total_budget - spent) <= reserve:
        status_label = "protected"
    elif enabled and total_budget > 0 and safe_remaining <= (total_budget * Decimal("0.15")):
        status_label = "watch"

    return {
        "enabled": enabled,
        "reserve_amount": float(reserve),
        "monthly_budget": float(total_budget),
        "spent_this_month": float(spent),
        "safe_remaining": float(safe_remaining),
        "status": status_label,
    }


@router.put("/welfare")
def update_welfare_guardrail(
    payload: WelfareUpdate,
    current_user: User = Depends(require_registered_user),
    db: Session = Depends(get_db),
):
    reserve = _nonneg_amount(payload.reserve_amount)
    user = db.query(User).filter(User.id == current_user.id).first()
    user.welfare_reserve_enabled = bool(payload.enabled)
    user.welfare_reserve_amount = reserve
    db.commit()
    db.refresh(user)
    return get_welfare_guardrail(user, db)


# =====================================================================
# 4. ACTIVATION MILESTONES & CONTEXTUAL SUPPORT / DPDP PRIVACY
# =====================================================================

@router.get("/activation")
def get_activation_milestones(current_user: User = Depends(require_registered_user), db: Session = Depends(get_db)):
    has_expense = db.query(Expense.id).filter(Expense.user_id == current_user.id).first() is not None
    has_group = db.query(GroupMember.id).filter(GroupMember.user_id == current_user.id, GroupMember.status == "active").first() is not None
    has_budget = db.query(MonthlyBudget.id).filter(MonthlyBudget.user_id == current_user.id).first() is not None
    has_goal = db.query(SavingsGoal.id).filter(SavingsGoal.user_id == current_user.id).first() is not None
    milestones = [
        {"id": "first_expense", "label": "Add your first expense", "done": has_expense},
        {"id": "first_group", "label": "Create or join a group", "done": has_group},
        {"id": "first_budget", "label": "Set a monthly budget", "done": has_budget},
        {"id": "first_goal", "label": "Start an emergency or savings goal", "done": has_goal},
    ]
    completed = sum(1 for m in milestones if m["done"])
    return {"completed": completed, "total": len(milestones), "milestones": milestones}


class SupportTicketCreate(BaseModel):
    category: str = "general"  # general | ledger_dispute | group_split | sync_issue | privacy_dsr
    subject: str
    message: str
    entity_type: Optional[str] = None
    entity_id: Optional[int] = None
    group_id: Optional[int] = None


@router.get("/support")
def list_my_support_tickets(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(SupportTicket)
        .filter(SupportTicket.user_id == current_user.id)
        .order_by(SupportTicket.created_at.desc())
        .limit(25)
        .all()
    )
    return {
        "tickets": [
            {
                "id": t.id,
                "category": t.category,
                "subject": t.subject,
                "message": t.message,
                "entity_type": t.entity_type,
                "entity_id": t.entity_id,
                "group_id": t.group_id,
                "status": t.status,
                "created_at": t.created_at.isoformat() if t.created_at else "",
            }
            for t in rows
        ]
    }


@router.post("/support", status_code=status.HTTP_201_CREATED)
def create_support_ticket(
    payload: SupportTicketCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    subj = (payload.subject or "").strip()
    msg = (payload.message or "").strip()
    if not subj or not msg:
        raise HTTPException(status_code=400, detail="Please describe the issue or request.")
    cat = (payload.category or "general").strip().lower()
    if cat not in ("general", "ledger_dispute", "group_split", "sync_issue", "privacy_dsr"):
        cat = "general"

    ticket = SupportTicket(
        user_id=current_user.id,
        category=cat,
        subject=subj[:180],
        message=msg[:2000],
        entity_type=(payload.entity_type or "")[:40] or None,
        entity_id=payload.entity_id,
        group_id=payload.group_id,
        status="open",
    )
    db.add(ticket)
    log_user_activity(
        db,
        current_user.id,
        "support_ticket",
        f"Submitted support request ({cat})",
        entity_type=ticket.entity_type or "support",
        entity_id=ticket.entity_id,
    )
    db.commit()
    db.refresh(ticket)
    return {
        "id": ticket.id,
        "category": ticket.category,
        "subject": ticket.subject,
        "status": ticket.status,
        "created_at": ticket.created_at.isoformat() if ticket.created_at else "",
    }
