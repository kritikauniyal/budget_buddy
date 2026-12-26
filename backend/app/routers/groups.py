import json
import uuid
import datetime
from decimal import Decimal
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Request, Header
from sqlalchemy.orm import Session
from sqlalchemy import func

from app.config import settings
from app.database import get_db
from app.models.models import (
    User,
    Group,
    GroupMember,
    GroupInvitation,
    GroupExpense,
    GroupExpenseApproval,
    GroupExpenseSplit,
    GroupExpenseReminder,
    GroupSettlement,
    GroupInbox,
    ExpenseCategory,
    Notification
)
from app.schemas.schemas import (
    GroupCreate,
    GroupUpdate,
    GroupOut,
    GroupMemberOut,
    GroupExpenseCreate,
    GroupExpenseConfirmRequest,
    GroupExpenseMetadataUpdate,
    GroupExpenseOut,
    GroupExpenseSplitOut,
    GroupSettlementCreate,
    GroupSettlementOut,
    GroupBalancesResponse,
    MemberBalance,
    DebtInstruction,
    GroupDashboardResponse,
    PendingExpenseReminderOut,
    PendingExpensesSummaryOut
)
from app.dependencies.auth import get_current_user
from app.services.pending_reminders import (
    schedule_pending_expense_reminders,
    cancel_pending_expense_reminders,
)
from app.services.duplicate_detector import (
    find_duplicate_group_expenses,
    get_cached_idempotent_response,
    save_idempotent_response,
)
from app.services.activity_service import create_notification_if_enabled, log_user_activity
from app.routers.uploads import link_attachment_record, delete_attachment_if_unreferenced
from app.routers.expenses import _normalize_payment_method

router = APIRouter(prefix="/api/groups", tags=["Group Expense Sharing"])


def _pending_meta(expense: GroupExpense, now: Optional[datetime.datetime] = None) -> tuple[bool, float]:
    """Returns (is_overdue, hours_pending) for a pending_amount expense."""
    if expense.status != "pending_amount":
        return False, 0.0
    curr = now or datetime.datetime.utcnow()
    anchor = expense.reported_at or expense.created_at or curr
    hours = max(0.0, round((curr - anchor).total_seconds() / 3600.0, 2))
    is_overdue = hours >= float(settings.PENDING_REMINDER_3_HOURS)
    return is_overdue, hours


def _parse_participant_ids(expense: GroupExpense) -> List[int]:
    if not expense.participant_ids_json:
        return []
    try:
        parsed = json.loads(expense.participant_ids_json)
        if isinstance(parsed, dict) and isinstance(parsed.get("participant_ids"), list):
            return [int(x) for x in parsed["participant_ids"]]
        if isinstance(parsed, list):
            return [int(x) for x in parsed]
    except Exception:
        pass
    return []


def _build_splits_for_expense(
    db: Session,
    group_id: int,
    expense_id: int,
    payer_id: int,
    total_amount: Decimal,
    req_split_type: str,
    participant_ids_in: Optional[List[int]],
    splits_in,
) -> List[GroupExpenseSplit]:
    all_members = db.query(GroupMember).filter(
        GroupMember.group_id == group_id,
        GroupMember.status == "active"
    ).all()
    all_member_ids = [m.user_id for m in all_members]

    if req_split_type == "custom":
        if not splits_in:
            raise HTTPException(status_code=400, detail="Custom splits must be specified")
        split_sum = sum(Decimal(str(s.owed_amount)) for s in splits_in)
        if abs(split_sum - total_amount) > Decimal("0.05"):
            raise HTTPException(
                status_code=400,
                detail=f"Sum of custom splits (₹{split_sum}) must equal total expense amount (₹{total_amount})"
            )

    split_objects: List[GroupExpenseSplit] = []

    if req_split_type == "equal":
        participants = participant_ids_in if participant_ids_in else all_member_ids
        participants = [p for p in participants if p in all_member_ids]
        if not participants:
            participants = all_member_ids

        n = len(participants)
        base_share = (total_amount / Decimal(n)).quantize(Decimal("0.01"))
        remainder = total_amount - (base_share * Decimal(n))

        for idx, uid in enumerate(participants):
            share = base_share + (remainder if idx == 0 else Decimal("0.00"))
            split_obj = GroupExpenseSplit(
                group_expense_id=expense_id,
                user_id=uid,
                owed_amount=share,
                percentage=(Decimal("100.00") / Decimal(n)).quantize(Decimal("0.01")),
                is_settled=False
            )
            split_objects.append(split_obj)
            db.add(split_obj)

    elif req_split_type == "custom":
        for s in splits_in:
            pct = (
                (Decimal(str(s.owed_amount)) / total_amount * Decimal("100.00")).quantize(Decimal("0.01"))
                if total_amount > 0
                else Decimal("0.00")
            )
            split_obj = GroupExpenseSplit(
                group_expense_id=expense_id,
                user_id=s.user_id,
                owed_amount=Decimal(str(s.owed_amount)),
                percentage=pct,
                is_settled=False
            )
            split_objects.append(split_obj)
            db.add(split_obj)

    elif req_split_type == "single":
        single_uid = participant_ids_in[0] if (participant_ids_in and len(participant_ids_in) > 0) else payer_id
        split_obj = GroupExpenseSplit(
            group_expense_id=expense_id,
            user_id=single_uid,
            owed_amount=total_amount,
            percentage=Decimal("100.00"),
            is_settled=False
        )
        split_objects.append(split_obj)
        db.add(split_obj)

    return split_objects


def _effective_required_approvals(grp: Optional[Group], active_member_count: int) -> int:
    """Computes effective member approvals required without deadlocking 1-member groups."""
    configured = int(grp.required_approvals) if (grp and grp.required_approvals is not None) else 1
    if configured <= 0 or active_member_count <= 1:
        return 0
    return min(configured, active_member_count - 1)


def _build_group_expense_out(
    expense: GroupExpense,
    user_map: dict,
    cat_map: dict,
    splits_list: List[GroupExpenseSplitOut],
    reminder_stage_sent: int = 0,
    approvals_list: Optional[List[GroupExpenseApproval]] = None,
    required_approvals_cfg: int = 1,
    active_member_count: int = 1,
    current_user_id: Optional[int] = None,
) -> GroupExpenseOut:
    payer = user_map.get(expense.paid_by)
    reporter_id = expense.reported_by or expense.paid_by
    reporter = user_map.get(reporter_id)
    confirmer = user_map.get(expense.confirmed_by) if expense.confirmed_by else None
    cat = cat_map.get(expense.category_id)
    is_overdue, hours_pending = _pending_meta(expense)

    ap_rows = approvals_list or []
    approved_rows = [a for a in ap_rows if a.decision == "approved"]
    my_row = next((a for a in ap_rows if current_user_id is not None and a.user_id == current_user_id), None)
    max_other = max(0, active_member_count - 1)
    if required_approvals_cfg <= 0 or max_other == 0:
        eff_req = 0
    else:
        eff_req = min(required_approvals_cfg, max_other)
    if (expense.status or "") == "pending_approval" and eff_req == 0:
        eff_req = 1
    can_approve_now = (
        (expense.status or "") == "pending_approval"
        and current_user_id is not None
        and current_user_id != reporter_id
    )
    approvers_out = [
        {
            "user_id": a.user_id,
            "user_name": "You"
            if (current_user_id is not None and a.user_id == current_user_id)
            else (user_map[a.user_id].full_name if a.user_id in user_map else "Member"),
            "decision": a.decision,
            "note": a.note or "",
        }
        for a in ap_rows
    ]

    rep_ts = expense.reported_at or expense.created_at
    return GroupExpenseOut(
        id=expense.id,
        group_id=expense.group_id,
        title=expense.title,
        amount=float(expense.amount) if expense.amount is not None else None,
        status=expense.status or "confirmed",
        paid_by=expense.paid_by,
        payer_name=payer.full_name if payer else "Member",
        reported_by=reporter_id,
        reporter_name=reporter.full_name if reporter else "Member",
        reported_at=rep_ts.strftime("%b %d, %Y - %I:%M %p") if rep_ts else None,
        confirmed_by=expense.confirmed_by,
        confirmer_name=confirmer.full_name if confirmer else None,
        confirmed_at=expense.confirmed_at.strftime("%b %d, %Y - %I:%M %p") if expense.confirmed_at else None,
        cancelled_by=expense.cancelled_by,
        cancelled_at=expense.cancelled_at.strftime("%b %d, %Y - %I:%M %p") if expense.cancelled_at else None,
        category_id=expense.category_id,
        category_name=cat.name if cat else "General",
        category_icon=cat.icon if cat else "tag",
        split_type=expense.split_type or "equal",
        expense_date=expense.expense_date.strftime("%b %d, %Y") if expense.expense_date else "",
        expense_date_iso=expense.expense_date.strftime("%Y-%m-%d") if expense.expense_date else "",
        payment_method=expense.payment_method or "UPI",
        description=expense.description,
        receipt_url=expense.receipt_url,
        splits=splits_list,
        participant_ids=_parse_participant_ids(expense),
        is_overdue=is_overdue,
        hours_pending=hours_pending,
        reminder_stage_sent=reminder_stage_sent,
        approvals_count=len(approved_rows),
        required_approvals=eff_req,
        my_approval=my_row.decision if my_row else None,
        can_approve=can_approve_now,
        approvers=approvers_out,
        created_at=expense.created_at.strftime("%b %d, %Y") if expense.created_at else "",
    )


def get_user_group_membership(db: Session, group_id: int, user_id: int) -> GroupMember:
    """Helper to check if a user is an active member of a group."""
    membership = db.query(GroupMember).filter(
        GroupMember.group_id == group_id,
        GroupMember.user_id == user_id,
        GroupMember.status == "active"
    ).first()
    if not membership:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a member of this group"
        )
    return membership


def calculate_net_balances(db: Session, group_id: int):
    """
    Computes for every active member in the group:
    - total_paid: sum of GroupExpense.amount where paid_by == user.id
    - total_share: sum of GroupExpenseSplit.owed_amount where user_id == user.id
    - settlements_sent: sum of GroupSettlement.amount where payer_id == user.id
    - settlements_received: sum of GroupSettlement.amount where receiver_id == user.id
    - net_balance: (total_paid - total_share) + settlements_sent - settlements_received
    """
    members = db.query(GroupMember).filter(
        GroupMember.group_id == group_id,
        GroupMember.status == "active"
    ).all()

    user_ids = [m.user_id for m in members]
    user_map = {u.id: u for u in db.query(User).filter(User.id.in_(user_ids)).all()}

    # Only CONFIRMED expenses with valid amounts affect group and member balances
    expenses = db.query(GroupExpense).filter(
        GroupExpense.group_id == group_id,
        GroupExpense.status == "confirmed",
        GroupExpense.amount.isnot(None)
    ).all()
    expense_ids = [e.id for e in expenses]

    splits = []
    if expense_ids:
        splits = db.query(GroupExpenseSplit).filter(
            GroupExpenseSplit.group_expense_id.in_(expense_ids)
        ).all()

    # Settlements: ONLY confirmed/approved settlements reflect in settled net balances
    settlements = [
        st for st in db.query(GroupSettlement).filter(GroupSettlement.group_id == group_id).all()
        if (st.status or "recorded").lower() == "confirmed"
    ]

    paid_map = {uid: Decimal("0.00") for uid in user_ids}
    share_map = {uid: Decimal("0.00") for uid in user_ids}
    sent_map = {uid: Decimal("0.00") for uid in user_ids}
    recv_map = {uid: Decimal("0.00") for uid in user_ids}

    for e in expenses:
        if e.paid_by in paid_map:
            paid_map[e.paid_by] += Decimal(str(e.amount))

    for s in splits:
        if s.user_id in share_map:
            share_map[s.user_id] += Decimal(str(s.owed_amount))

    for setl in settlements:
        if setl.payer_id in sent_map:
            sent_map[setl.payer_id] += Decimal(str(setl.amount))
        if setl.receiver_id in recv_map:
            recv_map[setl.receiver_id] += Decimal(str(setl.amount))

    member_balances: List[MemberBalance] = []
    for uid in user_ids:
        u = user_map.get(uid)
        p = paid_map[uid]
        sh = share_map[uid]
        sent = sent_map[uid]
        recv = recv_map[uid]
        net = (p - sh) + sent - recv

        if net > Decimal("0.01"):
            stat = "owed"
        elif net < Decimal("-0.01"):
            stat = "owes"
        else:
            stat = "settled"

        from app.routers.invitations import mask_internal_email
        member_balances.append(
            MemberBalance(
                user_id=uid,
                user_name=u.full_name if u else "Member",
                email=mask_internal_email(u.email, bool(u.is_guest)) if u else "",
                phone=u.phone if u else None,
                total_paid=round(float(p), 2),
                total_share=round(float(sh), 2),
                settlements_sent=round(float(sent), 2),
                settlements_received=round(float(recv), 2),
                net_balance=round(float(net), 2),
                status=stat
            )
        )

    # Simplified Debt Algorithm (Minimizing transaction count)
    debtors = []  # owe money: [uid, name, amount_remaining]
    creditors = []  # owed money: [uid, name, amount_remaining]

    for mb in member_balances:
        if mb.net_balance < -0.01:
            debtors.append({
                "id": mb.user_id,
                "name": mb.user_name,
                "amount": abs(mb.net_balance)
            })
        elif mb.net_balance > 0.01:
            creditors.append({
                "id": mb.user_id,
                "name": mb.user_name,
                "amount": mb.net_balance
            })

    suggested_settlements: List[DebtInstruction] = []
    i, j = 0, 0
    while i < len(debtors) and j < len(creditors):
        debtor = debtors[i]
        creditor = creditors[j]
        settle_amt = min(debtor["amount"], creditor["amount"])

        if settle_amt > 0.01:
            suggested_settlements.append(
                DebtInstruction(
                    from_user_id=debtor["id"],
                    from_user_name=debtor["name"],
                    to_user_id=creditor["id"],
                    to_user_name=creditor["name"],
                    amount=round(settle_amt, 2)
                )
            )

        debtor["amount"] -= settle_amt
        creditor["amount"] -= settle_amt

        if debtor["amount"] <= 0.01:
            i += 1
        if creditor["amount"] <= 0.01:
            j += 1

    total_expense = sum(float(e.amount) for e in expenses)

    return total_expense, member_balances, suggested_settlements


def _normalize_default_split_type(raw: Optional[str]) -> str:
    clean = (raw or "equal").strip().lower()
    if clean in ("equal", "percent", "exact", "parts"):
        return clean
    raise HTTPException(
        status_code=400,
        detail="Unsupported default split type. Allowed: equal, percent, exact, parts.",
    )


def _group_out(
    grp: Group,
    my_role: str,
    member_count: int,
    total_expense: float,
    my_balance: float,
    pending_count: int,
    overdue_count: int,
    created_invitations=None,
) -> GroupOut:
    return GroupOut(
        id=grp.id,
        name=grp.name,
        description=grp.description,
        group_type=grp.group_type,
        image_url=grp.image_url,
        currency=grp.currency,
        required_approvals=int(grp.required_approvals if grp.required_approvals is not None else 1),
        default_split_type=(getattr(grp, "default_split_type", None) or "equal"),
        default_payment_method=(getattr(grp, "default_payment_method", None) or "UPI"),
        created_by=grp.created_by,
        created_at=grp.created_at.strftime("%b %d, %Y") if grp.created_at else "",
        member_count=member_count,
        my_role=my_role,
        total_expense=total_expense,
        my_balance=my_balance,
        pending_count=pending_count,
        overdue_count=overdue_count,
        created_invitations=created_invitations,
    )


# -------------------------------------------------------------
# GROUPS CRUD
# -------------------------------------------------------------

@router.post("", response_model=GroupOut)
def create_group(
    group_in: GroupCreate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if current_user.is_guest:
        raise HTTPException(
            status_code=403,
            detail="Guest users can participate in invited groups. Register a full account to create new groups."
        )

    from app.routers.invitations import get_frontend_base_url, create_targeted_invitation

    req_appr = max(0, min(50, int(group_in.required_approvals if group_in.required_approvals is not None else 1)))
    def_split = _normalize_default_split_type(group_in.default_split_type)
    def_pm = _normalize_payment_method(group_in.default_payment_method, default="UPI")

    # 1. Create Group
    new_group = Group(
        name=group_in.name.strip(),
        description=group_in.description.strip() if group_in.description else None,
        group_type=group_in.group_type or "Friends",
        image_url=group_in.image_url,
        currency=group_in.currency or "₹",
        required_approvals=req_appr,
        default_split_type=def_split,
        default_payment_method=def_pm,
        created_by=current_user.id
    )
    db.add(new_group)
    db.commit()
    db.refresh(new_group)

    # 2. Add creator as Admin
    admin_member = GroupMember(
        group_id=new_group.id,
        user_id=current_user.id,
        role="admin",
        status="active"
    )
    db.add(admin_member)
    log_user_activity(
        db,
        current_user.id,
        "group_created",
        f"Created group '{new_group.name}'",
        entity_type="group",
        entity_id=new_group.id,
    )
    db.commit()

    # 3. Handle initial friends / contacts to invite (supports name-only guest invites like 'Chhotu', email, or phone)
    created_invites = []
    if group_in.contacts_to_invite:
        base_url = get_frontend_base_url(request)
        for contact in group_in.contacts_to_invite:
            has_name = bool(contact.name and contact.name.strip())
            has_email = bool(contact.email and contact.email.strip())
            has_phone = bool(contact.phone and contact.phone.strip())
            if not (has_name or has_email or has_phone):
                continue

            inv_out = create_targeted_invitation(
                db=db,
                group=new_group,
                inviter=current_user,
                base_url=base_url,
                name=contact.name,
                email=contact.email,
                phone=contact.phone,
            )
            if inv_out:
                created_invites.append(inv_out.model_dump())

    return _group_out(
        new_group,
        my_role="admin",
        member_count=1,
        total_expense=0.0,
        my_balance=0.0,
        pending_count=0,
        overdue_count=0,
        created_invitations=created_invites,
    )


@router.get("", response_model=List[GroupOut])
def get_my_groups(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    memberships = db.query(GroupMember).filter(
        GroupMember.user_id == current_user.id,
        GroupMember.status == "active"
    ).all()

    if not memberships:
        return []

    group_ids = [m.group_id for m in memberships]
    groups = db.query(Group).filter(Group.id.in_(group_ids)).all()
    group_map = {g.id: g for g in groups}

    results = []
    for m in memberships:
        grp = group_map.get(m.group_id)
        if not grp:
            continue

        tot_exp, balances, _ = calculate_net_balances(db, grp.id)
        my_bal = next((b.net_balance for b in balances if b.user_id == current_user.id), 0.0)
        pending_exps = db.query(GroupExpense).filter(
            GroupExpense.group_id == grp.id,
            GroupExpense.status.in_(["pending_amount", "pending_approval"])
        ).all()
        overdue_cnt = sum(1 for pe in pending_exps if _pending_meta(pe)[0])

        results.append(
            _group_out(
                grp,
                my_role=m.role,
                member_count=len(balances),
                total_expense=tot_exp,
                my_balance=my_bal,
                pending_count=len(pending_exps),
                overdue_count=overdue_cnt,
            )
        )
    return results


@router.get("/pending/summary", response_model=PendingExpensesSummaryOut)
def get_pending_expenses_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Returns pending expense counts & overdue status across all groups the user belongs to."""
    memberships = db.query(GroupMember).filter(
        GroupMember.user_id == current_user.id,
        GroupMember.status == "active"
    ).all()
    if not memberships:
        return PendingExpensesSummaryOut(
            total_pending=0,
            overdue_count=0,
            awaiting_confirmation_count=0,
            groups_with_pending=[]
        )

    role_map = {m.group_id: m.role for m in memberships}
    group_ids = list(role_map.keys())
    groups = {g.id: g for g in db.query(Group).filter(Group.id.in_(group_ids)).all()}

    pending_exps = db.query(GroupExpense).filter(
        GroupExpense.group_id.in_(group_ids),
        GroupExpense.status.in_(["pending_amount", "pending_approval"])
    ).all()

    overdue_total = 0
    awaiting_my_confirm = 0
    per_group = {}
    for pe in pending_exps:
        is_ov, _ = _pending_meta(pe)
        if is_ov:
            overdue_total += 1
        reporter_id = pe.reported_by or pe.paid_by
        if reporter_id == current_user.id or role_map.get(pe.group_id) == "admin":
            awaiting_my_confirm += 1
        entry = per_group.setdefault(
            pe.group_id,
            {
                "group_id": pe.group_id,
                "group_name": groups[pe.group_id].name if pe.group_id in groups else "Group",
                "pending_count": 0,
                "overdue_count": 0,
            },
        )
        entry["pending_count"] += 1
        if is_ov:
            entry["overdue_count"] += 1

    return PendingExpensesSummaryOut(
        total_pending=len(pending_exps),
        overdue_count=overdue_total,
        awaiting_confirmation_count=awaiting_my_confirm,
        groups_with_pending=list(per_group.values()),
    )


@router.get("/{group_id}", response_model=GroupOut)
def get_group_details(
    group_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    membership = get_user_group_membership(db, group_id, current_user.id)
    grp = db.query(Group).filter(Group.id == group_id).first()
    if not grp:
        raise HTTPException(status_code=404, detail="Group not found")

    tot_exp, balances, _ = calculate_net_balances(db, grp.id)
    my_bal = next((b.net_balance for b in balances if b.user_id == current_user.id), 0.0)
    pending_exps = db.query(GroupExpense).filter(
        GroupExpense.group_id == grp.id,
        GroupExpense.status.in_(["pending_amount", "pending_approval"])
    ).all()
    overdue_cnt = sum(1 for pe in pending_exps if _pending_meta(pe)[0])

    return _group_out(
        grp,
        my_role=membership.role,
        member_count=len(balances),
        total_expense=tot_exp,
        my_balance=my_bal,
        pending_count=len(pending_exps),
        overdue_count=overdue_cnt,
    )


@router.put("/{group_id}", response_model=GroupOut)
def update_group(
    group_id: int,
    group_in: GroupUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    membership = get_user_group_membership(db, group_id, current_user.id)
    if membership.role != "admin":
        raise HTTPException(status_code=403, detail="Only group admins can update group details")

    grp = db.query(Group).filter(Group.id == group_id).first()
    if not grp:
        raise HTTPException(status_code=404, detail="Group not found")

    if group_in.name is not None:
        clean_name = group_in.name.strip()
        if not clean_name:
            raise HTTPException(status_code=400, detail="Group name cannot be empty")
        grp.name = clean_name
    if group_in.description is not None:
        grp.description = group_in.description.strip() or None
    if group_in.group_type is not None:
        grp.group_type = group_in.group_type.strip() or "Friends"
    if group_in.image_url is not None:
        grp.image_url = group_in.image_url
    if group_in.currency is not None:
        grp.currency = group_in.currency
    if group_in.required_approvals is not None:
        grp.required_approvals = max(0, min(50, int(group_in.required_approvals)))
    if group_in.default_split_type is not None:
        grp.default_split_type = _normalize_default_split_type(group_in.default_split_type)
    if group_in.default_payment_method is not None:
        grp.default_payment_method = _normalize_payment_method(group_in.default_payment_method, default="UPI")

    db.commit()
    db.refresh(grp)

    tot_exp, balances, _ = calculate_net_balances(db, grp.id)
    my_bal = next((b.net_balance for b in balances if b.user_id == current_user.id), 0.0)
    pending_exps = db.query(GroupExpense).filter(
        GroupExpense.group_id == grp.id,
        GroupExpense.status.in_(["pending_amount", "pending_approval"])
    ).all()
    overdue_cnt = sum(1 for pe in pending_exps if _pending_meta(pe)[0])

    return _group_out(
        grp,
        my_role=membership.role,
        member_count=len(balances),
        total_expense=tot_exp,
        my_balance=my_bal,
        pending_count=len(pending_exps),
        overdue_count=overdue_cnt,
    )


@router.delete("/{group_id}")
def delete_group(
    group_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    membership = get_user_group_membership(db, group_id, current_user.id)
    if membership.role != "admin":
        raise HTTPException(status_code=403, detail="Only group admins can delete this group")

    grp = db.query(Group).filter(Group.id == group_id).first()
    if not grp:
        raise HTTPException(status_code=404, detail="Group not found")

    db.delete(grp)
    db.commit()
    return {"message": f"Group '{grp.name}' deleted successfully"}


# -------------------------------------------------------------
# MEMBERS MANAGEMENT
# -------------------------------------------------------------

@router.get("/{group_id}/members", response_model=List[GroupMemberOut])
def get_group_members(
    group_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    get_user_group_membership(db, group_id, current_user.id)

    members = db.query(GroupMember).filter(
        GroupMember.group_id == group_id,
        GroupMember.status == "active"
    ).all()

    user_ids = [m.user_id for m in members]
    users = db.query(User).filter(User.id.in_(user_ids)).all()
    user_map = {u.id: u for u in users}

    from app.routers.invitations import mask_internal_email

    results = []
    for m in members:
        u = user_map.get(m.user_id)
        is_g = bool(u.is_guest) if u else False
        results.append(
            GroupMemberOut(
                id=m.id,
                user_id=m.user_id,
                full_name=u.full_name if u else "User",
                email=mask_internal_email(u.email, is_g) if u else "",
                phone=u.phone if u else None,
                role=m.role,
                is_guest=is_g,
                status=m.status,
                joined_at=m.joined_at.strftime("%b %d, %Y")
            )
        )
    return results


@router.delete("/{group_id}/members/{target_user_id}")
def remove_group_member(
    group_id: int,
    target_user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    my_membership = get_user_group_membership(db, group_id, current_user.id)

    target_membership = db.query(GroupMember).filter(
        GroupMember.group_id == group_id,
        GroupMember.user_id == target_user_id,
        GroupMember.status == "active"
    ).first()

    if not target_membership:
        raise HTTPException(status_code=404, detail="Member not found in group")

    # Only admin can remove others, or user can remove (leave) themselves
    if current_user.id != target_user_id and my_membership.role != "admin":
        raise HTTPException(status_code=403, detail="Only admins can remove other members")

    # If admin is leaving, ensure there's at least another admin or member
    if target_membership.role == "admin":
        other_admins = db.query(GroupMember).filter(
            GroupMember.group_id == group_id,
            GroupMember.role == "admin",
            GroupMember.status == "active",
            GroupMember.user_id != target_user_id
        ).count()
        if other_admins == 0:
            # Promote the next member if one exists
            next_member = db.query(GroupMember).filter(
                GroupMember.group_id == group_id,
                GroupMember.status == "active",
                GroupMember.user_id != target_user_id
            ).first()
            if next_member:
                next_member.role = "admin"

    target_membership.status = "left"
    target_u = db.query(User).filter(User.id == target_user_id).first()
    t_name = target_u.full_name if target_u else f"User #{target_user_id}"
    log_user_activity(
        db,
        current_user.id,
        "group_member_removed",
        f"Removed {t_name} from group #{group_id}" if current_user.id != target_user_id else f"Left group #{group_id}",
        entity_type="group",
        entity_id=group_id,
    )
    db.commit()
    return {"message": "Member removed from group"}


# -------------------------------------------------------------
# GROUP DASHBOARD & ANALYTICS
# -------------------------------------------------------------

@router.get("/{group_id}/dashboard", response_model=GroupDashboardResponse)
def get_group_dashboard(
    group_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    get_user_group_membership(db, group_id, current_user.id)
    grp = db.query(Group).filter(Group.id == group_id).first()
    if not grp:
        raise HTTPException(status_code=404, detail="Group not found")

    total_expense, balances, _ = calculate_net_balances(db, group_id)

    # Current month CONFIRMED expenses only
    today = datetime.date.today()
    month_start = datetime.date(today.year, today.month, 1)
    month_expenses = db.query(func.coalesce(func.sum(GroupExpense.amount), 0)).filter(
        GroupExpense.group_id == group_id,
        GroupExpense.status == "confirmed",
        GroupExpense.amount.isnot(None),
        GroupExpense.expense_date >= month_start
    ).scalar()

    # My stats
    my_balance_info = next((b for b in balances if b.user_id == current_user.id), None)
    my_total_paid = my_balance_info.total_paid if my_balance_info else 0.0
    my_total_share = my_balance_info.total_share if my_balance_info else 0.0
    my_net_balance = my_balance_info.net_balance if my_balance_info else 0.0

    # Category breakdown (confirmed expenses only)
    expenses = db.query(GroupExpense).filter(
        GroupExpense.group_id == group_id,
        GroupExpense.status == "confirmed",
        GroupExpense.amount.isnot(None)
    ).all()
    cat_ids = list(set([e.category_id for e in expenses if e.category_id]))
    cats = db.query(ExpenseCategory).filter(ExpenseCategory.id.in_(cat_ids)).all() if cat_ids else []
    cat_map = {c.id: c for c in cats}

    cat_totals = {}
    for e in expenses:
        cat_name = cat_map[e.category_id].name if e.category_id in cat_map else "General"
        cat_color = cat_map[e.category_id].color if e.category_id in cat_map else "#7557E8"
        cat_icon = cat_map[e.category_id].icon if e.category_id in cat_map else "💳"
        if cat_name not in cat_totals:
            cat_totals[cat_name] = {"name": cat_name, "value": 0.0, "color": cat_color, "icon": cat_icon}
        cat_totals[cat_name]["value"] += float(e.amount)

    category_breakdown = list(cat_totals.values())
    if not category_breakdown:
        category_breakdown = [{"name": "No Expenses Yet", "value": 0, "color": "#22B8A0", "icon": "🎉"}]

    # Member summaries for chart
    member_summaries = []
    for b in balances:
        member_summaries.append({
            "name": b.user_name,
            "paid": b.total_paid,
            "share": b.total_share,
            "net": b.net_balance,
            "status": b.status
        })

    # Recent 5 confirmed expenses
    recent_exp_objs = db.query(GroupExpense).filter(
        GroupExpense.group_id == group_id,
        GroupExpense.status == "confirmed",
        GroupExpense.amount.isnot(None)
    ).order_by(GroupExpense.expense_date.desc(), GroupExpense.id.desc()).limit(5).all()

    user_map = {u.id: u for u in db.query(User).all()}
    recent_expenses = []
    for r in recent_exp_objs:
        payer = user_map.get(r.paid_by)
        cat = cat_map.get(r.category_id)
        recent_expenses.append({
            "id": r.id,
            "title": r.title,
            "amount": float(r.amount),
            "payer_name": payer.full_name if payer else "Member",
            "date": r.expense_date.strftime("%b %d, %Y"),
            "category": cat.name if cat else "General",
            "icon": cat.icon if cat else "💳",
            "payment_method": r.payment_method
        })

    # Pending inbox & pending_amount expenses counts
    pending_inbox = db.query(GroupInbox).filter(
        GroupInbox.group_id == group_id,
        GroupInbox.status == "pending"
    ).count()
    pending_amount_rows = db.query(GroupExpense).filter(
        GroupExpense.group_id == group_id,
        GroupExpense.status == "pending_amount"
    ).all()
    overdue_expenses_cnt = sum(1 for pe in pending_amount_rows if _pending_meta(pe)[0])

    return GroupDashboardResponse(
        group_id=grp.id,
        group_name=grp.name,
        group_type=grp.group_type,
        description=grp.description,
        currency=grp.currency,
        total_expenses=round(total_expense, 2),
        this_month_expenses=round(float(month_expenses), 2),
        member_count=len(balances),
        my_total_paid=round(my_total_paid, 2),
        my_total_share=round(my_total_share, 2),
        my_net_balance=round(my_net_balance, 2),
        pending_inbox_count=pending_inbox,
        pending_expenses_count=len(pending_amount_rows),
        overdue_expenses_count=overdue_expenses_cnt,
        category_breakdown=category_breakdown,
        member_summaries=member_summaries,
        recent_expenses=recent_expenses
    )


# -------------------------------------------------------------
# GROUP EXPENSES & SPLIT SYSTEM
# -------------------------------------------------------------

@router.get("/{group_id}/expenses", response_model=List[GroupExpenseOut])
def get_group_expenses(
    group_id: int,
    status_filter: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    get_user_group_membership(db, group_id, current_user.id)

    grp = db.query(Group).filter(Group.id == group_id).first()
    active_cnt = db.query(GroupMember).filter(GroupMember.group_id == group_id, GroupMember.status == "active").count()
    req_cfg = int(grp.required_approvals if (grp and grp.required_approvals is not None) else 1)

    q = db.query(GroupExpense).filter(GroupExpense.group_id == group_id)
    if status_filter:
        q = q.filter(GroupExpense.status == status_filter)
    else:
        q = q.filter(GroupExpense.status.in_(["pending_amount", "pending_approval", "confirmed"]))

    expenses = q.order_by(GroupExpense.expense_date.desc(), GroupExpense.id.desc()).all()
    if not expenses:
        return []

    expense_ids = [e.id for e in expenses]
    splits = db.query(GroupExpenseSplit).filter(GroupExpenseSplit.group_expense_id.in_(expense_ids)).all()
    approvals_rows = db.query(GroupExpenseApproval).filter(GroupExpenseApproval.group_expense_id.in_(expense_ids)).all()
    sent_reminders = db.query(GroupExpenseReminder).filter(
        GroupExpenseReminder.group_expense_id.in_(expense_ids),
        GroupExpenseReminder.status == "sent"
    ).all()

    user_map = {u.id: u for u in db.query(User).all()}
    cat_map = {c.id: c for c in db.query(ExpenseCategory).all()}

    approvals_by_exp = {}
    for ap in approvals_rows:
        approvals_by_exp.setdefault(ap.group_expense_id, []).append(ap)

    max_stage_map = {}
    for rem in sent_reminders:
        cur = max_stage_map.get(rem.group_expense_id, 0)
        if rem.reminder_stage > cur:
            max_stage_map[rem.group_expense_id] = rem.reminder_stage

    splits_by_exp = {}
    for s in splits:
        u = user_map.get(s.user_id)
        splits_by_exp.setdefault(s.group_expense_id, []).append(
            GroupExpenseSplitOut(
                id=s.id,
                user_id=s.user_id,
                user_name=u.full_name if u else "User",
                owed_amount=float(s.owed_amount),
                percentage=float(s.percentage) if s.percentage else None,
                is_settled=s.is_settled
            )
        )

    return [
        _build_group_expense_out(
            e,
            user_map,
            cat_map,
            splits_by_exp.get(e.id, []),
            max_stage_map.get(e.id, 0),
            approvals_list=approvals_by_exp.get(e.id, []),
            required_approvals_cfg=req_cfg,
            active_member_count=active_cnt,
            current_user_id=current_user.id,
        )
        for e in expenses
    ]


@router.post("/{group_id}/expenses", response_model=GroupExpenseOut)
def add_group_expense(
    group_id: int,
    expense_in: GroupExpenseCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key"),
):
    get_user_group_membership(db, group_id, current_user.id)

    idem_key = (idempotency_key or expense_in.client_request_id or "").strip()
    if idem_key:
        cached = get_cached_idempotent_response(db, current_user.id, "group", idem_key)
        if cached:
            return GroupExpenseOut(**cached)

    is_pending = bool(expense_in.is_pending_amount) or (expense_in.amount is None)
    total_amount = Decimal(str(expense_in.amount)) if expense_in.amount is not None else None
    if not is_pending:
        if total_amount is None or total_amount <= 0:
            raise HTTPException(status_code=400, detail="Expense amount must be greater than 0")

    # Determine payer
    payer_id = expense_in.paid_by if expense_in.paid_by else current_user.id
    payer_membership = db.query(GroupMember).filter(
        GroupMember.group_id == group_id,
        GroupMember.user_id == payer_id,
        GroupMember.status == "active"
    ).first()
    if not payer_membership:
        raise HTTPException(status_code=400, detail="The selected payer is not an active group member")

    # Resolve category
    category_id = expense_in.category_id
    if not category_id and expense_in.category_name:
        cat = db.query(ExpenseCategory).filter(ExpenseCategory.name == expense_in.category_name).first()
        if cat:
            category_id = cat.id

    # Parse date
    exp_date = datetime.date.today()
    if expense_in.expense_date:
        try:
            exp_date = datetime.datetime.strptime(expense_in.expense_date, "%Y-%m-%d").date()
        except Exception:
            pass

    now_utc = datetime.datetime.utcnow()
    req_split_type = expense_in.split_type or "equal"
    grp_obj = db.query(Group).filter(Group.id == group_id).first()
    active_members_all = db.query(GroupMember).filter(
        GroupMember.group_id == group_id,
        GroupMember.status == "active"
    ).all()
    active_cnt = len(active_members_all)
    req_cfg = int(grp_obj.required_approvals if (grp_obj and grp_obj.required_approvals is not None) else 1)
    needed_approvals = _effective_required_approvals(grp_obj, active_cnt)

    try:
        if is_pending:
            all_members = db.query(GroupMember).filter(
                GroupMember.group_id == group_id,
                GroupMember.status == "active"
            ).all()
            valid_ids = {m.user_id for m in all_members}
            intended_parts = [
                p for p in (expense_in.participant_ids or list(valid_ids)) if p in valid_ids
            ] or list(valid_ids)

            clean_pm_pending = _normalize_payment_method(expense_in.payment_method, default="Cash")
            new_expense = GroupExpense(
                group_id=group_id,
                paid_by=payer_id,
                reported_by=current_user.id,
                category_id=category_id,
                title=expense_in.title.strip(),
                amount=None,
                status="pending_amount",
                split_type=req_split_type,
                expense_date=exp_date,
                payment_method=clean_pm_pending,
                description=expense_in.description,
                receipt_url=expense_in.receipt_url or None,
                participant_ids_json=json.dumps({"participant_ids": intended_parts}),
                reported_at=now_utc,
            )
            db.add(new_expense)
            db.flush()
            link_attachment_record(db, expense_in.receipt_url, "group_expense", new_expense.id, owner_user_id=current_user.id)

            # Schedule 24h, 48h, and 72h (reporter + admin) automatic reminders in MySQL
            schedule_pending_expense_reminders(db, new_expense, base_time=now_utc)
            log_user_activity(
                db, current_user.id, "pending_expense_created",
                f"Reported pending group expense '{new_expense.title}' ({new_expense.payment_method})",
                entity_type="group_expense", entity_id=new_expense.id,
            )
            db.commit()
            db.refresh(new_expense)
            split_objects = []
        else:
            clean_pm_conf = _normalize_payment_method(expense_in.payment_method, default="UPI")
            initial_status = "pending_approval" if needed_approvals > 0 else "confirmed"
            new_expense = GroupExpense(
                group_id=group_id,
                paid_by=payer_id,
                reported_by=current_user.id,
                confirmed_by=None if initial_status == "pending_approval" else current_user.id,
                confirmed_at=None if initial_status == "pending_approval" else now_utc,
                reported_at=now_utc,
                category_id=category_id,
                title=expense_in.title.strip(),
                amount=total_amount,
                status=initial_status,
                split_type=req_split_type,
                expense_date=exp_date,
                payment_method=clean_pm_conf,
                description=expense_in.description,
                receipt_url=expense_in.receipt_url or None
            )
            db.add(new_expense)
            db.flush()
            link_attachment_record(db, expense_in.receipt_url, "group_expense", new_expense.id, owner_user_id=current_user.id)

            split_objects = _build_splits_for_expense(
                db=db,
                group_id=group_id,
                expense_id=new_expense.id,
                payer_id=payer_id,
                total_amount=total_amount,
                req_split_type=req_split_type,
                participant_ids_in=expense_in.participant_ids,
                splits_in=expense_in.splits,
            )
            log_user_activity(
                db, current_user.id,
                "group_expense_submitted" if initial_status == "pending_approval" else "group_expense_created",
                f"{'Submitted for approval' if initial_status == 'pending_approval' else 'Added'} group expense '{new_expense.title}' (₹{float(total_amount):,.2f})",
                entity_type="group_expense", entity_id=new_expense.id,
            )
            db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to record group expense: {str(e)}")

    grp = grp_obj or db.query(Group).filter(Group.id == group_id).first()
    payer_user = db.query(User).filter(User.id == payer_id).first()
    submitter_name = current_user.full_name or (payer_user.full_name if payer_user else "Someone")

    if not is_pending:
        if new_expense.status == "pending_approval":
            for m in active_members_all:
                if m.user_id != current_user.id:
                    create_notification_if_enabled(
                        db=db,
                        user_id=m.user_id,
                        title=f"Approval needed in {grp.name if grp else 'Group'}",
                        message=f"{submitter_name} added '{new_expense.title}' (₹{float(total_amount):,.2f}). Needs {needed_approvals} approval(s) before balances update.",
                        notif_type="approval_needed",
                        action_url=f"/groups/{group_id}?expense_id={new_expense.id}",
                        pref_field="group_updates",
                        dedupe_key=f"grp_exp_approval_req:{new_expense.id}:{m.user_id}",
                    )
        else:
            for s in split_objects:
                if s.user_id != current_user.id:
                    create_notification_if_enabled(
                        db=db,
                        user_id=s.user_id,
                        title=f"New Expense in {grp.name if grp else 'Group'}",
                        message=f"{payer_user.full_name if payer_user else 'Someone'} added '{new_expense.title}' (₹{float(total_amount)}). Your share: ₹{float(s.owed_amount)}.",
                        notif_type="expense_added",
                        action_url=f"/groups/{group_id}?expense_id={new_expense.id}",
                        pref_field="group_updates",
                        dedupe_key=f"grp_exp:{new_expense.id}:{s.user_id}",
                    )
        db.commit()

    user_map = {u.id: u for u in db.query(User).all()}
    cat_map = {c.id: c for c in db.query(ExpenseCategory).all()}

    splits_out = [
        GroupExpenseSplitOut(
            id=s.id,
            user_id=s.user_id,
            user_name=user_map[s.user_id].full_name if s.user_id in user_map else "User",
            owed_amount=float(s.owed_amount),
            percentage=float(s.percentage) if s.percentage else None,
            is_settled=s.is_settled
        )
        for s in split_objects
    ]

    out_obj = _build_group_expense_out(
        new_expense,
        user_map,
        cat_map,
        splits_out,
        0,
        approvals_list=[],
        required_approvals_cfg=req_cfg,
        active_member_count=active_cnt,
        current_user_id=current_user.id,
    )
    if idem_key:
        save_idempotent_response(db, current_user.id, "group", idem_key, new_expense.id, out_obj.model_dump(), group_id=group_id)
    return out_obj


@router.post("/{group_id}/expenses/{expense_id}/confirm", response_model=GroupExpenseOut)
def confirm_pending_group_expense(
    group_id: int,
    expense_id: int,
    confirm_in: GroupExpenseConfirmRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Confirms a pending_amount expense with the exact amount, generates splits, and cancels pending reminders."""
    membership = get_user_group_membership(db, group_id, current_user.id)

    expense = db.query(GroupExpense).filter(
        GroupExpense.id == expense_id,
        GroupExpense.group_id == group_id
    ).first()
    if not expense:
        raise HTTPException(status_code=404, detail="Pending expense not found")

    reporter_id = expense.reported_by or expense.paid_by
    if current_user.id != reporter_id and membership.role != "admin":
        raise HTTPException(
            status_code=403,
            detail="Only the original reporter or a group admin can confirm this pending expense"
        )

    if expense.status != "pending_amount":
        raise HTTPException(
            status_code=400,
            detail=f"This expense is already '{expense.status}' and cannot be confirmed again."
        )

    total_amount = Decimal(str(confirm_in.amount))
    if total_amount <= 0:
        raise HTTPException(status_code=400, detail="Confirmed amount must be greater than 0")

    now_utc = datetime.datetime.utcnow()
    grp_obj = db.query(Group).filter(Group.id == group_id).first()
    active_members_all = db.query(GroupMember).filter(
        GroupMember.group_id == group_id,
        GroupMember.status == "active"
    ).all()
    active_cnt = len(active_members_all)
    req_cfg = int(grp_obj.required_approvals if (grp_obj and grp_obj.required_approvals is not None) else 1)
    needed_approvals = _effective_required_approvals(grp_obj, active_cnt)
    confirmer_is_submitter = current_user.id == reporter_id
    auto_credit_approval = 1 if (needed_approvals > 0 and not confirmer_is_submitter) else 0
    next_status = "pending_approval" if (needed_approvals > auto_credit_approval) else "confirmed"

    try:
        # Atomic status transition prevents duplicate concurrent confirmations / duplicate balance updates
        claimed = (
            db.query(GroupExpense)
            .filter(
                GroupExpense.id == expense_id,
                GroupExpense.group_id == group_id,
                GroupExpense.status == "pending_amount",
            )
            .update(
                {
                    "status": next_status,
                    "confirmed_by": current_user.id if next_status == "confirmed" else None,
                    "confirmed_at": now_utc if next_status == "confirmed" else None,
                },
                synchronize_session=False,
            )
        )
        if claimed == 0:
            db.rollback()
            raise HTTPException(status_code=400, detail="Expense was already confirmed or cancelled.")

        if auto_credit_approval == 1:
            db.add(
                GroupExpenseApproval(
                    group_id=group_id,
                    group_expense_id=expense.id,
                    user_id=current_user.id,
                    decision="approved",
                )
            )

        db.refresh(expense)

        existing_splits = db.query(GroupExpenseSplit).filter(
            GroupExpenseSplit.group_expense_id == expense.id
        ).count()
        if existing_splits > 0:
            db.rollback()
            raise HTTPException(status_code=400, detail="Splits already exist for this expense.")

        # Apply optional detail edits
        if confirm_in.title is not None and confirm_in.title.strip():
            expense.title = confirm_in.title.strip()
        if confirm_in.paid_by is not None:
            payer_mem = db.query(GroupMember).filter(
                GroupMember.group_id == group_id,
                GroupMember.user_id == confirm_in.paid_by,
                GroupMember.status == "active"
            ).first()
            if not payer_mem:
                raise HTTPException(status_code=400, detail="Selected payer is not an active group member")
            expense.paid_by = confirm_in.paid_by
        if confirm_in.category_id is not None:
            expense.category_id = confirm_in.category_id
        elif confirm_in.category_name:
            cat = db.query(ExpenseCategory).filter(ExpenseCategory.name == confirm_in.category_name).first()
            if cat:
                expense.category_id = cat.id
        if confirm_in.expense_date:
            try:
                expense.expense_date = datetime.datetime.strptime(confirm_in.expense_date, "%Y-%m-%d").date()
            except Exception:
                pass
        if confirm_in.payment_method:
            expense.payment_method = _normalize_payment_method(confirm_in.payment_method, default=expense.payment_method or "UPI")
        if confirm_in.description is not None:
            expense.description = confirm_in.description
        old_conf_receipt = expense.receipt_url
        if confirm_in.receipt_url is not None:
            new_conf_receipt = confirm_in.receipt_url.strip() or None
            if new_conf_receipt and new_conf_receipt != old_conf_receipt:
                link_attachment_record(db, new_conf_receipt, "group_expense", expense.id, owner_user_id=current_user.id)
            expense.receipt_url = new_conf_receipt
            if old_conf_receipt and old_conf_receipt != new_conf_receipt:
                db.flush()
                delete_attachment_if_unreferenced(db, old_conf_receipt)

        req_split_type = confirm_in.split_type or expense.split_type or "equal"
        expense.split_type = req_split_type
        expense.amount = total_amount

        participant_ids = confirm_in.participant_ids
        if participant_ids is None and req_split_type == "equal":
            stored_ids = _parse_participant_ids(expense)
            if stored_ids:
                participant_ids = stored_ids

        split_objects = _build_splits_for_expense(
            db=db,
            group_id=group_id,
            expense_id=expense.id,
            payer_id=expense.paid_by,
            total_amount=total_amount,
            req_split_type=req_split_type,
            participant_ids_in=participant_ids,
            splits_in=confirm_in.splits,
        )

        # Immediately stop all scheduled pending reminders
        cancel_pending_expense_reminders(db, expense.id, now=now_utc)
        log_user_activity(
            db, current_user.id, "pending_expense_confirmed",
            f"Confirmed pending expense '{expense.title}' (₹{float(total_amount):,.2f})",
            entity_type="group_expense", entity_id=expense.id,
        )
        db.commit()
        db.refresh(expense)
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to confirm pending expense: {str(e)}")

    # Notify members about the confirmed / awaiting-approval shared expense
    grp = grp_obj or db.query(Group).filter(Group.id == group_id).first()
    payer_user = db.query(User).filter(User.id == expense.paid_by).first()
    if expense.status == "pending_approval":
        for m in active_members_all:
            if m.user_id != reporter_id and m.user_id != current_user.id:
                create_notification_if_enabled(
                    db=db,
                    user_id=m.user_id,
                    title=f"Approval needed in {grp.name if grp else 'Group'}",
                    message=f"'{expense.title}' amount updated to ₹{float(total_amount):,.2f}. Needs approval before balances update.",
                    notif_type="approval_needed",
                    action_url=f"/groups/{group_id}?expense_id={expense.id}",
                    pref_field="group_updates",
                    dedupe_key=f"grp_exp_approval_req:{expense.id}:{m.user_id}",
                )
    else:
        for s in split_objects:
            if s.user_id != current_user.id:
                create_notification_if_enabled(
                    db=db,
                    user_id=s.user_id,
                    title=f"Confirmed Expense in {grp.name if grp else 'Group'}",
                    message=f"'{expense.title}' was confirmed for ₹{float(total_amount):.2f} (paid by {payer_user.full_name if payer_user else 'Member'}). Your share: ₹{float(s.owed_amount):.2f}.",
                    notif_type="expense_added",
                    action_url=f"/groups/{group_id}?expense_id={expense.id}",
                    pref_field="group_updates",
                    dedupe_key=f"grp_exp_confirm:{expense.id}:{s.user_id}",
                )
    db.commit()

    user_map = {u.id: u for u in db.query(User).all()}
    cat_map = {c.id: c for c in db.query(ExpenseCategory).all()}
    ap_rows = db.query(GroupExpenseApproval).filter(GroupExpenseApproval.group_expense_id == expense.id).all()
    splits_out = [
        GroupExpenseSplitOut(
            id=s.id,
            user_id=s.user_id,
            user_name=user_map[s.user_id].full_name if s.user_id in user_map else "User",
            owed_amount=float(s.owed_amount),
            percentage=float(s.percentage) if s.percentage else None,
            is_settled=s.is_settled
        )
        for s in split_objects
    ]
    return _build_group_expense_out(
        expense,
        user_map,
        cat_map,
        splits_out,
        0,
        approvals_list=ap_rows,
        required_approvals_cfg=req_cfg,
        active_member_count=active_cnt,
        current_user_id=current_user.id,
    )


@router.post("/{group_id}/expenses/{expense_id}/approve", response_model=GroupExpenseOut)
def approve_group_expense(
    group_id: int,
    expense_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Records a member's approval for a pending_approval expense; confirms & updates balances once threshold is met."""
    get_user_group_membership(db, group_id, current_user.id)
    grp = db.query(Group).filter(Group.id == group_id).first()
    if not grp:
        raise HTTPException(status_code=404, detail="Group not found")

    expense = db.query(GroupExpense).filter(
        GroupExpense.id == expense_id,
        GroupExpense.group_id == group_id,
    ).first()
    if not expense:
        raise HTTPException(status_code=404, detail="Expense not found")

    if (expense.status or "") not in ("pending_approval", "confirmed"):
        raise HTTPException(status_code=400, detail=f"Cannot approve an expense with status '{expense.status}'.")

    submitter_id = expense.reported_by or expense.paid_by
    if current_user.id == submitter_id:
        raise HTTPException(
            status_code=403,
            detail="You cannot approve your own added expense. Another group member must approve it.",
        )

    active_members = db.query(GroupMember).filter(
        GroupMember.group_id == group_id,
        GroupMember.status == "active",
    ).all()
    active_cnt = len(active_members)
    req_cfg = int(grp.required_approvals if grp.required_approvals is not None else 1)
    needed = max(1, _effective_required_approvals(grp, active_cnt))
    now_utc = datetime.datetime.utcnow()

    existing = db.query(GroupExpenseApproval).filter(
        GroupExpenseApproval.group_expense_id == expense.id,
        GroupExpenseApproval.user_id == current_user.id,
    ).first()
    if existing:
        existing.decision = "approved"
        existing.updated_at = now_utc
    else:
        db.add(
            GroupExpenseApproval(
                group_id=group_id,
                group_expense_id=expense.id,
                user_id=current_user.id,
                decision="approved",
            )
        )
    db.flush()

    approved_count = db.query(GroupExpenseApproval).filter(
        GroupExpenseApproval.group_expense_id == expense.id,
        GroupExpenseApproval.decision == "approved",
        GroupExpenseApproval.user_id != submitter_id,
    ).count()

    newly_confirmed = False
    if expense.status == "pending_approval" and approved_count >= needed:
        updated = (
            db.query(GroupExpense)
            .filter(
                GroupExpense.id == expense.id,
                GroupExpense.status == "pending_approval",
            )
            .update(
                {
                    "status": "confirmed",
                    "confirmed_by": current_user.id,
                    "confirmed_at": now_utc,
                },
                synchronize_session=False,
            )
        )
        newly_confirmed = updated > 0
        db.refresh(expense)

    log_user_activity(
        db,
        current_user.id,
        "group_expense_approved",
        f"Approved '{expense.title}' in '{grp.name}' ({approved_count}/{needed})",
        entity_type="group_expense",
        entity_id=expense.id,
    )

    if newly_confirmed:
        for m in active_members:
            if m.user_id != current_user.id:
                create_notification_if_enabled(
                    db=db,
                    user_id=m.user_id,
                    title=f"Expense Approved in {grp.name}",
                    message=f"{current_user.full_name} approved '{expense.title}' (₹{float(expense.amount or 0):,.2f}). Group balances are now updated.",
                    notif_type="expense_approved",
                    action_url=f"/groups/{group_id}?expense_id={expense.id}",
                    pref_field="group_updates",
                    dedupe_key=f"grp_exp_approved_final:{expense.id}:{m.user_id}",
                )
    elif submitter_id != current_user.id:
        create_notification_if_enabled(
            db=db,
            user_id=submitter_id,
            title=f"Approval Progress in {grp.name}",
            message=f"{current_user.full_name} approved '{expense.title}' ({approved_count}/{needed} needed).",
            notif_type="expense_approved",
            action_url=f"/groups/{group_id}?expense_id={expense.id}",
            pref_field="group_updates",
            dedupe_key=f"grp_exp_approved_step:{expense.id}:{current_user.id}:{approved_count}",
        )

    db.commit()
    db.refresh(expense)

    splits = db.query(GroupExpenseSplit).filter(GroupExpenseSplit.group_expense_id == expense.id).all()
    ap_rows = db.query(GroupExpenseApproval).filter(GroupExpenseApproval.group_expense_id == expense.id).all()
    user_map = {u.id: u for u in db.query(User).all()}
    cat_map = {c.id: c for c in db.query(ExpenseCategory).all()}
    splits_out = [
        GroupExpenseSplitOut(
            id=s.id,
            user_id=s.user_id,
            user_name=user_map[s.user_id].full_name if s.user_id in user_map else "Member",
            owed_amount=float(s.owed_amount),
            percentage=float(s.percentage) if s.percentage is not None else None,
            is_settled=bool(s.is_settled),
        )
        for s in splits
    ]
    return _build_group_expense_out(
        expense,
        user_map,
        cat_map,
        splits_out,
        0,
        approvals_list=ap_rows,
        required_approvals_cfg=req_cfg,
        active_member_count=active_cnt,
        current_user_id=current_user.id,
    )


@router.post("/{group_id}/expenses/{expense_id}/reject")
def reject_group_expense(
    group_id: int,
    expense_id: int,
    body: Optional[dict] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Rejects a pending_approval expense so it never affects confirmed balances."""
    membership = get_user_group_membership(db, group_id, current_user.id)
    grp = db.query(Group).filter(Group.id == group_id).first()
    expense = db.query(GroupExpense).filter(
        GroupExpense.id == expense_id,
        GroupExpense.group_id == group_id,
    ).first()
    if not expense:
        raise HTTPException(status_code=404, detail="Expense not found")
    if (expense.status or "") != "pending_approval":
        raise HTTPException(status_code=400, detail=f"Cannot reject an expense with status '{expense.status}'.")

    submitter_id = expense.reported_by or expense.paid_by
    if current_user.id == submitter_id and membership.role != "admin":
        raise HTTPException(status_code=403, detail="Only another group member can reject this expense.")

    reason = ((body or {}).get("note") or (body or {}).get("reason") or "").strip()[:255] or None
    now_utc = datetime.datetime.utcnow()

    existing = db.query(GroupExpenseApproval).filter(
        GroupExpenseApproval.group_expense_id == expense.id,
        GroupExpenseApproval.user_id == current_user.id,
    ).first()
    if existing:
        existing.decision = "rejected"
        existing.note = reason
        existing.updated_at = now_utc
    else:
        db.add(
            GroupExpenseApproval(
                group_id=group_id,
                group_expense_id=expense.id,
                user_id=current_user.id,
                decision="rejected",
                note=reason,
            )
        )

    expense.status = "rejected"
    expense.cancelled_by = current_user.id
    expense.cancelled_at = now_utc
    if submitter_id != current_user.id:
        create_notification_if_enabled(
            db=db,
            user_id=submitter_id,
            title=f"Expense Rejected in {grp.name if grp else 'Group'}",
            message=f"{current_user.full_name} rejected '{expense.title}'" + (f": {reason}" if reason else "."),
            notif_type="expense_rejected",
            action_url=f"/groups/{group_id}",
            pref_field="group_updates",
            dedupe_key=f"grp_exp_rejected:{expense.id}:{current_user.id}",
        )
    log_user_activity(
        db,
        current_user.id,
        "group_expense_rejected",
        f"Rejected expense '{expense.title}'",
        entity_type="group_expense",
        entity_id=expense.id,
    )
    db.commit()
    return {"message": f"Expense '{expense.title}' rejected", "status": "rejected"}


@router.post("/{group_id}/expenses/{expense_id}/cancel")
def cancel_pending_group_expense(
    group_id: int,
    expense_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Cancels a pending_amount expense and stops all scheduled reminders without touching group balances."""
    membership = get_user_group_membership(db, group_id, current_user.id)

    expense = db.query(GroupExpense).filter(
        GroupExpense.id == expense_id,
        GroupExpense.group_id == group_id
    ).first()
    if not expense:
        raise HTTPException(status_code=404, detail="Pending expense not found")

    reporter_id = expense.reported_by or expense.paid_by
    if current_user.id != reporter_id and membership.role != "admin":
        raise HTTPException(
            status_code=403,
            detail="Only the original reporter or a group admin can cancel this pending expense"
        )

    if expense.status not in ("pending_amount", "pending_approval"):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot cancel an expense with status '{expense.status}'."
        )

    now_utc = datetime.datetime.utcnow()
    expense.status = "cancelled"
    expense.cancelled_by = current_user.id
    expense.cancelled_at = now_utc
    cancel_pending_expense_reminders(db, expense.id, now=now_utc)
    log_user_activity(
        db, current_user.id, "pending_expense_cancelled",
        f"Cancelled pending expense '{expense.title}'",
        entity_type="group_expense", entity_id=expense.id,
    )
    db.commit()

    return {"message": f"Pending expense '{expense.title}' cancelled", "status": "cancelled"}


from pydantic import BaseModel as _PydBaseModel


class _GroupDuplicateCheck(_PydBaseModel):
    title: str
    amount: Optional[Decimal] = None
    category_name: Optional[str] = None
    expense_date: Optional[str] = None
    exclude_id: Optional[int] = None
    paid_by: Optional[int] = None
    is_pending_amount: bool = False


@router.post("/{group_id}/expenses/check-duplicate")
def check_group_expense_duplicate(
    group_id: int,
    body: _GroupDuplicateCheck,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    get_user_group_membership(db, group_id, current_user.id)
    exp_date = datetime.date.today()
    if body.expense_date:
        try:
            exp_date = datetime.datetime.strptime(body.expense_date, "%Y-%m-%d").date()
        except Exception:
            pass
    matches = find_duplicate_group_expenses(
        db=db,
        group_id=group_id,
        amount=body.amount,
        exp_date=exp_date,
        title=body.title,
        category_name=body.category_name,
        exclude_id=body.exclude_id,
        user_id=body.paid_by or current_user.id,
        is_pending=bool(body.is_pending_amount),
    )
    return {"has_duplicate": len(matches) > 0, "matches": matches}


@router.get("/{group_id}/expenses/{expense_id}/reminders", response_model=List[PendingExpenseReminderOut])
def get_pending_expense_reminders(
    group_id: int,
    expense_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Returns reminder schedule and delivery history for an authorized group expense."""
    get_user_group_membership(db, group_id, current_user.id)
    expense = db.query(GroupExpense).filter(
        GroupExpense.id == expense_id,
        GroupExpense.group_id == group_id
    ).first()
    if not expense:
        raise HTTPException(status_code=404, detail="Expense not found")

    rows = db.query(GroupExpenseReminder).filter(
        GroupExpenseReminder.group_expense_id == expense_id
    ).order_by(GroupExpenseReminder.scheduled_for.asc(), GroupExpenseReminder.reminder_stage.asc()).all()

    user_ids = list({r.recipient_user_id for r in rows})
    user_map = {u.id: u.full_name for u in db.query(User).filter(User.id.in_(user_ids)).all()} if user_ids else {}

    return [
        PendingExpenseReminderOut(
            id=r.id,
            reminder_stage=r.reminder_stage,
            recipient_user_id=r.recipient_user_id,
            recipient_name=user_map.get(r.recipient_user_id, "Member"),
            status=r.status,
            scheduled_for=r.scheduled_for.strftime("%b %d, %Y - %I:%M %p"),
            sent_at=r.sent_at.strftime("%b %d, %Y - %I:%M %p") if r.sent_at else None,
            cancelled_at=r.cancelled_at.strftime("%b %d, %Y - %I:%M %p") if r.cancelled_at else None,
            message=r.message,
        )
        for r in rows
    ]


@router.put("/{group_id}/expenses/{expense_id}", response_model=GroupExpenseOut)
def update_group_expense_metadata(
    group_id: int,
    expense_id: int,
    body: GroupExpenseMetadataUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    membership = get_user_group_membership(db, group_id, current_user.id)
    expense = db.query(GroupExpense).filter(
        GroupExpense.id == expense_id,
        GroupExpense.group_id == group_id,
    ).first()
    if not expense:
        raise HTTPException(status_code=404, detail="Expense not found")
    if expense.status == "cancelled":
        raise HTTPException(status_code=400, detail="Cancelled expenses cannot be modified")

    reporter_id = expense.reported_by or expense.paid_by
    if expense.paid_by != current_user.id and reporter_id != current_user.id and membership.role != "admin":
        raise HTTPException(status_code=403, detail="Only the payer, reporter, or an admin can edit this expense")

    try:
        if body.title is not None:
            clean_title = body.title.strip()
            if not clean_title:
                raise HTTPException(status_code=400, detail="Expense title cannot be empty")
            expense.title = clean_title[:150]
        if body.category_name:
            cat = db.query(ExpenseCategory).filter(ExpenseCategory.name.ilike(body.category_name)).first()
            if cat:
                expense.category_id = cat.id
        if body.payment_method is not None:
            expense.payment_method = _normalize_payment_method(body.payment_method, default=expense.payment_method or "UPI")
        if body.expense_date:
            try:
                expense.expense_date = datetime.datetime.strptime(body.expense_date, "%Y-%m-%d").date()
            except ValueError:
                raise HTTPException(status_code=400, detail="Invalid expense_date format (expected YYYY-MM-DD)")
        if body.description is not None:
            expense.description = body.description.strip() or None

        old_receipt = expense.receipt_url
        if body.receipt_url is not None:
            new_receipt = body.receipt_url.strip() or None
            if new_receipt and new_receipt != old_receipt:
                link_attachment_record(db, new_receipt, "group_expense", expense.id, owner_user_id=current_user.id)
            expense.receipt_url = new_receipt
            db.flush()
            if old_receipt and old_receipt != new_receipt:
                delete_attachment_if_unreferenced(db, old_receipt)

        log_user_activity(
            db,
            current_user.id,
            "group_expense_updated",
            f"Updated group expense '{expense.title}'",
            entity_type="group_expense",
            entity_id=expense.id,
        )
        db.commit()
        db.refresh(expense)
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise

    splits = db.query(GroupExpenseSplit).filter(GroupExpenseSplit.group_expense_id == expense.id).all()
    all_users = {u.id: u for u in db.query(User).all()}
    cat_map = {c.id: c for c in db.query(ExpenseCategory).all()}
    splits_out = [
        GroupExpenseSplitOut(
            id=s.id,
            user_id=s.user_id,
            user_name=all_users[s.user_id].full_name if s.user_id in all_users else "Member",
            owed_amount=float(s.owed_amount),
            percentage=float(s.percentage) if s.percentage is not None else None,
            is_settled=bool(s.is_settled),
        )
        for s in splits
    ]
    return _build_group_expense_out(expense, all_users, cat_map, splits_out)


@router.delete("/{group_id}/expenses/{expense_id}")
def delete_group_expense(
    group_id: int,
    expense_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    membership = get_user_group_membership(db, group_id, current_user.id)
    expense = db.query(GroupExpense).filter(
        GroupExpense.id == expense_id,
        GroupExpense.group_id == group_id
    ).first()

    if not expense:
        raise HTTPException(status_code=404, detail="Expense not found")

    # Only expense payer or group admin can delete
    if expense.paid_by != current_user.id and membership.role != "admin":
        raise HTTPException(status_code=403, detail="Only the person who paid or an admin can delete this expense")

    old_receipt = expense.receipt_url
    db.delete(expense)
    db.flush()
    delete_attachment_if_unreferenced(db, old_receipt)
    db.commit()
    return {"message": "Expense deleted successfully"}


# -------------------------------------------------------------
# BALANCES & SETTLEMENTS ("WHO OWES WHOM")
# -------------------------------------------------------------

@router.get("/{group_id}/balances", response_model=GroupBalancesResponse)
def get_group_balances_view(
    group_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    get_user_group_membership(db, group_id, current_user.id)
    total_expense, balances, suggested = calculate_net_balances(db, group_id)
    return GroupBalancesResponse(
        total_expense=round(total_expense, 2),
        member_balances=balances,
        suggested_settlements=suggested
    )


ALLOWED_SETTLEMENT_METHODS = {
    "cash": "Cash",
    "upi": "UPI",
    "bank transfer": "Bank Transfer",
    "other": "Other",
}


def _normalize_settlement_method(pm: Optional[str]) -> str:
    if not pm or not pm.strip():
        return "UPI"
    canonical = ALLOWED_SETTLEMENT_METHODS.get(pm.strip().lower())
    if not canonical:
        raise HTTPException(
            status_code=400,
            detail="Unsupported settlement payment method. Allowed: Cash, UPI, Bank Transfer, Other.",
        )
    return canonical


def _build_settlement_out(
    s: GroupSettlement,
    user_map: dict,
    viewer_id: int,
    is_viewer_admin: bool,
) -> GroupSettlementOut:
    p = user_map.get(s.payer_id)
    r = user_map.get(s.receiver_id)
    conf_u = user_map.get(s.confirmed_by) if s.confirmed_by else None
    st = (s.status or "recorded").lower()
    return GroupSettlementOut(
        id=s.id,
        group_id=s.group_id,
        payer_id=s.payer_id,
        payer_name=p.full_name if p else "Member",
        receiver_id=s.receiver_id,
        receiver_name=r.full_name if r else "Member",
        amount=float(s.amount),
        payment_method=s.payment_method or "UPI",
        payment_date=s.payment_date.strftime("%b %d, %Y") if s.payment_date else (s.settled_at.strftime("%b %d, %Y") if s.settled_at else None),
        receipt_url=s.receipt_url,
        status=st,
        settlement_type=(s.settlement_type or "full"),
        remaining_balance_after=float(s.remaining_balance_after) if s.remaining_balance_after is not None else None,
        notes=s.notes,
        created_by=s.created_by,
        confirmed_by_name=conf_u.full_name if conf_u else None,
        confirmed_at=s.confirmed_at.strftime("%b %d, %Y - %I:%M %p") if s.confirmed_at else None,
        cancelled_at=s.cancelled_at.strftime("%b %d, %Y - %I:%M %p") if s.cancelled_at else None,
        can_confirm=(st == "recorded" and viewer_id == s.receiver_id),
        can_cancel=(st == "recorded" and (viewer_id in (s.payer_id, s.created_by, s.receiver_id) or is_viewer_admin)),
        settled_at=s.settled_at.strftime("%b %d, %Y - %I:%M %p") if s.settled_at else "",
    )


@router.post("/{group_id}/settle", response_model=GroupSettlementOut)
def record_settlement(
    group_id: int,
    settlement_in: GroupSettlementCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key"),
):
    membership = get_user_group_membership(db, group_id, current_user.id)

    idem_key = (idempotency_key or settlement_in.client_request_id or "").strip()
    if idem_key:
        cached = get_cached_idempotent_response(db, current_user.id, "settlement", idem_key)
        if cached:
            return GroupSettlementOut(**cached)

    amt = Decimal(str(settlement_in.amount))
    if amt <= 0:
        raise HTTPException(status_code=400, detail="Settlement amount must be greater than 0")

    if settlement_in.payer_id == settlement_in.receiver_id:
        raise HTTPException(status_code=400, detail="Payer and receiver cannot be the same member")

    if current_user.id not in (settlement_in.payer_id, settlement_in.receiver_id) and membership.role != "admin":
        raise HTTPException(
            status_code=403,
            detail="Only the payer, receiver, or group admin can record this settlement",
        )

    # Verify both are active group members
    for uid in [settlement_in.payer_id, settlement_in.receiver_id]:
        m = db.query(GroupMember).filter(
            GroupMember.group_id == group_id,
            GroupMember.user_id == uid,
            GroupMember.status == "active"
        ).first()
        if not m:
            raise HTTPException(status_code=400, detail=f"User ID {uid} is not an active group member")

    clean_pm = _normalize_settlement_method(settlement_in.payment_method)

    # Compute live outstanding balance between payer and receiver
    _, member_balances, suggested = calculate_net_balances(db, group_id)
    bal_map = {mb.user_id: Decimal(str(mb.net_balance)) for mb in member_balances}
    payer_net = bal_map.get(settlement_in.payer_id, Decimal("0.00"))
    recv_net = bal_map.get(settlement_in.receiver_id, Decimal("0.00"))
    direct_debt = next(
        (Decimal(str(d.amount)) for d in suggested if d.from_user_id == settlement_in.payer_id and d.to_user_id == settlement_in.receiver_id),
        Decimal("0.00"),
    )
    max_owed = direct_debt if direct_debt > Decimal("0.00") else min(max(Decimal("0.00"), -payer_net), max(Decimal("0.00"), recv_net))

    if not settlement_in.allow_overpayment:
        if max_owed <= Decimal("0.01"):
            raise HTTPException(
                status_code=400,
                detail="No outstanding balance owed from the selected payer to the selected receiver.",
            )
        if amt > max_owed + Decimal("0.01"):
            raise HTTPException(
                status_code=400,
                detail=f"Settlement amount (₹{float(amt):,.2f}) exceeds the outstanding balance of ₹{float(max_owed):,.2f}.",
            )

    req_type = (settlement_in.settlement_type or "").strip().lower()
    if max_owed > Decimal("0.01"):
        if amt >= max_owed - Decimal("0.01"):
            final_type = "full"
            remaining_after = Decimal("0.00")
        else:
            final_type = "partial"
            remaining_after = (max_owed - amt).quantize(Decimal("0.01"))
    else:
        final_type = "partial" if req_type == "partial" else "full"
        remaining_after = Decimal("0.00")

    pay_date = datetime.date.today()
    if settlement_in.payment_date:
        try:
            pay_date = datetime.datetime.strptime(settlement_in.payment_date, "%Y-%m-%d").date()
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid payment date format. Expected YYYY-MM-DD.")

    cutoff = datetime.datetime.utcnow() - datetime.timedelta(seconds=60)
    dup = db.query(GroupSettlement).filter(
        GroupSettlement.group_id == group_id,
        GroupSettlement.payer_id == settlement_in.payer_id,
        GroupSettlement.receiver_id == settlement_in.receiver_id,
        GroupSettlement.amount == amt,
        GroupSettlement.status != "cancelled",
        GroupSettlement.settled_at >= cutoff,
    ).first()
    if dup:
        raise HTTPException(
            status_code=409,
            detail="An identical settlement was just recorded. Duplicate settlement prevented."
        )

    now_utc = datetime.datetime.utcnow()
    receiver_confirmed_now = current_user.id == settlement_in.receiver_id
    initial_settlement_status = "confirmed" if receiver_confirmed_now else "recorded"

    try:
        settlement = GroupSettlement(
            group_id=group_id,
            payer_id=settlement_in.payer_id,
            receiver_id=settlement_in.receiver_id,
            amount=amt,
            payment_method=clean_pm,
            payment_date=pay_date,
            receipt_url=settlement_in.receipt_url or None,
            status=initial_settlement_status,
            settlement_type=final_type,
            remaining_balance_after=remaining_after,
            notes=settlement_in.notes.strip() if settlement_in.notes else None,
            created_by=current_user.id,
            confirmed_by=current_user.id if receiver_confirmed_now else None,
            confirmed_at=now_utc if receiver_confirmed_now else None,
        )
        db.add(settlement)
        db.flush()
        link_attachment_record(db, settlement_in.receipt_url, "settlement", settlement.id, owner_user_id=current_user.id)
        log_user_activity(
            db, current_user.id,
            "settlement_confirmed" if receiver_confirmed_now else "settlement_recorded",
            f"{'Recorded & confirmed' if receiver_confirmed_now else 'Submitted pay back awaiting approval of'} ₹{float(amt):,.2f} in group #{group_id}",
            entity_type="settlement", entity_id=settlement.id,
        )
        db.commit()
        db.refresh(settlement)
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to record settlement: {str(e)}")

    payer = db.query(User).filter(User.id == settlement_in.payer_id).first()
    receiver = db.query(User).filter(User.id == settlement_in.receiver_id).first()
    grp = db.query(Group).filter(Group.id == group_id).first()

    target_notify_id = settlement_in.receiver_id if current_user.id != settlement_in.receiver_id else settlement_in.payer_id
    kind_label = "partial payment" if final_type == "partial" else "full payment"
    rem_suffix = f" Remaining balance after approval: ₹{float(remaining_after):,.2f}." if final_type == "partial" else ""
    if receiver_confirmed_now:
        notif_title = f"Payment Settled in {grp.name if grp else 'Group'}"
        notif_msg = f"{receiver.full_name if receiver else 'Member'} marked your ₹{float(amt):,.2f} payment as received via {settlement.payment_method}."
    else:
        notif_title = f"Pay Back Approval Needed in {grp.name if grp else 'Group'}"
        notif_msg = f"{payer.full_name if payer else 'Member'} recorded a ₹{float(amt):,.2f} {kind_label} to you via {settlement.payment_method}. Approve receipt to reflect settled.{rem_suffix}"

    create_notification_if_enabled(
        db=db,
        user_id=target_notify_id,
        title=notif_title,
        message=notif_msg,
        notif_type="settlement",
        action_url=f"/groups/{group_id}?tab=balances",
        pref_field="settlement_updates",
    )
    db.commit()

    user_map = {u.id: u for u in db.query(User).filter(User.id.in_([settlement.payer_id, settlement.receiver_id, current_user.id])).all()}
    out_obj = _build_settlement_out(settlement, user_map, current_user.id, membership.role == "admin")
    if idem_key:
        save_idempotent_response(db, current_user.id, "settlement", idem_key, settlement.id, out_obj.model_dump(), group_id=group_id)
    return out_obj


@router.post("/{group_id}/settlements/{settlement_id}/confirm", response_model=GroupSettlementOut)
def confirm_settlement(
    group_id: int,
    settlement_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    membership = get_user_group_membership(db, group_id, current_user.id)
    settlement = db.query(GroupSettlement).filter(
        GroupSettlement.id == settlement_id,
        GroupSettlement.group_id == group_id,
    ).first()
    if not settlement:
        raise HTTPException(status_code=404, detail="Settlement not found")

    if current_user.id != settlement.receiver_id:
        raise HTTPException(status_code=403, detail="Only the receiver can approve this pay back to reflect settled")

    cur_status = (settlement.status or "recorded").lower()
    if cur_status == "cancelled":
        raise HTTPException(status_code=400, detail="Cancelled settlements cannot be confirmed")
    if cur_status == "confirmed":
        raise HTTPException(status_code=400, detail="Settlement is already confirmed")

    try:
        settlement.status = "confirmed"
        settlement.confirmed_by = current_user.id
        settlement.confirmed_at = datetime.datetime.utcnow()
        log_user_activity(
            db, current_user.id, "settlement_confirmed",
            f"Confirmed receipt of ₹{float(settlement.amount):,.2f} settlement in group #{group_id}",
            entity_type="settlement", entity_id=settlement.id,
        )
        db.commit()
        db.refresh(settlement)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to confirm settlement: {str(e)}")

    grp = db.query(Group).filter(Group.id == group_id).first()
    create_notification_if_enabled(
        db=db,
        user_id=settlement.payer_id,
        title=f"Settlement Confirmed in {grp.name if grp else 'Group'}",
        message=f"{current_user.full_name} confirmed receipt of your ₹{float(settlement.amount):,.2f} payment.",
        notif_type="settlement",
        action_url=f"/groups/{group_id}",
        pref_field="settlement_updates",
    )
    db.commit()

    uid_set = {u for u in [settlement.payer_id, settlement.receiver_id, settlement.confirmed_by] if u}
    user_map = {u.id: u for u in db.query(User).filter(User.id.in_(uid_set)).all()}
    return _build_settlement_out(settlement, user_map, current_user.id, membership.role == "admin")


@router.post("/{group_id}/settlements/{settlement_id}/cancel", response_model=GroupSettlementOut)
def cancel_settlement(
    group_id: int,
    settlement_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    membership = get_user_group_membership(db, group_id, current_user.id)
    settlement = db.query(GroupSettlement).filter(
        GroupSettlement.id == settlement_id,
        GroupSettlement.group_id == group_id,
    ).first()
    if not settlement:
        raise HTTPException(status_code=404, detail="Settlement not found")

    if current_user.id not in (settlement.payer_id, settlement.created_by, settlement.receiver_id) and membership.role != "admin":
        raise HTTPException(status_code=403, detail="Only the payer, receiver, or group admin can cancel this settlement")

    cur_status = (settlement.status or "recorded").lower()
    if cur_status == "cancelled":
        raise HTTPException(status_code=400, detail="Settlement is already cancelled")
    if cur_status == "confirmed" and membership.role != "admin":
        raise HTTPException(status_code=400, detail="Confirmed settlements can only be cancelled by a group admin")

    try:
        settlement.status = "cancelled"
        settlement.cancelled_by = current_user.id
        settlement.cancelled_at = datetime.datetime.utcnow()
        log_user_activity(
            db, current_user.id, "settlement_cancelled",
            f"Cancelled ₹{float(settlement.amount):,.2f} settlement in group #{group_id}",
            entity_type="settlement", entity_id=settlement.id,
        )
        db.commit()
        db.refresh(settlement)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to cancel settlement: {str(e)}")

    uid_set = {u for u in [settlement.payer_id, settlement.receiver_id, settlement.confirmed_by] if u}
    user_map = {u.id: u for u in db.query(User).filter(User.id.in_(uid_set)).all()}
    return _build_settlement_out(settlement, user_map, current_user.id, membership.role == "admin")


@router.get("/{group_id}/settlements", response_model=List[GroupSettlementOut])
def get_group_settlements(
    group_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    membership = get_user_group_membership(db, group_id, current_user.id)

    settlements = db.query(GroupSettlement).filter(
        GroupSettlement.group_id == group_id
    ).order_by(GroupSettlement.settled_at.desc(), GroupSettlement.id.desc()).all()

    if not settlements:
        return []

    users = db.query(User).all()
    user_map = {u.id: u for u in users}
    is_admin = (membership.role == "admin")

    return [_build_settlement_out(s, user_map, current_user.id, is_admin) for s in settlements]
