import datetime
from decimal import Decimal
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.database import get_db
from app.models.models import SavingsGoal, SavingsGoalTransaction, User
from app.dependencies.auth import get_current_user
from app.services.activity_service import create_notification_if_enabled, log_user_activity

router = APIRouter(prefix="/api/savings", tags=["Savings Goals"])


class SavingsGoalCreate(BaseModel):
    name: str
    target_amount: Decimal
    saved_amount: Optional[Decimal] = Decimal("0.00")
    target_date: Optional[str] = None
    description: Optional[str] = None


class SavingsGoalUpdate(BaseModel):
    name: Optional[str] = None
    target_amount: Optional[Decimal] = None
    saved_amount: Optional[Decimal] = None
    target_date: Optional[str] = None
    description: Optional[str] = None


class GoalAmountAction(BaseModel):
    amount: Decimal
    note: Optional[str] = None


class SavingsGoalOut(BaseModel):
    id: int
    name: str
    target_amount: float
    saved_amount: float
    remaining_amount: float
    progress_percentage: float
    target_date: Optional[str] = None
    description: Optional[str] = None
    status: str
    created_at: str


class SavingsSummaryOut(BaseModel):
    total_goals: int
    active_goals: int
    completed_goals: int
    total_target: float
    total_saved: float
    overall_progress: float
    goals: List[SavingsGoalOut]


class SavingsTxOut(BaseModel):
    id: int
    goal_id: int
    tx_type: str
    amount: float
    note: Optional[str] = None
    created_at: str


def _to_goal_out(g: SavingsGoal) -> SavingsGoalOut:
    tgt = Decimal(str(g.target_amount or 0))
    svd = Decimal(str(g.saved_amount or 0))
    rem = max(Decimal("0.00"), tgt - svd)
    pct = float((svd / tgt) * Decimal("100")) if tgt > 0 else 0.0
    return SavingsGoalOut(
        id=g.id,
        name=g.name,
        target_amount=round(float(tgt), 2),
        saved_amount=round(float(svd), 2),
        remaining_amount=round(float(rem), 2),
        progress_percentage=round(min(pct, 999.9), 1),
        target_date=g.target_date.strftime("%Y-%m-%d") if g.target_date else None,
        description=g.description,
        status=g.status or ("completed" if tgt > 0 and svd >= tgt else "active"),
        created_at=g.created_at.strftime("%b %d, %Y") if g.created_at else "",
    )


@router.get("", response_model=SavingsSummaryOut)
def get_savings_goals(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.is_guest:
        raise HTTPException(status_code=403, detail="Savings goals are available for registered accounts.")

    goals = (
        db.query(SavingsGoal)
        .filter(SavingsGoal.user_id == current_user.id)
        .order_by(SavingsGoal.created_at.desc(), SavingsGoal.id.desc())
        .all()
    )

    out_goals = [_to_goal_out(g) for g in goals]
    total_target = sum((Decimal(str(g.target_amount or 0)) for g in goals), Decimal("0.00"))
    total_saved = sum((Decimal(str(g.saved_amount or 0)) for g in goals), Decimal("0.00"))
    overall_pct = float((total_saved / total_target) * Decimal("100")) if total_target > 0 else 0.0
    completed = sum(1 for g in out_goals if g.status == "completed")

    return SavingsSummaryOut(
        total_goals=len(out_goals),
        active_goals=len(out_goals) - completed,
        completed_goals=completed,
        total_target=round(float(total_target), 2),
        total_saved=round(float(total_saved), 2),
        overall_progress=round(min(overall_pct, 100.0), 1),
        goals=out_goals,
    )


@router.post("", response_model=SavingsGoalOut)
def create_savings_goal(
    body: SavingsGoalCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.is_guest:
        raise HTTPException(status_code=403, detail="Guest accounts cannot create savings goals.")
    if not body.name.strip():
        raise HTTPException(status_code=400, detail="Goal name is required.")
    if body.target_amount <= 0:
        raise HTTPException(status_code=400, detail="Target amount must be greater than 0.")
    initial_saved = Decimal(str(body.saved_amount or 0))
    if initial_saved < 0:
        raise HTTPException(status_code=400, detail="Saved amount cannot be negative.")

    t_date = None
    if body.target_date:
        try:
            t_date = datetime.datetime.strptime(body.target_date, "%Y-%m-%d").date()
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid target_date format (expected YYYY-MM-DD)")

    status_val = "completed" if initial_saved >= Decimal(str(body.target_amount)) else "active"
    goal = SavingsGoal(
        user_id=current_user.id,
        name=body.name.strip(),
        target_amount=body.target_amount,
        saved_amount=initial_saved,
        target_date=t_date,
        description=body.description.strip() if body.description else None,
        status=status_val,
    )
    db.add(goal)
    db.flush()

    if initial_saved > 0:
        db.add(SavingsGoalTransaction(
            goal_id=goal.id,
            user_id=current_user.id,
            tx_type="deposit",
            amount=initial_saved,
            note="Initial savings balance",
        ))

    log_user_activity(
        db,
        current_user.id,
        "savings_goal_created",
        f"Created savings goal '{goal.name}' (Target: ₹{float(goal.target_amount):,.2f})",
        entity_type="savings_goal",
        entity_id=goal.id,
    )
    db.commit()
    db.refresh(goal)
    return _to_goal_out(goal)


@router.put("/{goal_id}", response_model=SavingsGoalOut)
def update_savings_goal(
    goal_id: int,
    body: SavingsGoalUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    goal = db.query(SavingsGoal).filter(
        SavingsGoal.id == goal_id,
        SavingsGoal.user_id == current_user.id,
    ).first()
    if not goal:
        raise HTTPException(status_code=404, detail="Savings goal not found")

    if body.name is not None and body.name.strip():
        goal.name = body.name.strip()
    if body.target_amount is not None:
        if body.target_amount <= 0:
            raise HTTPException(status_code=400, detail="Target amount must be greater than 0.")
        goal.target_amount = body.target_amount
    if body.saved_amount is not None:
        if body.saved_amount < 0:
            raise HTTPException(status_code=400, detail="Saved amount cannot be negative.")
        goal.saved_amount = body.saved_amount
    if body.target_date is not None:
        if body.target_date == "":
            goal.target_date = None
        else:
            try:
                goal.target_date = datetime.datetime.strptime(body.target_date, "%Y-%m-%d").date()
            except ValueError:
                raise HTTPException(status_code=400, detail="Invalid target_date format")
    if body.description is not None:
        goal.description = body.description.strip() or None

    goal.status = "completed" if Decimal(str(goal.saved_amount)) >= Decimal(str(goal.target_amount)) else "active"
    log_user_activity(
        db,
        current_user.id,
        "savings_goal_updated",
        f"Updated savings goal '{goal.name}'",
        entity_type="savings_goal",
        entity_id=goal.id,
    )
    db.commit()
    db.refresh(goal)
    return _to_goal_out(goal)


@router.delete("/{goal_id}")
def delete_savings_goal(
    goal_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    goal = db.query(SavingsGoal).filter(
        SavingsGoal.id == goal_id,
        SavingsGoal.user_id == current_user.id,
    ).first()
    if not goal:
        raise HTTPException(status_code=404, detail="Savings goal not found")

    name = goal.name
    db.delete(goal)
    log_user_activity(
        db,
        current_user.id,
        "savings_goal_deleted",
        f"Deleted savings goal '{name}'",
        entity_type="savings_goal",
        entity_id=goal_id,
    )
    db.commit()
    return {"message": f"Savings goal '{name}' deleted"}


@router.post("/{goal_id}/deposit", response_model=SavingsGoalOut)
def deposit_to_goal(
    goal_id: int,
    body: GoalAmountAction,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if body.amount <= 0:
        raise HTTPException(status_code=400, detail="Deposit amount must be greater than 0.")

    goal = db.query(SavingsGoal).filter(
        SavingsGoal.id == goal_id,
        SavingsGoal.user_id == current_user.id,
    ).first()
    if not goal:
        raise HTTPException(status_code=404, detail="Savings goal not found")

    prev_saved = Decimal(str(goal.saved_amount or 0))
    new_saved = prev_saved + Decimal(str(body.amount))
    goal.saved_amount = new_saved
    was_completed = goal.status == "completed"
    is_now_completed = new_saved >= Decimal(str(goal.target_amount))
    goal.status = "completed" if is_now_completed else "active"

    db.add(SavingsGoalTransaction(
        goal_id=goal.id,
        user_id=current_user.id,
        tx_type="deposit",
        amount=body.amount,
        note=body.note.strip() if body.note else "Added savings contribution",
    ))

    if is_now_completed and not was_completed:
        create_notification_if_enabled(
            db,
            current_user.id,
            f"Savings Goal Reached: {goal.name}",
            f"Congratulations! You reached your ₹{float(goal.target_amount):,.2f} target for '{goal.name}'.",
            notif_type="savings_goal",
            action_url="/savings",
            pref_field="savings_alerts",
        )

    log_user_activity(
        db,
        current_user.id,
        "savings_deposit",
        f"Added ₹{float(body.amount):,.2f} to savings goal '{goal.name}'",
        entity_type="savings_goal",
        entity_id=goal.id,
    )
    db.commit()
    db.refresh(goal)
    return _to_goal_out(goal)


@router.post("/{goal_id}/withdraw", response_model=SavingsGoalOut)
def withdraw_from_goal(
    goal_id: int,
    body: GoalAmountAction,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if body.amount <= 0:
        raise HTTPException(status_code=400, detail="Withdrawal amount must be greater than 0.")

    goal = db.query(SavingsGoal).filter(
        SavingsGoal.id == goal_id,
        SavingsGoal.user_id == current_user.id,
    ).first()
    if not goal:
        raise HTTPException(status_code=404, detail="Savings goal not found")

    prev_saved = Decimal(str(goal.saved_amount or 0))
    wd = Decimal(str(body.amount))
    if wd > prev_saved:
        raise HTTPException(status_code=400, detail=f"Cannot withdraw ₹{float(wd):,.2f}; current saved balance is ₹{float(prev_saved):,.2f}.")

    goal.saved_amount = prev_saved - wd
    goal.status = "completed" if goal.saved_amount >= Decimal(str(goal.target_amount)) else "active"

    db.add(SavingsGoalTransaction(
        goal_id=goal.id,
        user_id=current_user.id,
        tx_type="withdraw",
        amount=body.amount,
        note=body.note.strip() if body.note else "Withdrew from savings goal",
    ))
    log_user_activity(
        db,
        current_user.id,
        "savings_withdraw",
        f"Withdrew ₹{float(wd):,.2f} from savings goal '{goal.name}'",
        entity_type="savings_goal",
        entity_id=goal.id,
    )
    db.commit()
    db.refresh(goal)
    return _to_goal_out(goal)


@router.get("/{goal_id}/history", response_model=List[SavingsTxOut])
def get_goal_history(
    goal_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    goal = db.query(SavingsGoal).filter(
        SavingsGoal.id == goal_id,
        SavingsGoal.user_id == current_user.id,
    ).first()
    if not goal:
        raise HTTPException(status_code=404, detail="Savings goal not found")

    rows = (
        db.query(SavingsGoalTransaction)
        .filter(SavingsGoalTransaction.goal_id == goal_id)
        .order_by(SavingsGoalTransaction.created_at.desc(), SavingsGoalTransaction.id.desc())
        .all()
    )
    return [
        SavingsTxOut(
            id=r.id,
            goal_id=r.goal_id,
            tx_type=r.tx_type,
            amount=float(r.amount),
            note=r.note,
            created_at=r.created_at.strftime("%b %d, %Y - %I:%M %p") if r.created_at else "",
        )
        for r in rows
    ]
