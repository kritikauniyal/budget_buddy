import datetime
from decimal import Decimal
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.database import get_db
from app.models.models import (
    GroupInbox,
    GroupExpense,
    GroupExpenseSplit,
    GroupExpenseReminder,
    Expense,
    ExpenseCategory,
    User,
    Group,
    GroupMember,
)
from app.dependencies.auth import get_current_user
from app.schemas.schemas import GroupExpenseSplitOut

router = APIRouter(prefix="/api/group-inbox", tags=["Group Inbox Module"])


class SubmitGroupExpense(BaseModel):
    title: str
    amount: Decimal
    group_id: Optional[int] = None
    category_id: Optional[int] = None
    category_name: Optional[str] = "Food"
    payment_method: Optional[str] = "UPI"
    description: Optional[str] = None


class RejectInput(BaseModel):
    reason: str


class GroupInboxItemOut(BaseModel):
    id: int
    expense_id: Optional[int] = None
    source: str = "group_expense"  # "group_expense" | "inbox_submission"
    group_id: Optional[int] = None
    group_name: str = "General Group"
    group_type: str = "Group"
    title: str
    amount: Optional[float] = None
    category_id: Optional[int]
    category_name: str
    category_icon: str
    payment_method: str
    description: Optional[str]
    status: str  # "pending_amount" | "unsettled" | "settled" | "cancelled" | "pending" | "approved" | "rejected"
    payment_status: str = "Unsettled"
    rejection_reason: Optional[str] = None
    paid_by: Optional[int] = None
    payer_name: str = "Member"
    reported_by: Optional[int] = None
    reporter_name: Optional[str] = None
    reported_at: Optional[str] = None
    confirmed_by: Optional[int] = None
    confirmer_name: Optional[str] = None
    confirmed_at: Optional[str] = None
    submitted_by: str
    expense_date: str
    expense_date_iso: Optional[str] = None
    split_type: str = "equal"
    receipt_url: Optional[str] = None
    splits: List[GroupExpenseSplitOut] = []
    participant_ids: List[int] = []
    is_overdue: bool = False
    hours_pending: float = 0.0
    reminder_stage_sent: int = 0
    can_confirm: bool = False
    created_at: str


@router.get("", response_model=List[GroupInboxItemOut])
def get_group_inbox(
    status_filter: Optional[str] = None,
    group_id: Optional[int] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Fetches all authorized shared group expenses (from group_expenses + group_expense_splits)
    and any legacy submission items (from group_inbox) for groups where the user is active.
    """
    user_memberships = db.query(GroupMember).filter(
        GroupMember.user_id == current_user.id,
        GroupMember.status == "active",
    ).all()
    user_group_ids = [gm.group_id for gm in user_memberships]
    user_role_map = {gm.group_id: gm.role for gm in user_memberships}

    if not user_group_ids:
        if group_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not an active member of this group.",
            )
        return []

    target_group_ids = user_group_ids
    if group_id is not None:
        if group_id not in user_group_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not an active member of this group.",
            )
        target_group_ids = [group_id]

    cat_map = {c.id: c for c in db.query(ExpenseCategory).all()}
    user_map = {u.id: u for u in db.query(User).all()}
    group_map = {
        g.id: g for g in db.query(Group).filter(Group.id.in_(target_group_ids)).all()
    }

    # Check if each target group currently has 0 remaining net debts
    from app.routers.groups import calculate_net_balances

    group_all_settled_map = {}
    for gid in target_group_ids:
        try:
            _, debts = calculate_net_balances(db, gid)
            group_all_settled_map[gid] = len(debts) == 0
        except Exception:
            group_all_settled_map[gid] = False

    combined: List[tuple] = []

    # 1. Fetch ALL shared group_expenses (pending_amount, confirmed, and optionally cancelled)
    from app.routers.groups import _pending_meta, _parse_participant_ids

    ge_query = db.query(GroupExpense).filter(GroupExpense.group_id.in_(target_group_ids))
    if status_filter and status_filter.lower().strip() == "cancelled":
        ge_query = ge_query.filter(GroupExpense.status == "cancelled")
    else:
        ge_query = ge_query.filter(GroupExpense.status.in_(["pending_amount", "pending_approval", "confirmed"]))

    group_expenses = ge_query.order_by(GroupExpense.expense_date.desc(), GroupExpense.id.desc()).all()

    if group_expenses:
        exp_ids = [ge.id for ge in group_expenses]
        all_splits = (
            db.query(GroupExpenseSplit)
            .filter(GroupExpenseSplit.group_expense_id.in_(exp_ids))
            .all()
        )
        sent_rems = (
            db.query(GroupExpenseReminder)
            .filter(
                GroupExpenseReminder.group_expense_id.in_(exp_ids),
                GroupExpenseReminder.status == "sent",
            )
            .all()
        )
        max_rem_map = {}
        for r in sent_rems:
            if r.reminder_stage > max_rem_map.get(r.group_expense_id, 0):
                max_rem_map[r.group_expense_id] = r.reminder_stage

        splits_by_exp = {}
        for s in all_splits:
            u = user_map.get(s.user_id)
            splits_by_exp.setdefault(s.group_expense_id, []).append(
                GroupExpenseSplitOut(
                    id=s.id,
                    user_id=s.user_id,
                    user_name=u.full_name if u else "Member",
                    owed_amount=float(s.owed_amount),
                    percentage=float(s.percentage) if s.percentage is not None else None,
                    is_settled=bool(s.is_settled),
                )
            )

        for ge in group_expenses:
            grp = group_map.get(ge.group_id)
            cat = cat_map.get(ge.category_id)
            payer = user_map.get(ge.paid_by)
            reporter_id = ge.reported_by or ge.paid_by
            reporter = user_map.get(reporter_id)
            confirmer = user_map.get(ge.confirmed_by) if ge.confirmed_by else None
            exp_splits = splits_by_exp.get(ge.id, [])
            raw_status = ge.status or "confirmed"

            if raw_status == "pending_amount":
                exp_status = "pending_amount"
                pay_label = "Pending Amount"
            elif raw_status == "pending_approval":
                exp_status = "pending_approval"
                pay_label = "Pending Approval"
            elif raw_status == "cancelled":
                exp_status = "cancelled"
                pay_label = "Cancelled"
            else:
                non_payer_splits = [sp for sp in exp_splits if sp.user_id != ge.paid_by]
                is_exp_settled = (
                    bool(exp_splits) and all(sp.is_settled for sp in exp_splits)
                ) or (
                    bool(non_payer_splits) and all(sp.is_settled for sp in non_payer_splits)
                ) or bool(group_all_settled_map.get(ge.group_id, False))
                exp_status = "settled" if is_exp_settled else "unsettled"
                pay_label = "Settled" if is_exp_settled else "Unsettled"

            if status_filter:
                nf = status_filter.lower().strip()
                if nf == "pending_amount" and exp_status != "pending_amount":
                    continue
                if nf in ("pending", "rejected"):
                    continue
                if nf == "settled" and exp_status != "settled":
                    continue
                if nf == "unsettled" and exp_status != "unsettled":
                    continue

            is_ov, hrs_pending = _pending_meta(ge)
            can_confirm = (
                raw_status == "pending_amount"
                and (current_user.id == reporter_id or user_role_map.get(ge.group_id) == "admin")
            )
            rep_ts = ge.reported_at or ge.created_at
            sort_dt = (
                datetime.datetime.combine(ge.expense_date, datetime.time.min)
                if ge.expense_date
                else ge.created_at
            )
            combined.append(
                (
                    sort_dt or datetime.datetime.min,
                    ge.id,
                    GroupInboxItemOut(
                        id=ge.id,
                        expense_id=ge.id,
                        source="group_expense",
                        group_id=ge.group_id,
                        group_name=grp.name if grp else "Group",
                        group_type=grp.group_type if grp else "Friends",
                        title=ge.title,
                        amount=float(ge.amount) if ge.amount is not None else None,
                        category_id=ge.category_id,
                        category_name=cat.name if cat else "General",
                        category_icon=cat.icon if cat else "tag",
                        payment_method=ge.payment_method or "UPI",
                        description=ge.description,
                        status=exp_status,
                        payment_status=pay_label,
                        rejection_reason=None,
                        paid_by=ge.paid_by,
                        payer_name=payer.full_name if payer else "Member",
                        reported_by=reporter_id,
                        reporter_name=reporter.full_name if reporter else "Member",
                        reported_at=rep_ts.strftime("%b %d, %Y - %I:%M %p") if rep_ts else None,
                        confirmed_by=ge.confirmed_by,
                        confirmer_name=confirmer.full_name if confirmer else None,
                        confirmed_at=ge.confirmed_at.strftime("%b %d, %Y - %I:%M %p") if ge.confirmed_at else None,
                        submitted_by=reporter.full_name if reporter else "Member",
                        expense_date=ge.expense_date.strftime("%b %d, %Y")
                        if ge.expense_date
                        else ge.created_at.strftime("%b %d, %Y"),
                        expense_date_iso=ge.expense_date.strftime("%Y-%m-%d") if ge.expense_date else "",
                        split_type=ge.split_type or "equal",
                        receipt_url=ge.receipt_url,
                        splits=exp_splits,
                        participant_ids=_parse_participant_ids(ge),
                        is_overdue=is_ov,
                        hours_pending=hrs_pending,
                        reminder_stage_sent=max_rem_map.get(ge.id, 0),
                        can_confirm=can_confirm,
                        created_at=ge.created_at.strftime("%b %d, %Y")
                        if ge.created_at
                        else "",
                    ),
                )
            )

    # 2. Also include any legacy group_inbox submission records for completeness
    inbox_query = (
        db.query(GroupInbox)
        .filter(GroupInbox.group_id.in_(target_group_ids))
        .order_by(GroupInbox.created_at.desc())
    )
    if status_filter and status_filter.lower().strip() in ("pending", "approved", "rejected"):
        inbox_query = inbox_query.filter(GroupInbox.status == status_filter.lower().strip())
    elif status_filter and status_filter.lower().strip() in ("settled", "unsettled", "pending_amount", "cancelled"):
        inbox_query = inbox_query.filter(GroupInbox.id == -1)

    for item in inbox_query.all():
        cat = cat_map.get(item.category_id)
        submitter = user_map.get(item.user_id)
        grp = group_map.get(item.group_id) if item.group_id else None
        status_label = item.status.capitalize() if item.status else "Pending"

        combined.append(
            (
                item.created_at or datetime.datetime.min,
                item.id,
                GroupInboxItemOut(
                    id=10000000 + item.id,
                    expense_id=None,
                    source="inbox_submission",
                    group_id=item.group_id,
                    group_name=grp.name if grp else "General Group",
                    group_type=grp.group_type if grp else "Group",
                    title=item.title,
                    amount=float(item.amount),
                    category_id=item.category_id,
                    category_name=cat.name if cat else "General",
                    category_icon=cat.icon if cat else "tag",
                    payment_method=item.payment_method or "Cash",
                    description=item.description,
                    status=item.status,
                    payment_status=status_label,
                    rejection_reason=item.rejection_reason,
                    paid_by=item.user_id,
                    payer_name=submitter.full_name if submitter else "Member",
                    submitted_by=submitter.full_name if submitter else "Team Member",
                    expense_date=item.created_at.strftime("%b %d, %Y")
                    if item.created_at
                    else "",
                    split_type="equal",
                    receipt_url=None,
                    splits=[],
                    created_at=item.created_at.strftime("%b %d, %Y - %I:%M %p")
                    if item.created_at
                    else "",
                ),
            )
        )

    combined.sort(key=lambda x: (x[0], x[1]), reverse=True)
    return [row[2] for row in combined]


@router.post("", response_model=GroupInboxItemOut)
def submit_to_inbox(
    item: SubmitGroupExpense,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if not item.group_id:
        raise HTTPException(status_code=400, detail="Group ID is required to submit a group expense.")
    if not item.amount.is_finite() or item.amount <= Decimal("0"):
        raise HTTPException(status_code=400, detail="Expense amount must be greater than zero.")

    mem = db.query(GroupMember).filter(
        GroupMember.group_id == item.group_id,
        GroupMember.user_id == current_user.id,
        GroupMember.status == "active"
    ).first()
    if not mem:
        raise HTTPException(status_code=403, detail="You are not an active member of this group.")

    grp = db.query(Group).filter(Group.id == item.group_id).first()
    if not grp:
        raise HTTPException(status_code=404, detail="Group not found.")

    cat = None
    if item.category_id:
        cat = db.query(ExpenseCategory).filter(ExpenseCategory.id == item.category_id).first()
    if not cat and item.category_name:
        cat = db.query(ExpenseCategory).filter(ExpenseCategory.name.ilike(item.category_name)).first()

    new_inbox = GroupInbox(
        user_id=current_user.id,
        group_id=grp.id,
        category_id=cat.id if cat else None,
        title=item.title,
        amount=item.amount,
        payment_method=item.payment_method or "Cash",
        description=item.description,
        status="pending"
    )
    db.add(new_inbox)
    db.commit()
    db.refresh(new_inbox)

    return GroupInboxItemOut(
        id=10000000 + new_inbox.id,
        expense_id=None,
        source="inbox_submission",
        group_id=new_inbox.group_id,
        group_name=grp.name,
        group_type=grp.group_type,
        title=new_inbox.title,
        amount=float(new_inbox.amount),
        category_id=new_inbox.category_id,
        category_name=cat.name if cat else "General",
        category_icon=cat.icon if cat else "tag",
        payment_method=new_inbox.payment_method,
        description=new_inbox.description,
        status=new_inbox.status,
        payment_status="Pending",
        rejection_reason=None,
        paid_by=current_user.id,
        payer_name=current_user.full_name,
        submitted_by=current_user.full_name,
        expense_date=new_inbox.created_at.strftime("%b %d, %Y"),
        split_type="equal",
        receipt_url=None,
        splits=[],
        created_at=new_inbox.created_at.strftime("%b %d, %Y - %I:%M %p")
    )


@router.post("/{inbox_id}/approve")
def approve_inbox_expense(
    inbox_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    real_id = inbox_id - 10000000 if inbox_id >= 10000000 else inbox_id
    inbox_item = db.query(GroupInbox).filter(GroupInbox.id == real_id).first()
    if not inbox_item:
        raise HTTPException(status_code=404, detail="Inbox item not found")

    mem = db.query(GroupMember).filter(
        GroupMember.group_id == inbox_item.group_id,
        GroupMember.user_id == current_user.id,
        GroupMember.status == "active"
    ).first()
    if not mem:
        raise HTTPException(status_code=403, detail="Not authorized to approve expenses for this group.")

    if inbox_item.status == "approved":
        raise HTTPException(status_code=400, detail="This expense has already been approved.")

    new_expense = Expense(
        user_id=current_user.id,
        category_id=inbox_item.category_id,
        amount=inbox_item.amount,
        description=f"[Group Approved] {inbox_item.title}",
        payment_method=inbox_item.payment_method or "Cash",
        transaction_date=datetime.date.today()
    )
    db.add(new_expense)
    db.commit()
    db.refresh(new_expense)

    inbox_item.status = "approved"
    inbox_item.approved_expense_id = new_expense.id
    db.commit()

    return {"message": "Expense approved and recorded to live expenses successfully!", "expense_id": new_expense.id}


@router.post("/{inbox_id}/reject")
def reject_inbox_expense(
    inbox_id: int,
    body: RejectInput,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    real_id = inbox_id - 10000000 if inbox_id >= 10000000 else inbox_id
    inbox_item = db.query(GroupInbox).filter(GroupInbox.id == real_id).first()
    if not inbox_item:
        raise HTTPException(status_code=404, detail="Inbox item not found")

    mem = db.query(GroupMember).filter(
        GroupMember.group_id == inbox_item.group_id,
        GroupMember.user_id == current_user.id,
        GroupMember.status == "active"
    ).first()
    if not mem:
        raise HTTPException(status_code=403, detail="Not authorized to reject expenses for this group.")

    if inbox_item.status == "approved":
        raise HTTPException(status_code=400, detail="Cannot reject an already approved expense.")

    inbox_item.status = "rejected"
    inbox_item.rejection_reason = body.reason.strip()
    db.commit()

    return {"message": "Expense rejected successfully"}
