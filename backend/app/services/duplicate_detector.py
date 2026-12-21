from difflib import SequenceMatcher
from decimal import Decimal
import datetime
from typing import List, Optional
from sqlalchemy.orm import Session

from app.models.models import Expense, GroupExpense, ExpenseCategory


def _normalize_title(text: Optional[str]) -> str:
    return " ".join((text or "").lower().strip().split())


def _is_similar_title(a: Optional[str], b: Optional[str]) -> bool:
    na = _normalize_title(a)
    nb = _normalize_title(b)
    if not na or not nb:
        return True
    if na in nb or nb in na:
        return True
    return SequenceMatcher(None, na, nb).ratio() >= 0.65


def find_duplicate_personal_expenses(
    db: Session,
    user_id: int,
    amount: Decimal,
    tx_date: datetime.date,
    category_name: Optional[str] = None,
    description: Optional[str] = None,
    exclude_id: Optional[int] = None,
) -> List[dict]:
    cat_map = {c.id: c.name for c in db.query(ExpenseCategory).all()}
    candidates = db.query(Expense).filter(
        Expense.user_id == user_id,
        Expense.transaction_date == tx_date,
    ).all()

    matches = []
    target_amt = Decimal(str(amount))
    for exp in candidates:
        if exclude_id and exp.id == exclude_id:
            continue
        if abs(Decimal(str(exp.amount)) - target_amt) > Decimal("1.00"):
            continue
        exp_cat_name = cat_map.get(exp.category_id, "Other")
        same_cat = not category_name or exp_cat_name.lower() == category_name.lower()
        if same_cat and _is_similar_title(exp.description, description):
            matches.append({
                "id": exp.id,
                "title": exp.description or exp_cat_name,
                "amount": float(exp.amount),
                "category": exp_cat_name,
                "payment_method": exp.payment_method or "Cash",
                "date": exp.transaction_date.strftime("%Y-%m-%d"),
            })
    return matches


def find_duplicate_group_expenses(
    db: Session,
    group_id: int,
    amount: Optional[Decimal],
    exp_date: datetime.date,
    title: str,
    category_name: Optional[str] = None,
    exclude_id: Optional[int] = None,
) -> List[dict]:
    cat_map = {c.id: c.name for c in db.query(ExpenseCategory).all()}
    candidates = db.query(GroupExpense).filter(
        GroupExpense.group_id == group_id,
        GroupExpense.expense_date == exp_date,
        GroupExpense.status != "cancelled",
    ).all()

    matches = []
    for ge in candidates:
        if exclude_id and ge.id == exclude_id:
            continue
        if amount is not None and ge.amount is not None:
            if abs(Decimal(str(ge.amount)) - Decimal(str(amount))) > Decimal("1.00"):
                continue
        ge_cat = cat_map.get(ge.category_id, "General")
        same_cat = not category_name or ge_cat.lower() == category_name.lower()
        if same_cat and _is_similar_title(ge.title, title):
            matches.append({
                "id": ge.id,
                "title": ge.title,
                "amount": float(ge.amount) if ge.amount is not None else None,
                "status": ge.status,
                "category": ge_cat,
                "payment_method": ge.payment_method or "UPI",
                "date": ge.expense_date.strftime("%Y-%m-%d"),
            })
    return matches
