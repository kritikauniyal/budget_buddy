import datetime
from decimal import Decimal
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.database import get_db
from app.models.models import MonthlyBudget, CategoryBudget, ExpenseCategory, Expense, User
from app.dependencies.auth import get_current_user
from app.services.smart_alerts import evaluate_budget_alerts, _get_period_bounds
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


def _calc_alert_status(util: float, budget_amt: float) -> str:
    if budget_amt <= 0:
        return "normal"
    if util > 100.0:
        return "exceeded_100"
    if util >= 100.0:
        return "limit_100"
    if util >= 80.0:
        return "warning_80"
    return "normal"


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
    now = datetime.date.today()
    target_month = month or now.month
    target_year = year or now.year

    # Run deduplicated threshold evaluation on confirmed expenses
    evaluate_budget_alerts(db, user.id, target_month, target_year)

    mb = db.query(MonthlyBudget).filter(
        MonthlyBudget.user_id == user.id,
        MonthlyBudget.month == target_month,
        MonthlyBudget.year == target_year,
    ).first()

    total_budget = float(mb.total_budget) if mb else 0.0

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

    total_spent = sum((Decimal(str(e.amount)) for e in period_expenses), Decimal("0.00"))
    rem_budget = max(0.0, total_budget - float(total_spent)) if total_budget > 0 else 0.0
    utilization = (float(total_spent) / total_budget * 100) if total_budget > 0 else 0.0
    overall_status = _calc_alert_status(utilization, total_budget)

    expense_cats = db.query(ExpenseCategory).all()
    cat_spent_map = {}
    for exp in period_expenses:
        cat_spent_map[exp.category_id] = cat_spent_map.get(exp.category_id, 0.0) + float(exp.amount)

    cb_map = {cb.category_id: cb for cb in mb.category_budgets} if mb else {}

    cat_results = []
    for cat in expense_cats:
        cb = cb_map.get(cat.id)
        budgeted = float(cb.budgeted_amount) if cb else 0.0
        spent = cat_spent_map.get(cat.id, 0.0)
        cat_rem = max(0.0, budgeted - spent) if budgeted > 0 else 0.0
        cat_util = (spent / budgeted * 100) if budgeted > 0 else 0.0
        c_status = _calc_alert_status(cat_util, budgeted)

        cat_results.append(
            CategoryBudgetOut(
                category_id=cat.id,
                category_name=cat.name,
                category_icon=cat.icon,
                category_color=cat.color,
                budgeted_amount=budgeted,
                spent_amount=round(spent, 2),
                remaining_amount=round(cat_rem, 2),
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
        total_budget=total_budget,
        total_spent=round(float(total_spent), 2),
        remaining_budget=round(rem_budget, 2),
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
    if item.total_budget < 0:
        raise HTTPException(status_code=400, detail="Budget cannot be negative")

    now = datetime.date.today()
    target_month = item.month or now.month
    target_year = item.year or now.year

    s_date = None
    e_date = None
    if item.start_date and item.end_date:
        try:
            s_date = datetime.datetime.strptime(item.start_date, "%Y-%m-%d").date()
            e_date = datetime.datetime.strptime(item.end_date, "%Y-%m-%d").date()
            if e_date < s_date:
                raise HTTPException(status_code=400, detail="end_date cannot be before start_date")
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid custom date range")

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
            total_budget=item.total_budget,
            start_date=s_date,
            end_date=e_date,
        )
        db.add(mb)
        db.flush()
    else:
        mb.total_budget = item.total_budget
        mb.start_date = s_date
        mb.end_date = e_date

    if item.category_budgets is not None:
        for cb_in in item.category_budgets:
            existing_cb = db.query(CategoryBudget).filter(
                CategoryBudget.monthly_budget_id == mb.id,
                CategoryBudget.category_id == cb_in.category_id,
            ).first()
            if cb_in.budgeted_amount <= 0:
                if existing_cb:
                    db.delete(existing_cb)
            elif existing_cb:
                existing_cb.budgeted_amount = cb_in.budgeted_amount
            else:
                db.add(CategoryBudget(
                    monthly_budget_id=mb.id,
                    category_id=cb_in.category_id,
                    budgeted_amount=cb_in.budgeted_amount,
                ))

    log_user_activity(
        db,
        user.id,
        "budget_saved",
        f"Updated budget for {target_month}/{target_year} (₹{float(item.total_budget):,.2f})",
        entity_type="budget",
        entity_id=mb.id,
    )
    db.commit()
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
    now = datetime.date.today()
    mb = db.query(MonthlyBudget).filter(
        MonthlyBudget.user_id == current_user.id,
        MonthlyBudget.month == (month or now.month),
        MonthlyBudget.year == (year or now.year),
    ).first()
    if not mb:
        raise HTTPException(status_code=404, detail="Monthly budget not found")

    cb = db.query(CategoryBudget).filter(
        CategoryBudget.monthly_budget_id == mb.id,
        CategoryBudget.category_id == category_id,
    ).first()
    if not cb:
        raise HTTPException(status_code=404, detail="Category budget limit not found")

    db.delete(cb)
    db.commit()
    return {"message": "Category budget limit removed"}
