from difflib import SequenceMatcher
from decimal import Decimal
import datetime
import json
from typing import List, Optional, Tuple
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError

from app.models.models import (
    Expense,
    GroupExpense,
    ExpenseCategory,
    User,
    ExpenseIdempotencyKey,
)


def _normalize_title(text: Optional[str]) -> str:
    return " ".join((text or "").lower().strip().split())


def _is_similar_title(a: Optional[str], b: Optional[str]) -> bool:
    na = _normalize_title(a)
    nb = _normalize_title(b)
    if not na and not nb:
        return True
    if not na or not nb:
        return False
    if (na in nb or nb in na) and min(len(na), len(nb)) >= 3:
        return True
    return SequenceMatcher(None, na, nb).ratio() >= 0.65


def _amounts_similar(row_amount: Optional[Decimal], target_amount: Optional[Decimal]) -> bool:
    if row_amount is None or target_amount is None:
        return False
    a = Decimal(str(row_amount))
    b = Decimal(str(target_amount))
    tolerance = max(Decimal("1.00"), (abs(b) * Decimal("0.02")).quantize(Decimal("0.01")))
    return abs(a - b) <= tolerance


def get_cached_idempotent_response(
    db: Session,
    user_id: int,
    scope: str,
    idempotency_key: Optional[str],
) -> Optional[dict]:
    clean_key = (idempotency_key or "").strip()[:128]
    if not clean_key:
        return None
    row = db.query(ExpenseIdempotencyKey).filter(
        ExpenseIdempotencyKey.user_id == user_id,
        ExpenseIdempotencyKey.scope == scope,
        ExpenseIdempotencyKey.idempotency_key == clean_key,
    ).first()
    if row and row.response_json:
        try:
            return json.loads(row.response_json)
        except Exception:
            return None
    return None


def save_idempotent_response(
    db: Session,
    user_id: int,
    scope: str,
    idempotency_key: Optional[str],
    entity_id: int,
    payload: dict,
    group_id: Optional[int] = None,
) -> None:
    clean_key = (idempotency_key or "").strip()[:128]
    if not clean_key:
        return
    try:
        record = ExpenseIdempotencyKey(
            user_id=user_id,
            scope=scope,
            group_id=group_id,
            idempotency_key=clean_key,
            entity_id=entity_id,
            response_json=json.dumps(payload, default=str),
        )
        db.add(record)
        db.commit()
    except IntegrityError:
        db.rollback()
    except Exception:
        db.rollback()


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
    target_cat = (category_name or "").strip().lower()
    for exp in candidates:
        if exclude_id and exp.id == exclude_id:
            continue
        if not _amounts_similar(exp.amount, target_amt):
            continue
        exp_cat_name = cat_map.get(exp.category_id, "Other")
        same_cat = not target_cat or exp_cat_name.strip().lower() == target_cat
        if same_cat and _is_similar_title(exp.description, description):
            matches.append({
                "id": exp.id,
                "title": exp.description or exp_cat_name,
                "amount": float(exp.amount),
                "category": exp_cat_name,
                "payment_method": exp.payment_method or "Cash",
                "date": exp.transaction_date.strftime("%Y-%m-%d"),
                "status": "confirmed",
                "match_reason": "Same user, date, category, similar amount & title",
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
    user_id: Optional[int] = None,
    is_pending: bool = False,
) -> List[dict]:
    cat_map = {c.id: c.name for c in db.query(ExpenseCategory).all()}
    query = db.query(GroupExpense).filter(
        GroupExpense.group_id == group_id,
        GroupExpense.expense_date == exp_date,
        GroupExpense.status != "cancelled",
    )
    if is_pending:
        query = query.filter(GroupExpense.status == "pending_amount")
    else:
        # Never treat pending expenses as confirmed transactions
        query = query.filter(GroupExpense.status == "confirmed")

    candidates = query.all()
    user_ids = {ge.paid_by for ge in candidates if ge.paid_by}
    user_map = {u.id: u.full_name for u in db.query(User).filter(User.id.in_(user_ids)).all()} if user_ids else {}

    matches = []
    target_cat = (category_name or "").strip().lower()
    target_amt = Decimal(str(amount)) if amount is not None else None
    for ge in candidates:
        if exclude_id and ge.id == exclude_id:
            continue
        if user_id is not None and ge.paid_by != user_id and ge.reported_by != user_id:
            continue
        if not is_pending:
            if target_amt is None or ge.amount is None:
                continue
            if not _amounts_similar(ge.amount, target_amt):
                continue
        ge_cat = cat_map.get(ge.category_id, "General")
        same_cat = not target_cat or ge_cat.strip().lower() == target_cat
        if same_cat and _is_similar_title(ge.title, title):
            matches.append({
                "id": ge.id,
                "title": ge.title,
                "amount": float(ge.amount) if ge.amount is not None else None,
                "status": ge.status or "confirmed",
                "category": ge_cat,
                "payment_method": ge.payment_method or "UPI",
                "date": ge.expense_date.strftime("%Y-%m-%d"),
                "paid_by_name": user_map.get(ge.paid_by, "Member"),
                "match_reason": (
                    "Pending entry with same group, date, category, user & title"
                    if ge.status == "pending_amount"
                    else "Same group, date, category, user, similar amount & title"
                ),
            })
    return matches
