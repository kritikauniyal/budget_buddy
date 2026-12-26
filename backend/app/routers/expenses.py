import datetime
from decimal import Decimal
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Header
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.database import get_db
from app.models.models import Expense, ExpenseCategory, User
from app.dependencies.auth import require_registered_user
from app.routers.uploads import link_attachment_record, delete_attachment_if_unreferenced
from app.services.duplicate_detector import (
    find_duplicate_personal_expenses,
    get_cached_idempotent_response,
    save_idempotent_response,
)
from app.services.smart_alerts import evaluate_budget_alerts, evaluate_unusual_spending
from app.services.activity_service import log_user_activity

router = APIRouter(prefix="/api/expenses", tags=["Expense Management"])

ALLOWED_PAYMENT_METHODS = {
    "cash": "Cash",
    "upi": "UPI",
    "bank transfer": "Bank Transfer",
    "debit card": "Debit Card",
    "credit card": "Credit Card",
    "other": "Other",
}


def _normalize_payment_method(pm: Optional[str], default: str = "Cash") -> str:
    if not pm or not pm.strip():
        return default
    canonical = ALLOWED_PAYMENT_METHODS.get(pm.strip().lower())
    if not canonical:
        raise HTTPException(
            status_code=400,
            detail="Unsupported payment method. Allowed: Cash, UPI, Bank Transfer, Debit Card, Credit Card, Other.",
        )
    return canonical


class ExpenseInput(BaseModel):
    category_id: Optional[int] = None
    category_name: Optional[str] = "Food"
    amount: Decimal
    payment_method: Optional[str] = "Cash"
    description: Optional[str] = None
    transaction_date: Optional[str] = None
    receipt_url: Optional[str] = None
    client_request_id: Optional[str] = None


class ExpenseDuplicateCheckIn(BaseModel):
    amount: Decimal
    category_name: Optional[str] = None
    description: Optional[str] = None
    transaction_date: Optional[str] = None
    exclude_id: Optional[int] = None


class ExpenseDetailOut(BaseModel):
    id: int
    amount: float
    category_id: Optional[int]
    category_name: str
    category_icon: str
    category_color: str
    payment_method: str
    description: Optional[str]
    transaction_date: str
    transaction_date_iso: Optional[str] = None
    receipt_url: Optional[str] = None


@router.get("", response_model=List[ExpenseDetailOut])
def get_expenses(
    category: Optional[str] = None,
    payment_method: Optional[str] = None,
    search: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    current_user: User = Depends(require_registered_user),
    db: Session = Depends(get_db),
):
    user = current_user
    query = db.query(Expense).filter(Expense.user_id == user.id)

    if search:
        query = query.filter(Expense.description.ilike(f"%{search}%"))
    if payment_method:
        query = query.filter(Expense.payment_method == payment_method)
    if start_date:
        try:
            sd = datetime.datetime.strptime(start_date, "%Y-%m-%d").date()
            query = query.filter(Expense.transaction_date >= sd)
        except ValueError:
            pass
    if end_date:
        try:
            ed = datetime.datetime.strptime(end_date, "%Y-%m-%d").date()
            query = query.filter(Expense.transaction_date <= ed)
        except ValueError:
            pass

    cat_map = {c.id: c for c in db.query(ExpenseCategory).all()}
    if category:
        target_cat = db.query(ExpenseCategory).filter(ExpenseCategory.name.ilike(category)).first()
        if target_cat:
            query = query.filter(Expense.category_id == target_cat.id)

    expenses = query.order_by(Expense.transaction_date.desc(), Expense.id.desc()).all()

    results = []
    for exp in expenses:
        cat = cat_map.get(exp.category_id)
        results.append(
            ExpenseDetailOut(
                id=exp.id,
                amount=float(exp.amount),
                category_id=exp.category_id,
                category_name=cat.name if cat else "Other",
                category_icon=cat.icon if cat else "💳",
                category_color=cat.color if cat else "#7557E8",
                payment_method=exp.payment_method or "Cash",
                description=exp.description,
                transaction_date=exp.transaction_date.strftime("%b %d, %Y"),
                transaction_date_iso=exp.transaction_date.strftime("%Y-%m-%d"),
                receipt_url=exp.receipt_url,
            )
        )
    return results


@router.post("/check-duplicate")
def check_personal_expense_duplicate(
    body: ExpenseDuplicateCheckIn,
    current_user: User = Depends(require_registered_user),
    db: Session = Depends(get_db),
):
    tx_date = datetime.date.today()
    if body.transaction_date:
        try:
            tx_date = datetime.datetime.strptime(body.transaction_date, "%Y-%m-%d").date()
        except ValueError:
            pass

    matches = find_duplicate_personal_expenses(
        db=db,
        user_id=current_user.id,
        amount=body.amount,
        tx_date=tx_date,
        category_name=body.category_name,
        description=body.description,
        exclude_id=body.exclude_id,
    )
    return {"has_duplicate": len(matches) > 0, "matches": matches}


@router.post("", response_model=ExpenseDetailOut)
def create_expense_item(
    item: ExpenseInput,
    current_user: User = Depends(require_registered_user),
    db: Session = Depends(get_db),
    idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key"),
):
    if item.amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than 0")

    idem_key = (idempotency_key or item.client_request_id or "").strip()
    if idem_key:
        cached = get_cached_idempotent_response(db, current_user.id, "personal", idem_key)
        if cached:
            return ExpenseDetailOut(**cached)

    user = current_user
    category = None
    if item.category_id:
        category = db.query(ExpenseCategory).filter(ExpenseCategory.id == item.category_id).first()
    if not category and item.category_name:
        category = db.query(ExpenseCategory).filter(ExpenseCategory.name.ilike(item.category_name)).first()
        if not category:
            category = ExpenseCategory(user_id=user.id, name=item.category_name, icon="💳", color="#7557E8")
            db.add(category)
            db.commit()
            db.refresh(category)

    tx_date = datetime.date.today()
    if item.transaction_date:
        try:
            tx_date = datetime.datetime.strptime(item.transaction_date, "%Y-%m-%d").date()
        except ValueError:
            pass

    clean_pm = _normalize_payment_method(item.payment_method, default="Cash")
    new_expense = Expense(
        user_id=user.id,
        category_id=category.id if category else None,
        amount=item.amount,
        payment_method=clean_pm,
        description=item.description or (category.name if category else "Expense"),
        transaction_date=tx_date,
        receipt_url=item.receipt_url or None,
    )
    db.add(new_expense)
    db.flush()

    link_attachment_record(db, item.receipt_url, "expense", new_expense.id, owner_user_id=user.id)
    log_user_activity(
        db,
        user.id,
        "expense_created",
        f"Added personal expense '{new_expense.description}' (₹{float(new_expense.amount):,.2f} via {new_expense.payment_method})",
        entity_type="expense",
        entity_id=new_expense.id,
    )
    db.commit()
    db.refresh(new_expense)

    # Smart alerts (deduplicated)
    try:
        evaluate_budget_alerts(db, user.id, tx_date.month, tx_date.year)
        evaluate_unusual_spending(db, user.id, new_expense.category_id, tx_date)
    except Exception:
        pass

    out_payload = ExpenseDetailOut(
        id=new_expense.id,
        amount=float(new_expense.amount),
        category_id=new_expense.category_id,
        category_name=category.name if category else "Other",
        category_icon=category.icon if category else "💳",
        category_color=category.color if category else "#7557E8",
        payment_method=new_expense.payment_method or "Cash",
        description=new_expense.description,
        transaction_date=new_expense.transaction_date.strftime("%b %d, %Y"),
        transaction_date_iso=new_expense.transaction_date.strftime("%Y-%m-%d"),
        receipt_url=new_expense.receipt_url,
    )
    if idem_key:
        save_idempotent_response(db, user.id, "personal", idem_key, new_expense.id, out_payload.model_dump())
    return out_payload


@router.delete("/{expense_id}")
def delete_expense(
    expense_id: int,
    current_user: User = Depends(require_registered_user),
    db: Session = Depends(get_db),
):
    user = current_user
    exp = db.query(Expense).filter(Expense.id == expense_id, Expense.user_id == user.id).first()
    if not exp:
        raise HTTPException(status_code=404, detail="Expense record not found")

    desc = exp.description
    amt = float(exp.amount)
    exp_date = exp.transaction_date
    exp_cat_id = exp.category_id
    old_receipt = exp.receipt_url
    db.delete(exp)
    db.flush()
    delete_attachment_if_unreferenced(db, old_receipt)
    log_user_activity(
        db,
        user.id,
        "expense_deleted",
        f"Deleted expense '{desc}' (₹{amt:,.2f})",
        entity_type="expense",
        entity_id=expense_id,
    )
    db.commit()

    if exp_date:
        try:
            evaluate_budget_alerts(db, user.id, exp_date.month, exp_date.year)
            evaluate_unusual_spending(db, user.id, exp_cat_id, exp_date)
        except Exception:
            pass
    return {"message": "Expense deleted successfully"}


@router.put("/{expense_id}", response_model=ExpenseDetailOut)
def update_expense(
    expense_id: int,
    item: ExpenseInput,
    current_user: User = Depends(require_registered_user),
    db: Session = Depends(get_db),
):
    user = current_user
    exp = db.query(Expense).filter(Expense.id == expense_id, Expense.user_id == user.id).first()
    if not exp:
        raise HTTPException(status_code=404, detail="Expense record not found")

    old_date = exp.transaction_date

    if item.category_name:
        category = db.query(ExpenseCategory).filter(ExpenseCategory.name.ilike(item.category_name)).first()
        if category:
            exp.category_id = category.id

    if item.amount is not None:
        if not item.amount.is_finite() or item.amount <= Decimal("0"):
            raise HTTPException(status_code=400, detail="Expense amount must be greater than zero.")
        exp.amount = item.amount
    if item.description is not None:
        exp.description = item.description
    if item.payment_method:
        exp.payment_method = _normalize_payment_method(item.payment_method, default=exp.payment_method or "Cash")
    old_receipt = exp.receipt_url
    if item.receipt_url is not None:
        new_receipt = item.receipt_url.strip() or None
        if new_receipt and new_receipt != old_receipt:
            link_attachment_record(db, new_receipt, "expense", exp.id, owner_user_id=user.id)
        exp.receipt_url = new_receipt
        db.flush()
        if old_receipt and old_receipt != new_receipt:
            delete_attachment_if_unreferenced(db, old_receipt)
    if item.transaction_date:
        try:
            exp.transaction_date = datetime.datetime.strptime(item.transaction_date, "%Y-%m-%d").date()
        except ValueError:
            pass

    log_user_activity(
        db,
        user.id,
        "expense_updated",
        f"Updated expense '{exp.description}' (₹{float(exp.amount):,.2f})",
        entity_type="expense",
        entity_id=exp.id,
    )
    db.commit()
    db.refresh(exp)

    try:
        if old_date and (old_date.month, old_date.year) != (exp.transaction_date.month, exp.transaction_date.year):
            evaluate_budget_alerts(db, user.id, old_date.month, old_date.year)
        evaluate_budget_alerts(db, user.id, exp.transaction_date.month, exp.transaction_date.year)
        evaluate_unusual_spending(db, user.id, exp.category_id, exp.transaction_date)
    except Exception:
        pass

    cat = db.query(ExpenseCategory).filter(ExpenseCategory.id == exp.category_id).first()
    return ExpenseDetailOut(
        id=exp.id,
        amount=float(exp.amount),
        category_id=exp.category_id,
        category_name=cat.name if cat else "Other",
        category_icon=cat.icon if cat else "💳",
        category_color=cat.color if cat else "#7557E8",
        payment_method=exp.payment_method or "Cash",
        description=exp.description,
        transaction_date=exp.transaction_date.strftime("%b %d, %Y"),
        transaction_date_iso=exp.transaction_date.strftime("%Y-%m-%d"),
        receipt_url=exp.receipt_url,
    )
