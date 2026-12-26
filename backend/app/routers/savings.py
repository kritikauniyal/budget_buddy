import datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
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
    is_overdue: bool = False
    created_at: str


class SavingsSummaryOut(BaseModel):
    total_goals: int
    active_goals: int
    overdue_goals: int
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


def _money(val) -> Decimal:
    try:
        dec = Decimal(str(val))
    except (InvalidOperation, ValueError, TypeError):
        raise HTTPException(status_code=400, detail="Invalid monetary amount.")
    if not dec.is_finite():
        raise HTTPException(status_code=400, detail="Invalid monetary amount.")
    return dec.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _require_registered(current_user: User) -> None:
    if current_user.is_guest:
        raise HTTPException(
            status_code=403,
            detail="Savings goals are available for registered accounts.",
        )


def _compute_goal_status(
    target_amount: Decimal,
    saved_amount: Decimal,
    target_date: Optional[datetime.date],
) -> str:
    if target_amount > Decimal("0.00") and saved_amount >= target_amount:
        return "completed"
    if target_date is not None and target_date < datetime.date.today():
        return "overdue"
    return "active"


def _to_goal_out(g: SavingsGoal) -> SavingsGoalOut:
    tgt = _money(g.target_amount or 0)
    svd = _money(g.saved_amount or 0)
    rem = max(Decimal("0.00"), tgt - svd)
    pct = float((svd / tgt) * Decimal("100")) if tgt > 0 else 0.0
    status_val = _compute_goal_status(tgt, svd, g.target_date)
    return SavingsGoalOut(
        id=g.id,
        name=g.name,
        target_amount=round(float(tgt), 2),
        saved_amount=round(float(svd), 2),
        remaining_amount=round(float(rem), 2),
        progress_percentage=round(min(pct, 999.9), 1),
        target_date=g.target_date.strftime("%Y-%m-%d") if g.target_date else None,
        description=g.description,
        status=status_val,
        is_overdue=(status_val == "overdue"),
        created_at=g.created_at.strftime("%b %d, %Y") if g.created_at else "",
    )


@router.get("", response_model=SavingsSummaryOut)
def get_savings_goals(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_registered(current_user)

    goals = (
        db.query(SavingsGoal)
        .filter(SavingsGoal.user_id == current_user.id)
        .order_by(SavingsGoal.created_at.desc(), SavingsGoal.id.desc())
        .all()
    )

    out_goals = [_to_goal_out(g) for g in goals]
    total_target = sum((_money(g.target_amount or 0) for g in goals), Decimal("0.00"))
    total_saved = sum((_money(g.saved_amount or 0) for g in goals), Decimal("0.00"))
    overall_pct = float((total_saved / total_target) * Decimal("100")) if total_target > 0 else 0.0
    completed = sum(1 for g in out_goals if g.status == "completed")
    overdue = sum(1 for g in out_goals if g.status == "overdue")
    active = len(out_goals) - completed - overdue

    return SavingsSummaryOut(
        total_goals=len(out_goals),
        active_goals=active,
        overdue_goals=overdue,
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
    _require_registered(current_user)
    clean_name = (body.name or "").strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Goal name is required.")
    if len(clean_name) > 150:
        raise HTTPException(status_code=400, detail="Goal name must be 150 characters or fewer.")

    target_amt = _money(body.target_amount)
    if target_amt <= Decimal("0.00"):
        raise HTTPException(status_code=400, detail="Target amount must be greater than 0.")
    initial_saved = _money(body.saved_amount or 0)
    if initial_saved < Decimal("0.00"):
        raise HTTPException(status_code=400, detail="Saved amount cannot be negative.")

    t_date = None
    if body.target_date:
        try:
            t_date = datetime.datetime.strptime(body.target_date, "%Y-%m-%d").date()
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid target_date format (expected YYYY-MM-DD)")

    status_val = _compute_goal_status(target_amt, initial_saved, t_date)
    try:
        goal = SavingsGoal(
            user_id=current_user.id,
            name=clean_name,
            target_amount=target_amt,
            saved_amount=initial_saved,
            target_date=t_date,
            description=body.description.strip() if body.description and body.description.strip() else None,
            status=status_val,
        )
        db.add(goal)
        db.flush()

        if initial_saved > Decimal("0.00"):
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
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


@router.put("/{goal_id}", response_model=SavingsGoalOut)
def update_savings_goal(
    goal_id: int,
    body: SavingsGoalUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_registered(current_user)
    try:
        goal = (
            db.query(SavingsGoal)
            .filter(
                SavingsGoal.id == goal_id,
                SavingsGoal.user_id == current_user.id,
            )
            .with_for_update()
            .first()
        )
        if not goal:
            raise HTTPException(status_code=404, detail="Savings goal not found")

        was_completed = goal.status == "completed" or (
            _money(goal.target_amount) > 0 and _money(goal.saved_amount) >= _money(goal.target_amount)
        )
        old_saved = _money(goal.saved_amount or 0)

        if body.name is not None:
            clean_name = body.name.strip()
            if not clean_name:
                raise HTTPException(status_code=400, detail="Goal name cannot be empty.")
            if len(clean_name) > 150:
                raise HTTPException(status_code=400, detail="Goal name must be 150 characters or fewer.")
            goal.name = clean_name
        if body.target_amount is not None:
            target_amt = _money(body.target_amount)
            if target_amt <= Decimal("0.00"):
                raise HTTPException(status_code=400, detail="Target amount must be greater than 0.")
            goal.target_amount = target_amt
        if body.saved_amount is not None:
            new_saved = _money(body.saved_amount)
            if new_saved < Decimal("0.00"):
                raise HTTPException(status_code=400, detail="Saved amount cannot be negative.")
            goal.saved_amount = new_saved
            diff = new_saved - old_saved
            if diff != Decimal("0.00"):
                db.add(SavingsGoalTransaction(
                    goal_id=goal.id,
                    user_id=current_user.id,
                    tx_type="deposit" if diff > 0 else "withdraw",
                    amount=abs(diff),
                    note="Adjusted saved balance during goal edit",
                ))
        if body.target_date is not None:
            if body.target_date == "":
                goal.target_date = None
            else:
                try:
                    goal.target_date = datetime.datetime.strptime(body.target_date, "%Y-%m-%d").date()
                except ValueError:
                    raise HTTPException(status_code=400, detail="Invalid target_date format (expected YYYY-MM-DD)")
        if body.description is not None:
            goal.description = body.description.strip() or None

        cur_tgt = _money(goal.target_amount)
        cur_svd = _money(goal.saved_amount)
        goal.status = _compute_goal_status(cur_tgt, cur_svd, goal.target_date)

        if goal.status == "completed" and not was_completed:
            create_notification_if_enabled(
                db,
                current_user.id,
                f"Savings Goal Reached: {goal.name}",
                f"Congratulations! You reached your ₹{float(cur_tgt):,.2f} target for '{goal.name}'.",
                notif_type="savings_goal",
                action_url="/savings",
                pref_field="savings_alerts",
            )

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
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


@router.delete("/{goal_id}")
def delete_savings_goal(
    goal_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_registered(current_user)
    try:
        goal = (
            db.query(SavingsGoal)
            .filter(
                SavingsGoal.id == goal_id,
                SavingsGoal.user_id == current_user.id,
            )
            .with_for_update()
            .first()
        )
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
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


@router.post("/{goal_id}/deposit", response_model=SavingsGoalOut)
def deposit_to_goal(
    goal_id: int,
    body: GoalAmountAction,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_registered(current_user)
    dep = _money(body.amount)
    if dep <= Decimal("0.00"):
        raise HTTPException(status_code=400, detail="Deposit amount must be greater than 0.")

    try:
        goal = (
            db.query(SavingsGoal)
            .filter(
                SavingsGoal.id == goal_id,
                SavingsGoal.user_id == current_user.id,
            )
            .with_for_update()
            .first()
        )
        if not goal:
            raise HTTPException(status_code=404, detail="Savings goal not found")

        tgt = _money(goal.target_amount or 0)
        prev_saved = _money(goal.saved_amount or 0)
        new_saved = prev_saved + dep
        was_completed = goal.status == "completed" or (tgt > 0 and prev_saved >= tgt)
        goal.saved_amount = new_saved
        goal.status = _compute_goal_status(tgt, new_saved, goal.target_date)

        clean_note = body.note.strip() if body.note and body.note.strip() else "Added savings contribution"
        db.add(SavingsGoalTransaction(
            goal_id=goal.id,
            user_id=current_user.id,
            tx_type="deposit",
            amount=dep,
            note=clean_note[:255],
        ))

        if goal.status == "completed" and not was_completed:
            create_notification_if_enabled(
                db,
                current_user.id,
                f"Savings Goal Reached: {goal.name}",
                f"Congratulations! You reached your ₹{float(tgt):,.2f} target for '{goal.name}'.",
                notif_type="savings_goal",
                action_url="/savings",
                pref_field="savings_alerts",
            )

        log_user_activity(
            db,
            current_user.id,
            "savings_deposit",
            f"Added ₹{float(dep):,.2f} to savings goal '{goal.name}'",
            entity_type="savings_goal",
            entity_id=goal.id,
        )
        db.commit()
        db.refresh(goal)
        return _to_goal_out(goal)
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


@router.post("/{goal_id}/withdraw", response_model=SavingsGoalOut)
def withdraw_from_goal(
    goal_id: int,
    body: GoalAmountAction,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_registered(current_user)
    wd = _money(body.amount)
    if wd <= Decimal("0.00"):
        raise HTTPException(status_code=400, detail="Withdrawal amount must be greater than 0.")

    try:
        goal = (
            db.query(SavingsGoal)
            .filter(
                SavingsGoal.id == goal_id,
                SavingsGoal.user_id == current_user.id,
            )
            .with_for_update()
            .first()
        )
        if not goal:
            raise HTTPException(status_code=404, detail="Savings goal not found")

        tgt = _money(goal.target_amount or 0)
        prev_saved = _money(goal.saved_amount or 0)
        if wd > prev_saved:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot withdraw ₹{float(wd):,.2f}; current saved balance is ₹{float(prev_saved):,.2f}.",
            )

        new_saved = prev_saved - wd
        goal.saved_amount = new_saved
        goal.status = _compute_goal_status(tgt, new_saved, goal.target_date)

        clean_note = body.note.strip() if body.note and body.note.strip() else "Withdrew from savings goal"
        db.add(SavingsGoalTransaction(
            goal_id=goal.id,
            user_id=current_user.id,
            tx_type="withdraw",
            amount=wd,
            note=clean_note[:255],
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
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


@router.get("/{goal_id}/history", response_model=List[SavingsTxOut])
def get_goal_history(
    goal_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_registered(current_user)
    goal = db.query(SavingsGoal).filter(
        SavingsGoal.id == goal_id,
        SavingsGoal.user_id == current_user.id,
    ).first()
    if not goal:
        raise HTTPException(status_code=404, detail="Savings goal not found")

    rows = (
        db.query(SavingsGoalTransaction)
        .filter(
            SavingsGoalTransaction.goal_id == goal_id,
            SavingsGoalTransaction.user_id == current_user.id,
        )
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
