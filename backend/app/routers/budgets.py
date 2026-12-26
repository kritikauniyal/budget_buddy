import datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.database import get_db
from app.models.models import (
    MonthlyBudget,
    CategoryBudget,
    BudgetAlertHistory,
    ExpenseCategory,
    Expense,
    User,
)
from app.dependencies.auth import get_current_user
from app.services.smart_alerts import evaluate_budget_alerts, _get_period_bounds, _eval_threshold
from app.services.recurring_scheduler import get_configured_today
from app.services.activity_service import log_user_activity

router = APIRouter(prefix="/api/budgets", tags=["Budget Management"])


class CategoryBudgetInput(BaseModel):
    category_id: int
    budgeted_amount: Decimal


class SetBudgetInput(BaseModel):
    month: Optional[int] = None
    year: Optional[int] = None
    total_budget: Decimal
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    category_budgets: Optional[List[CategoryBudgetInput]] = None


class CategoryBudgetOut(BaseModel):
    category_id: int
    category_name: str
    category_icon: str
    category_color: str
    budgeted_amount: float
    spent_amount: float
    remaining_amount: float
    utilization_percentage: float
    alert_status: str  # "normal", "warning_80", "limit_100", "exceeded_100"


class BudgetSummaryOut(BaseModel):
    budget_id: Optional[int] = None
    month: int
    year: int
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    total_budget: float
    total_spent: float
    remaining_budget: float
    utilization_percentage: float
    alert_status: str  # "normal", "warning_80", "limit_100", "exceeded_100"
    categories: List[CategoryBudgetOut]


def _money_nonneg(val) -> Decimal:
    try:
        dec = Decimal(str(val))
    except (InvalidOperation, ValueError, TypeError):
        raise HTTPException(status_code=400, detail="Invalid monetary budget amount.")
    if not dec.is_finite() or dec < Decimal("0.00"):
        raise HTTPException(status_code=400, detail="Budget amount must be non-negative.")
    return dec.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _calc_alert_status_dec(spent: Decimal, budget_amt: Decimal) -> str:
    thresh = _eval_threshold(spent, budget_amt)
    if thresh == 101:
        return "exceeded_100"
    if thresh == 100:
        return "limit_100"
    if thresh == 80:
        return "warning_80"
    return "normal"


def _resolve_month_year(month: Optional[int], year: Optional[int]) -> tuple[int, int]:
    now = get_configured_today()
    m = month or now.month
    y = year or now.year
    if not (1 <= m <= 12):
        raise HTTPException(status_code=400, detail="Month must be between 1 and 12.")
    if not (2000 <= y <= 2100):
        raise HTTPException(status_code=400, detail="Invalid year.")
    return m, y


@router.get("", response_model=BudgetSummaryOut)
def get_current_budget(
    month: Optional[int] = None,
    year: Optional[int] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.is_guest:
        raise HTTPException(status_code=403, detail="Budgets are available for registered accounts.")
    user = current_user
    target_month, target_year = _resolve_month_year(month, year)

    # Run deduplicated threshold evaluation strictly on confirmed personal expenses
    evaluate_budget_alerts(db, user.id, target_month, target_year)

    mb = db.query(MonthlyBudget).filter(
        MonthlyBudget.user_id == user.id,
        MonthlyBudget.month == target_month,
        MonthlyBudget.year == target_year,
    ).first()

    total_budget_dec = _money_nonneg(mb.total_budget) if mb else Decimal("0.00")

    if mb:
        s_date, e_date = _get_period_bounds(mb)
    else:
        import calendar
        last_d = calendar.monthrange(target_year, target_month)[1]
        s_date = datetime.date(target_year, target_month, 1)
        e_date = datetime.date(target_year, target_month, last_d)

    # Strict: confirmed personal Expense records within period bounds only
    period_expenses = db.query(Expense).filter(
        Expense.user_id == user.id,
        Expense.transaction_date >= s_date,
        Expense.transaction_date <= e_date,
    ).all()

    total_spent_dec = sum((Decimal(str(e.amount)) for e in period_expenses), Decimal("0.00")).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    rem_budget_dec = (
        max(Decimal("0.00"), total_budget_dec - total_spent_dec)
        if total_budget_dec > Decimal("0.00")
        else Decimal("0.00")
    )
    utilization = (
        float((total_spent_dec / total_budget_dec) * Decimal("100"))
        if total_budget_dec > Decimal("0.00")
        else 0.0
    )
    overall_status = _calc_alert_status_dec(total_spent_dec, total_budget_dec)

    expense_cats = db.query(ExpenseCategory).all()
    cat_spent_map: dict[int, Decimal] = {}
    for exp in period_expenses:
        if exp.category_id:
            cat_spent_map[exp.category_id] = (
                cat_spent_map.get(exp.category_id, Decimal("0.00")) + Decimal(str(exp.amount))
            )

    cb_map = {cb.category_id: cb for cb in mb.category_budgets} if mb else {}

    cat_results = []
    for cat in expense_cats:
        cb = cb_map.get(cat.id)
        budgeted_dec = _money_nonneg(cb.budgeted_amount) if cb else Decimal("0.00")
        spent_dec = cat_spent_map.get(cat.id, Decimal("0.00")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        cat_rem_dec = (
            max(Decimal("0.00"), budgeted_dec - spent_dec)
            if budgeted_dec > Decimal("0.00")
            else Decimal("0.00")
        )
        cat_util = (
            float((spent_dec / budgeted_dec) * Decimal("100"))
            if budgeted_dec > Decimal("0.00")
            else 0.0
        )
        c_status = _calc_alert_status_dec(spent_dec, budgeted_dec)

        cat_results.append(
            CategoryBudgetOut(
                category_id=cat.id,
                category_name=cat.name,
                category_icon=cat.icon,
                category_color=cat.color,
                budgeted_amount=round(float(budgeted_dec), 2),
                spent_amount=round(float(spent_dec), 2),
                remaining_amount=round(float(cat_rem_dec), 2),
                utilization_percentage=round(cat_util, 1),
                alert_status=c_status,
            )
        )

    return BudgetSummaryOut(
        budget_id=mb.id if mb else None,
        month=target_month,
        year=target_year,
        start_date=s_date.strftime("%Y-%m-%d"),
        end_date=e_date.strftime("%Y-%m-%d"),
        total_budget=round(float(total_budget_dec), 2),
        total_spent=round(float(total_spent_dec), 2),
        remaining_budget=round(float(rem_budget_dec), 2),
        utilization_percentage=round(utilization, 1),
        alert_status=overall_status,
        categories=cat_results,
    )


@router.post("", response_model=BudgetSummaryOut)
def save_budget(
    item: SetBudgetInput,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.is_guest:
        raise HTTPException(status_code=403, detail="Budgets are available for registered accounts.")
    user = current_user
    clean_total = _money_nonneg(item.total_budget)
    target_month, target_year = _resolve_month_year(item.month, item.year)

    s_date = None
    e_date = None
    if (item.start_date and not item.end_date) or (item.end_date and not item.start_date):
        raise HTTPException(status_code=400, detail="Provide both start_date and end_date for a custom range.")
    if item.start_date and item.end_date:
        try:
            s_date = datetime.datetime.strptime(item.start_date, "%Y-%m-%d").date()
            e_date = datetime.datetime.strptime(item.end_date, "%Y-%m-%d").date()
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid custom date range")
        if e_date < s_date:
            raise HTTPException(status_code=400, detail="end_date cannot be before start_date")

    valid_cat_ids = {c.id for c in db.query(ExpenseCategory.id).all()}
    if item.category_budgets is not None:
        for cb_in in item.category_budgets:
            if cb_in.category_id not in valid_cat_ids:
                raise HTTPException(status_code=400, detail=f"Invalid category_id: {cb_in.category_id}")
            _money_nonneg(cb_in.budgeted_amount)

    try:
        mb = db.query(MonthlyBudget).filter(
            MonthlyBudget.user_id == user.id,
            MonthlyBudget.month == target_month,
            MonthlyBudget.year == target_year,
        ).first()

        if not mb:
            mb = MonthlyBudget(
                user_id=user.id,
                month=target_month,
                year=target_year,
                total_budget=clean_total,
                start_date=s_date,
                end_date=e_date,
            )
            db.add(mb)
            db.flush()
        else:
            mb.total_budget = clean_total
            mb.start_date = s_date
            mb.end_date = e_date

        if item.category_budgets is not None:
            for cb_in in item.category_budgets:
                amt = _money_nonneg(cb_in.budgeted_amount)
                existing_cb = db.query(CategoryBudget).filter(
                    CategoryBudget.monthly_budget_id == mb.id,
                    CategoryBudget.category_id == cb_in.category_id,
                ).first()
                if amt <= Decimal("0.00"):
                    if existing_cb:
                        db.delete(existing_cb)
                        db.query(BudgetAlertHistory).filter(
                            BudgetAlertHistory.monthly_budget_id == mb.id,
                            BudgetAlertHistory.category_id == cb_in.category_id,
                        ).delete(synchronize_session=False)
                elif existing_cb:
                    existing_cb.budgeted_amount = amt
                else:
                    db.add(CategoryBudget(
                        monthly_budget_id=mb.id,
                        category_id=cb_in.category_id,
                        budgeted_amount=amt,
                    ))

        log_user_activity(
            db,
            user.id,
            "budget_saved",
            f"Updated budget for {target_month}/{target_year} (₹{float(clean_total):,.2f})",
            entity_type="budget",
            entity_id=mb.id,
        )
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise

    return get_current_budget(month=target_month, year=target_year, current_user=user, db=db)


@router.delete("/{budget_id}")
def delete_budget(
    budget_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.is_guest:
        raise HTTPException(status_code=403, detail="Budgets are available for registered accounts.")
    mb = db.query(MonthlyBudget).filter(
        MonthlyBudget.id == budget_id,
        MonthlyBudget.user_id == current_user.id,
    ).first()
    if not mb:
        raise HTTPException(status_code=404, detail="Budget not found")

    try:
        db.delete(mb)
        log_user_activity(
            db,
            current_user.id,
            "budget_deleted",
            f"Deleted monthly budget ({mb.month}/{mb.year})",
            entity_type="budget",
            entity_id=budget_id,
        )
        db.commit()
    except Exception:
        db.rollback()
        raise
    return {"message": "Budget deleted successfully"}


@router.delete("/category/{category_id}")
def delete_category_budget(
    category_id: int,
    month: Optional[int] = None,
    year: Optional[int] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.is_guest:
        raise HTTPException(status_code=403, detail="Budgets are available for registered accounts.")
    m, y = _resolve_month_year(month, year)
    mb = db.query(MonthlyBudget).filter(
        MonthlyBudget.user_id == current_user.id,
        MonthlyBudget.month == m,
        MonthlyBudget.year == y,
    ).first()
    if not mb:
        raise HTTPException(status_code=404, detail="Monthly budget not found")

    cb = db.query(CategoryBudget).filter(
        CategoryBudget.monthly_budget_id == mb.id,
        CategoryBudget.category_id == category_id,
    ).first()
    if not cb:
        raise HTTPException(status_code=404, detail="Category budget limit not found")

    try:
        db.delete(cb)
        db.query(BudgetAlertHistory).filter(
            BudgetAlertHistory.monthly_budget_id == mb.id,
            BudgetAlertHistory.category_id == category_id,
        ).delete(synchronize_session=False)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return {"message": "Category budget limit removed"}
