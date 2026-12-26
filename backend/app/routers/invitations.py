import uuid
import secrets
import datetime
from typing import List, Optional
from urllib.parse import urlparse
from fastapi import APIRouter, Depends, HTTPException, status, Request, Response
from sqlalchemy.orm import Session
from sqlalchemy import func
from pydantic import BaseModel

from app.config import settings
from app.database import get_db
from app.models.models import (
    User,
    Group,
    GroupMember,
    GroupInvitation,
    GuestSession,
    Notification
)
from app.schemas.schemas import (
    ContactInviteInput,
    GroupInviteBatchRequest,
    GroupInvitationOut,
    EligibleFriendOut,
    GuestJoinRequest,
    GuestRestoreRequest
)
from app.dependencies.auth import get_current_user, get_optional_current_user
from app.services.activity_service import create_notification_if_enabled, log_user_activity
from app.services.rate_limiter import enforce_rate_limit
from app.utils.security import (
    create_access_token,
    hash_password,
    hash_token,
    generate_secure_token,
    set_guest_session_cookie,
)

router = APIRouter(prefix="/api/invitations", tags=["Invitations & Contacts System"])


def mask_internal_email(email: Optional[str], is_guest: bool) -> str:
    if not email:
        return "Guest Access" if is_guest else ""
    if is_guest and email.endswith("@guest.budgetbuddy.local"):
        return "Guest Access"
    return email


def _is_non_public_origin(url: Optional[str]) -> bool:
    if not url:
        return True
    low = url.strip().lower()
    if low.startswith(("capacitor://", "ionic://", "file://")):
        return True
    parsed = urlparse(low if "://" in low else f"https://{low}")
    host = (parsed.hostname or "").lower()
    return host in ("localhost", "127.0.0.1", "0.0.0.0", "") or host.startswith("192.168.")


def get_frontend_base_url(request: Request, db: Session | None = None) -> str:
    """Dynamically resolves the public web URL, ignoring native WebView origins (capacitor://localhost)."""
    from app.services.vault_service import get_runtime_integration_values

    app_cfg = get_runtime_integration_values(db, "app_security")
    vault_public_url = (app_cfg.get("public_app_url") or "").strip()
    if vault_public_url and not _is_non_public_origin(vault_public_url):
        return vault_public_url.rstrip("/")

    origin = request.headers.get("origin")
    referer = request.headers.get("referer")
    host = request.headers.get("host")

    if origin and not _is_non_public_origin(origin):
        return origin.rstrip("/")
    if referer and not _is_non_public_origin(referer):
        parsed = urlparse(referer)
        if parsed.scheme and parsed.netloc:
            return f"{parsed.scheme}://{parsed.netloc}".rstrip("/")
    if host and not _is_non_public_origin(host):
        proto = request.headers.get("x-forwarded-proto", "https" if "onrender.com" in host else "http")
        return f"{proto}://{host}".rstrip("/")
    if settings.FRONTEND_URL and not _is_non_public_origin(settings.FRONTEND_URL):
        return settings.FRONTEND_URL.rstrip("/")
    return "https://budget-buddy-6b2y.onrender.com"


def identify_or_create_invited_user(
    db: Session,
    invited_by_id: int,
    group_id: int,
    name: Optional[str] = None,
    email: Optional[str] = None,
    phone: Optional[str] = None,
) -> tuple[User, bool]:
    """
    Identifies an existing user (registered or guest) or creates a new guest user (is_guest=1).
    Returns (User, is_registered_account).
    Never creates duplicate users for the same email/phone or same invited guest name.
    """
    clean_email = email.strip().lower() if email and email.strip() else None
    clean_phone = phone.strip() if phone and phone.strip() else None
    clean_name = name.strip() if name and name.strip() else None

    if not clean_name and not clean_email and not clean_phone:
        raise HTTPException(status_code=400, detail="Please provide at least a friend's name, email, or phone number.")

    display_name = clean_name or (clean_email.split("@")[0] if clean_email else clean_phone)

    existing_user = None
    if clean_email:
        existing_user = db.query(User).filter(User.email == clean_email).first()
    if not existing_user and clean_phone:
        existing_user = db.query(User).filter(User.phone == clean_phone).first()

    # For name-only guest invites, reuse any existing guest already invited by this admin or in this group
    if not existing_user and clean_name and not clean_email and not clean_phone:
        existing_user = (
            db.query(User)
            .join(GroupInvitation, GroupInvitation.invited_user_id == User.id)
            .filter(
                User.is_guest == True,
                func.lower(User.full_name) == clean_name.lower(),
                (GroupInvitation.group_id == group_id) | (GroupInvitation.invited_by == invited_by_id),
            )
            .first()
        )
        if not existing_user:
            existing_user = (
                db.query(User)
                .filter(User.is_guest == True, func.lower(User.full_name) == clean_name.lower())
                .first()
            )

    if existing_user:
        # Update phone if missing and newly provided
        if clean_phone and not existing_user.phone and existing_user.is_guest:
            existing_user.phone = clean_phone
            db.flush()
        return existing_user, (not bool(existing_user.is_guest))

    # Create a new guest user (is_guest = 1) with strictly sequential ID
    next_id = (db.query(func.max(User.id)).scalar() or 0) + 1
    unique_tag = uuid.uuid4().hex[:10]
    guest_email = clean_email or f"guest_{unique_tag}@guest.budgetbuddy.local"

    guest_user = User(
        id=next_id,
        full_name=display_name,
        email=guest_email,
        phone=clean_phone,
        hashed_password=None,
        is_active=True,
        is_guest=True,
    )
    db.add(guest_user)
    db.flush()
    return guest_user, False


def create_targeted_invitation(
    db: Session,
    group: Group,
    inviter: User,
    base_url: str,
    name: Optional[str] = None,
    email: Optional[str] = None,
    phone: Optional[str] = None,
    force_new_token: bool = False,
) -> Optional[GroupInvitationOut]:
    """
    Creates or retrieves a secure single-use invitation tied to an identified user (guest or registered).
    Returns None if the target user is already an active member (unless force_new_token for session restore).
    """
    target_user, is_registered = identify_or_create_invited_user(
        db=db,
        invited_by_id=inviter.id,
        group_id=group.id,
        name=name,
        email=email,
        phone=phone,
    )

    if target_user.id == inviter.id:
        return None

    existing_member = db.query(GroupMember).filter(
        GroupMember.group_id == group.id,
        GroupMember.user_id == target_user.id,
        GroupMember.status == "active"
    ).first()

    if existing_member and not force_new_token:
        return None

    now = datetime.datetime.utcnow()

    # Check if an unexpired pending invitation already exists for this user + group
    existing_inv = None
    if not force_new_token:
        existing_inv = db.query(GroupInvitation).filter(
            GroupInvitation.group_id == group.id,
            GroupInvitation.invited_user_id == target_user.id,
            GroupInvitation.status == "pending",
        ).first()
        if existing_inv and existing_inv.expires_at and existing_inv.expires_at < now:
            existing_inv.status = "expired"
            existing_inv = None

    if existing_inv:
        inv = existing_inv
    else:
        token = generate_secure_token(24)
        clean_email = email.strip().lower() if email and email.strip() else None
        clean_phone = phone.strip() if phone and phone.strip() else target_user.phone
        inv = GroupInvitation(
            group_id=group.id,
            invited_by=inviter.id,
            invited_user_id=target_user.id,
            invitee_name=target_user.full_name,
            invitee_email=clean_email or (target_user.email if is_registered else None),
            invitee_phone=clean_phone,
            token=token,
            status="pending",
            expires_at=now + datetime.timedelta(days=14),
        )
        db.add(inv)
        db.flush()

    # Notify registered user inside the app (preference & dedupe aware)
    if is_registered and target_user.id != inviter.id:
        create_notification_if_enabled(
            db=db,
            user_id=target_user.id,
            title=f"Invitation to join '{group.name}'",
            message=f"{inviter.full_name} invited you to join the group '{group.name}'.",
            notif_type="group_invite",
            action_url=f"/invite/{inv.token}",
            pref_field="group_updates",
            dedupe_key=f"grp_inv_sent:{inv.id}:{target_user.id}",
        )

    log_user_activity(
        db,
        inviter.id,
        "invitation_sent",
        f"Invited {target_user.full_name} to '{group.name}'",
        entity_type="invitation",
        entity_id=inv.id,
    )
    db.commit()
    db.refresh(inv)

    m_status = "active" if existing_member else "not_joined"
    return GroupInvitationOut(
        id=inv.id,
        group_id=group.id,
        group_name=group.name,
        group_type=group.group_type,
        invited_by_name=inviter.full_name,
        invited_user_id=target_user.id,
        invitee_name=target_user.full_name,
        invitee_email=inv.invitee_email,
        invitee_phone=inv.invitee_phone,
        token=inv.token,
        invite_link=f"{base_url}/invite/{inv.token}",
        status=inv.status,
        is_registered=is_registered,
        is_guest=bool(target_user.is_guest),
        membership_status=m_status,
        accepted_at=inv.accepted_at.strftime("%b %d, %Y - %I:%M %p") if inv.accepted_at else None,
        declined_at=inv.declined_at.strftime("%b %d, %Y - %I:%M %p") if inv.declined_at else None,
        created_at=inv.created_at.strftime("%b %d, %Y")
    )


def issue_guest_session(
    db: Session,
    request: Request,
    response: Response,
    guest_user: User,
    invitation_id: Optional[int] = None,
) -> str:
    """Creates a database-backed guest session and attaches an HTTP-only persistent cookie."""
    now = datetime.datetime.utcnow()
    raw_session_token = generate_secure_token(32)
    name_prefix = "".join(ch for ch in (guest_user.full_name or "GUEST").upper() if ch.isalnum())[:4] or "GUST"
    raw_recovery_code = f"{name_prefix}-{secrets.token_hex(3).upper()}"

    gs = GuestSession(
        user_id=guest_user.id,
        session_token_hash=hash_token(raw_session_token),
        recovery_code_hash=hash_token(raw_recovery_code),
        invitation_id=invitation_id,
        is_revoked=False,
        expires_at=now + datetime.timedelta(days=30),
        last_seen_at=now,
    )
    db.add(gs)
    db.commit()

    set_guest_session_cookie(response, request, raw_session_token, max_age=30 * 24 * 3600)
    return raw_recovery_code


@router.post("/group/{group_id}/invite", response_model=List[GroupInvitationOut])
def invite_members(
    group_id: int,
    batch_in: GroupInviteBatchRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if current_user.is_guest:
        raise HTTPException(status_code=403, detail="Guest users cannot send group invitations")

    my_membership = db.query(GroupMember).filter(
        GroupMember.group_id == group_id,
        GroupMember.user_id == current_user.id,
        GroupMember.status == "active"
    ).first()
    if not my_membership:
        raise HTTPException(status_code=403, detail="You must be an active member to invite people to this group")

    group = db.query(Group).filter(Group.id == group_id).first()
    if not group:
        raise HTTPException(status_code=404, detail="Group not found")

    base_url = get_frontend_base_url(request)
    created_invites: List[GroupInvitationOut] = []

    for c in batch_in.contacts:
        if not (c.name and c.name.strip()) and not (c.email and c.email.strip()) and not (c.phone and c.phone.strip()):
            continue

        inv_out = create_targeted_invitation(
            db=db,
            group=group,
            inviter=current_user,
            base_url=base_url,
            name=c.name,
            email=c.email,
            phone=c.phone,
        )
        if inv_out:
            created_invites.append(inv_out)

    return created_invites


@router.post("/group/{group_id}/members/{target_user_id}/restore-link", response_model=GroupInvitationOut)
def create_guest_restore_link(
    group_id: int,
    target_user_id: int,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Allows a group admin to generate a fresh single-use access link for a guest whose session expired."""
    admin_mem = db.query(GroupMember).filter(
        GroupMember.group_id == group_id,
        GroupMember.user_id == current_user.id,
        GroupMember.status == "active",
        GroupMember.role == "admin",
    ).first()
    if not admin_mem:
        raise HTTPException(status_code=403, detail="Only group admins can generate restore links")

    group = db.query(Group).filter(Group.id == group_id).first()
    if not group:
        raise HTTPException(status_code=404, detail="Group not found")

    target_user = db.query(User).filter(User.id == target_user_id, User.is_guest == True).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="Guest member not found")

    base_url = get_frontend_base_url(request)
    inv_out = create_targeted_invitation(
        db=db,
        group=group,
        inviter=current_user,
        base_url=base_url,
        name=target_user.full_name,
        email=None,
        phone=target_user.phone,
        force_new_token=True,
    )
    return inv_out


def _mask_contact_email(email: Optional[str]) -> Optional[str]:
    if not email or "@" not in email:
        return email
    local, domain = email.split("@", 1)
    prefix = local[:2] if len(local) >= 2 else local[:1]
    return f"{prefix}***@{domain}"


def _mask_contact_phone(phone: Optional[str]) -> Optional[str]:
    if not phone:
        return None
    digits = phone.strip()
    if len(digits) <= 4:
        return "***"
    return f"{'*' * max(2, len(digits) - 4)}{digits[-4:]}"


@router.get("/group/{group_id}/eligible-friends", response_model=List[EligibleFriendOut])
def get_eligible_friends_to_invite(
    group_id: int,
    request: Request,
    search: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Returns actual registered users who can be invited to the group.
    Strictly excludes current user, existing active members, pending invitations, and guest accounts.
    """
    enforce_rate_limit(request, "eligible_friends", max_requests=30, window_seconds=60)
    mem = db.query(GroupMember).filter(
        GroupMember.group_id == group_id,
        GroupMember.user_id == current_user.id,
        GroupMember.status == "active"
    ).first()
    if not mem:
        raise HTTPException(status_code=403, detail="You must be an active member to invite people to this group")

    active_member_ids = {
        m[0] for m in db.query(GroupMember.user_id).filter(
            GroupMember.group_id == group_id,
            GroupMember.status == "active"
        ).all()
    }

    pending_invs = db.query(GroupInvitation).filter(
        GroupInvitation.group_id == group_id,
        GroupInvitation.status == "pending"
    ).all()
    pending_emails = {inv.invitee_email.lower().strip() for inv in pending_invs if inv.invitee_email}
    pending_phones = {inv.invitee_phone.strip() for inv in pending_invs if inv.invitee_phone}
    pending_user_ids = {inv.invited_user_id for inv in pending_invs if inv.invited_user_id}

    query = db.query(User).filter(
        User.id != current_user.id,
        User.is_active == True,
        User.is_guest == False
    )

    excluded_ids = active_member_ids | pending_user_ids
    if excluded_ids:
        query = query.filter(User.id.notin_(excluded_ids))

    if search and search.strip():
        term = f"%{search.strip().lower()}%"
        query = query.filter(
            (User.full_name.ilike(term)) |
            (User.email.ilike(term)) |
            (User.phone.ilike(term))
        )

    users = query.order_by(User.full_name.asc()).limit(20).all()

    results = []
    for u in users:
        if u.email and u.email.lower().strip() in pending_emails:
            continue
        if u.phone and u.phone.strip() in pending_phones:
            continue

        parts = (u.full_name or "User").strip().split()
        initials = "".join([p[0].upper() for p in parts[:2]]) if parts else "U"

        results.append(EligibleFriendOut(
            id=u.id,
            full_name=u.full_name,
            email=_mask_contact_email(u.email),
            phone=_mask_contact_phone(u.phone),
            avatar_url=u.avatar_url if hasattr(u, "avatar_url") else None,
            initials=initials
        ))

    return results


@router.get("/group/{group_id}", response_model=List[GroupInvitationOut])
def get_group_invitations(
    group_id: int,
    request: Request,
    status_filter: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    mem = db.query(GroupMember).filter(
        GroupMember.group_id == group_id,
        GroupMember.user_id == current_user.id,
        GroupMember.status == "active"
    ).first()
    if not mem:
        raise HTTPException(status_code=403, detail="You are not a member of this group")

    group = db.query(Group).filter(Group.id == group_id).first()
    if not group:
        raise HTTPException(status_code=404, detail="Group not found")

    base_url = get_frontend_base_url(request)
    query = db.query(GroupInvitation).filter(GroupInvitation.group_id == group_id)
    if status_filter:
        query = query.filter(GroupInvitation.status == status_filter)
    invitations = query.order_by(GroupInvitation.created_at.desc()).all()

    users = db.query(User).all()
    user_map = {u.id: u for u in users}
    members_map = {
        m.user_id: m
        for m in db.query(GroupMember).filter(GroupMember.group_id == group_id).all()
    }
    now = datetime.datetime.utcnow()

    results = []
    for inv in invitations:
        inviter = user_map.get(inv.invited_by)
        target_user = user_map.get(inv.invited_user_id) if inv.invited_user_id else None

        if not target_user and inv.invitee_email:
            target_user = next((u for u in users if u.email == inv.invitee_email), None)
        if not target_user and inv.invitee_phone:
            target_user = next((u for u in users if u.phone == inv.invitee_phone), None)

        is_reg = (target_user is not None and not bool(target_user.is_guest))
        is_guest = bool(target_user.is_guest) if target_user else True

        eff_status = inv.status
        if eff_status == "pending" and inv.expires_at and inv.expires_at < now:
            eff_status = "expired"

        mem_record = members_map.get(target_user.id) if target_user else None
        if mem_record:
            m_status = mem_record.status
        elif eff_status in ("declined", "rejected"):
            m_status = "declined"
        else:
            m_status = "not_joined"

        results.append(
            GroupInvitationOut(
                id=inv.id,
                group_id=group.id,
                group_name=group.name,
                group_type=group.group_type,
                invited_by_name=inviter.full_name if inviter else "Admin",
                invited_user_id=target_user.id if target_user else inv.invited_user_id,
                invitee_name=(target_user.full_name if target_user else None) or inv.invitee_name,
                invitee_email=inv.invitee_email,
                invitee_phone=inv.invitee_phone,
                token=inv.token,
                invite_link=f"{base_url}/invite/{inv.token}",
                status=eff_status,
                is_registered=is_reg,
                is_guest=is_guest,
                membership_status=m_status,
                accepted_at=inv.accepted_at.strftime("%b %d, %Y - %I:%M %p") if inv.accepted_at else None,
                declined_at=inv.declined_at.strftime("%b %d, %Y - %I:%M %p") if inv.declined_at else None,
                created_at=inv.created_at.strftime("%b %d, %Y")
            )
        )
    return results


@router.get("/pending", response_model=List[GroupInvitationOut])
def get_my_pending_invitations(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Returns pending invitations sent to the current user's account, email, or phone."""
    query = db.query(GroupInvitation).filter(
        GroupInvitation.status == "pending",
        (GroupInvitation.invited_user_id == current_user.id) |
        (GroupInvitation.invitee_email == current_user.email) |
        (GroupInvitation.invitee_phone == current_user.phone if current_user.phone else False)
    )
    invitations = query.order_by(GroupInvitation.created_at.desc()).all()

    base_url = get_frontend_base_url(request)
    groups = db.query(Group).all()
    group_map = {g.id: g for g in groups}
    users = db.query(User).all()
    user_map = {u.id: u for u in users}

    results = []
    for inv in invitations:
        grp = group_map.get(inv.group_id)
        inviter = user_map.get(inv.invited_by)
        if grp:
            results.append(
                GroupInvitationOut(
                    id=inv.id,
                    group_id=grp.id,
                    group_name=grp.name,
                    group_type=grp.group_type,
                    invited_by_name=inviter.full_name if inviter else "Member",
                    invited_user_id=inv.invited_user_id,
                    invitee_name=inv.invitee_name,
                    invitee_email=inv.invitee_email,
                    invitee_phone=inv.invitee_phone,
                    token=inv.token,
                    invite_link=f"{base_url}/invite/{inv.token}",
                    status=inv.status,
                    is_registered=not bool(current_user.is_guest),
                    is_guest=bool(current_user.is_guest),
                    membership_status="not_joined",
                    created_at=inv.created_at.strftime("%b %d, %Y")
                )
            )
    return results


@router.post("/group/{group_id}/link", response_model=GroupInvitationOut)
def get_or_create_group_share_link(
    group_id: int,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Generates or retrieves a universal share link for the group (when inviting without pre-identifying a friend)."""
    if current_user.is_guest:
        raise HTTPException(status_code=403, detail="Guest users cannot generate invite links")

    mem = db.query(GroupMember).filter(
        GroupMember.group_id == group_id,
        GroupMember.user_id == current_user.id,
        GroupMember.status == "active"
    ).first()
    if not mem:
        raise HTTPException(status_code=403, detail="You must be an active member to create an invite link")

    group = db.query(Group).filter(Group.id == group_id).first()
    if not group:
        raise HTTPException(status_code=404, detail="Group not found")

    base_url = get_frontend_base_url(request)
    existing_link = db.query(GroupInvitation).filter(
        GroupInvitation.group_id == group_id,
        GroupInvitation.invited_user_id == None,
        GroupInvitation.invitee_email == None,
        GroupInvitation.invitee_phone == None,
        GroupInvitation.status == "pending"
    ).order_by(GroupInvitation.created_at.desc()).first()

    if not existing_link:
        token = generate_secure_token(24)
        existing_link = GroupInvitation(
            group_id=group_id,
            invited_by=current_user.id,
            invited_user_id=None,
            invitee_name="Friend via Share Link",
            token=token,
            status="pending",
            expires_at=datetime.datetime.utcnow() + datetime.timedelta(days=30)
        )
        db.add(existing_link)
        db.commit()
        db.refresh(existing_link)

    return GroupInvitationOut(
        id=existing_link.id,
        group_id=group.id,
        group_name=group.name,
        group_type=group.group_type,
        invited_by_name=current_user.full_name,
        invited_user_id=None,
        invitee_name=existing_link.invitee_name,
        invitee_email=None,
        invitee_phone=None,
        token=existing_link.token,
        invite_link=f"{base_url}/invite/{existing_link.token}",
        status=existing_link.status,
        is_registered=False,
        is_guest=True,
        membership_status="not_joined",
        created_at=existing_link.created_at.strftime("%b %d, %Y")
    )


@router.get("/{token}")
def inspect_invitation(
    token: str,
    request: Request,
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db)
):
    """
    Validates invitation token and returns dynamic group + inviter + invited user preview
    without exposing sensitive credentials or password hashes.
    """
    enforce_rate_limit(request, "invite_inspect", max_requests=30, window_seconds=60)
    inv = db.query(GroupInvitation).filter(
        GroupInvitation.token == token.strip()
    ).first()

    if not inv:
        raise HTTPException(status_code=404, detail="Invitation not found or invalid link")

    group = db.query(Group).filter(Group.id == inv.group_id).first()
    if not group:
        raise HTTPException(status_code=404, detail="Associated group no longer exists")

    inviter = db.query(User).filter(User.id == inv.invited_by).first()
    invited_user = db.query(User).filter(User.id == inv.invited_user_id).first() if inv.invited_user_id else None

    member_count = db.query(GroupMember).filter(
        GroupMember.group_id == group.id,
        GroupMember.status == "active"
    ).count()

    is_universal_share = (
        inv.invited_user_id is None and inv.invitee_email is None and inv.invitee_phone is None
    )

    is_expired = bool(inv.expires_at and inv.expires_at < datetime.datetime.utcnow())

    # Check if current session user is already an active member of this group
    is_already_member = False
    is_inviter_self = False
    if current_user:
        if current_user.id == inv.invited_by:
            is_inviter_self = True
        existing_member = db.query(GroupMember).filter(
            GroupMember.group_id == group.id,
            GroupMember.user_id == current_user.id,
            GroupMember.status == "active"
        ).first()
        if existing_member:
            # If the admin opened their own guest invite link while logged in, still allow previewing
            if not (is_inviter_self and invited_user and invited_user.is_guest):
                is_already_member = True

    # Single-use check: if targeted invite was already accepted by someone else / another session
    is_already_used = False
    if not is_universal_share and inv.status == "accepted" and not is_already_member:
        is_already_used = True

    is_guest_invite = bool(invited_user.is_guest) if invited_user else is_universal_share
    invited_user_name = (invited_user.full_name if invited_user else None) or (
        inv.invitee_name if not is_universal_share else None
    )

    base_url = get_frontend_base_url(request)
    invite_url = f"{base_url}/invite/{inv.token}"

    return {
        "token": inv.token,
        "status": "pending" if is_universal_share else ("expired" if is_expired and inv.status == "pending" else inv.status),
        "group_id": group.id,
        "group_name": group.name,
        "group_description": group.description or "",
        "group_type": group.group_type or "Friends",
        "currency": group.currency or "₹",
        "member_count": member_count,
        "invited_by_name": inviter.full_name if inviter else "Group Admin",
        "invited_user_name": invited_user_name,
        "invitee_name": invited_user_name,
        "is_guest_invite": is_guest_invite,
        "is_universal_share": is_universal_share,
        "is_already_member": is_already_member,
        "is_already_used": is_already_used,
        "is_inviter_self": is_inviter_self,
        "is_expired": is_expired,
        "invite_link": invite_url,
        "created_at": inv.created_at.strftime("%b %d, %Y") if inv.created_at else ""
    }


@router.post("/{token}/accept")
def accept_invitation(
    token: str,
    request: Request,
    response: Response,
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db)
):
    """
    Accepts an invitation in one click:
    - If targeted at a guest user (is_guest=1): updates status to accepted, activates group membership,
      issues a database-backed HTTP-only secure guest session cookie, and returns guest user & group routing.
    - If targeted at a registered user (is_guest=0) or accepted by an authenticated user: requires matching
      authenticated session and adds them to group_members.
    - Enforces single-use token validation.
    """
    inv = db.query(GroupInvitation).filter(
        GroupInvitation.token == token.strip()
    ).first()

    if not inv:
        raise HTTPException(status_code=404, detail="Invitation not found")

    group = db.query(Group).filter(Group.id == inv.group_id).first()
    if not group:
        raise HTTPException(status_code=404, detail="Group not found")

    now = datetime.datetime.utcnow()
    if inv.expires_at and inv.expires_at < now:
        if inv.status == "pending":
            inv.status = "expired"
            db.commit()
        raise HTTPException(status_code=400, detail="This invitation link has expired. Please ask the group admin for a new link.")

    if inv.status == "cancelled":
        raise HTTPException(status_code=400, detail="This invitation has been cancelled by the group admin.")

    if inv.status in ["declined", "rejected"]:
        raise HTTPException(status_code=400, detail="This invitation was previously declined.")

    is_universal_share = (
        inv.invited_user_id is None and inv.invitee_email is None and inv.invitee_phone is None
    )

    invited_user = db.query(User).filter(User.id == inv.invited_user_id).first() if inv.invited_user_id else None

    # CASE 1: Targeted Guest Invitation (is_guest = 1)
    if invited_user and invited_user.is_guest:
        # Check if already used
        existing_mem = db.query(GroupMember).filter(
            GroupMember.group_id == group.id,
            GroupMember.user_id == invited_user.id
        ).first()

        if inv.status == "accepted":
            # Only allow if caller is already authenticated as THIS guest user
            if current_user and current_user.id == invited_user.id and existing_mem and existing_mem.status == "active":
                return {
                    "success": True,
                    "already_member": True,
                    "is_guest_session": True,
                    "message": f"You are already a member of {group.name}!",
                    "group_id": group.id,
                    "group_name": group.name,
                    "user": {
                        "id": invited_user.id,
                        "full_name": invited_user.full_name,
                        "email": mask_internal_email(invited_user.email, True),
                        "phone": invited_user.phone,
                        "is_guest": True,
                        "is_active": True,
                        "created_at": invited_user.created_at.isoformat() if invited_user.created_at else ""
                    }
                }
            raise HTTPException(status_code=400, detail="This invitation link has already been accepted.")

        if existing_mem:
            existing_mem.status = "active"
            existing_mem.joined_at = now
            if not existing_mem.role:
                existing_mem.role = "guest"
        else:
            db.add(GroupMember(
                group_id=group.id,
                user_id=invited_user.id,
                role="guest",
                status="active",
                joined_at=now
            ))

        inv.status = "accepted"
        inv.accepted_at = now

        if inv.invited_by != invited_user.id:
            create_notification_if_enabled(
                db=db,
                user_id=inv.invited_by,
                title=f"New Guest Joined {group.name}",
                message=f"{invited_user.full_name} accepted your invitation and joined '{group.name}'!",
                notif_type="group_invite",
                action_url=f"/groups/{group.id}",
                pref_field="group_updates",
                dedupe_key=f"grp_inv_acc:{inv.id}:{invited_user.id}",
            )
        log_user_activity(
            db,
            invited_user.id,
            "invitation_accepted",
            f"Joined '{group.name}' as guest via invitation",
            entity_type="invitation",
            entity_id=inv.id,
        )

        db.commit()

        # Issue secure HTTP-only guest session cookie
        recovery_code = issue_guest_session(db, request, response, invited_user, invitation_id=inv.id)

        return {
            "success": True,
            "already_member": False,
            "is_guest_session": True,
            "recovery_code": recovery_code,
            "message": f"Welcome to {group.name}, {invited_user.full_name}!",
            "group_id": group.id,
            "group_name": group.name,
            "user": {
                "id": invited_user.id,
                "full_name": invited_user.full_name,
                "email": mask_internal_email(invited_user.email, True),
                "phone": invited_user.phone,
                "is_guest": True,
                "is_active": True,
                "created_at": invited_user.created_at.isoformat() if invited_user.created_at else ""
            }
        }

    # CASE 2: Authenticated user (Registered user or already logged-in user accepting universal/targeted invite)
    if not current_user:
        raise HTTPException(
            status_code=401,
            detail="Please sign in or register to accept this invitation."
        )

    if invited_user and not invited_user.is_guest and current_user.id != invited_user.id:
        raise HTTPException(
            status_code=403,
            detail="This invitation belongs to another account. Please sign in with the invited email or phone."
        )

    existing = db.query(GroupMember).filter(
        GroupMember.group_id == group.id,
        GroupMember.user_id == current_user.id
    ).first()

    if existing and existing.status == "active":
        return {
            "success": True,
            "already_member": True,
            "message": f"You are already a member of {group.name}!",
            "group_id": group.id,
            "group_name": group.name
        }

    if inv.status == "accepted" and not is_universal_share:
        raise HTTPException(status_code=400, detail="This invitation has already been accepted.")

    if existing:
        existing.status = "active"
        existing.joined_at = now
    else:
        db.add(GroupMember(
            group_id=group.id,
            user_id=current_user.id,
            role="member",
            status="active",
            joined_at=now
        ))

    if not is_universal_share:
        inv.status = "accepted"
        inv.accepted_at = now

    if inv.invited_by != current_user.id:
        create_notification_if_enabled(
            db=db,
            user_id=inv.invited_by,
            title=f"New Member Joined {group.name}",
            message=f"{current_user.full_name} accepted your invitation and joined '{group.name}'!",
            notif_type="group_invite",
            action_url=f"/groups/{group.id}",
            pref_field="group_updates",
            dedupe_key=f"grp_inv_acc:{inv.id}:{current_user.id}",
        )
    log_user_activity(
        db,
        current_user.id,
        "invitation_accepted",
        f"Accepted invitation and joined '{group.name}'",
        entity_type="invitation",
        entity_id=inv.id,
    )

    db.commit()

    return {
        "success": True,
        "already_member": False,
        "message": f"Successfully joined {group.name}!",
        "group_id": group.id,
        "group_name": group.name
    }


@router.post("/{token}/guest-join")
def guest_join_group(
    token: str,
    body: GuestJoinRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db)
):
    """
    Used for universal share links (without a pre-identified guest user).
    Creates or reuses guest identity (is_guest=1), creates GroupMember, sets HTTP-only cookie.
    """
    inv = db.query(GroupInvitation).filter(
        GroupInvitation.token == token.strip()
    ).first()

    if not inv:
        raise HTTPException(status_code=404, detail="Invitation not found or invalid link")

    group = db.query(Group).filter(Group.id == inv.group_id).first()
    if not group:
        raise HTTPException(status_code=404, detail="The group associated with this invitation no longer exists")

    now = datetime.datetime.utcnow()
    if inv.expires_at and inv.expires_at < now:
        raise HTTPException(status_code=400, detail="This invitation link has expired. Please request a new link from the group admin.")

    if inv.status == "cancelled":
        raise HTTPException(status_code=400, detail="This invitation has been cancelled by the group admin.")

    if inv.status in ["declined", "rejected"]:
        raise HTTPException(status_code=400, detail="This invitation was previously declined.")

    # If invitation already has a targeted guest user, accept cleanly with that user (no duplicates)
    if inv.invited_user_id:
        guest_user = db.query(User).filter(User.id == inv.invited_user_id, User.is_guest == True).first()
        if not guest_user:
            raise HTTPException(status_code=400, detail="Please sign in with your registered account to accept.")
        if inv.status == "accepted":
            raise HTTPException(status_code=400, detail="This invitation link has already been accepted.")
    else:
        guest_name = body.guest_name.strip() if body.guest_name else ""
        if not guest_name:
            raise HTTPException(status_code=400, detail="Please enter your name to join the group")
        guest_user, is_reg = identify_or_create_invited_user(
            db=db,
            invited_by_id=inv.invited_by,
            group_id=group.id,
            name=guest_name,
            phone=body.phone,
        )
        if is_reg:
            raise HTTPException(status_code=400, detail="An account with this phone already exists. Please sign in.")

    existing_mem = db.query(GroupMember).filter(
        GroupMember.group_id == group.id,
        GroupMember.user_id == guest_user.id
    ).first()
    if existing_mem:
        existing_mem.status = "active"
        existing_mem.joined_at = now
    else:
        db.add(GroupMember(
            group_id=group.id,
            user_id=guest_user.id,
            role="guest",
            status="active",
            joined_at=now
        ))

    is_universal_share = (inv.invited_user_id is None and inv.invitee_email is None and inv.invitee_phone is None)
    if not is_universal_share:
        inv.status = "accepted"
        inv.accepted_at = now

    if inv.invited_by:
        create_notification_if_enabled(
            db=db,
            user_id=inv.invited_by,
            title=f"New Guest Joined {group.name}",
            message=f"{guest_user.full_name} accepted your invitation and joined '{group.name}'!",
            notif_type="group_invite",
            action_url=f"/groups/{group.id}",
            pref_field="group_updates",
            dedupe_key=f"grp_inv_acc:{inv.id}:{guest_user.id}",
        )
    log_user_activity(
        db,
        guest_user.id,
        "invitation_accepted",
        f"Joined '{group.name}' via invitation link",
        entity_type="invitation",
        entity_id=inv.id,
    )

    db.commit()

    recovery_code = issue_guest_session(db, request, response, guest_user, invitation_id=inv.id)

    return {
        "success": True,
        "is_guest_session": True,
        "recovery_code": recovery_code,
        "user": {
            "id": guest_user.id,
            "full_name": guest_user.full_name,
            "email": mask_internal_email(guest_user.email, True),
            "phone": guest_user.phone,
            "is_guest": True,
            "is_active": True,
            "created_at": guest_user.created_at.isoformat() if guest_user.created_at else ""
        },
        "group_id": group.id,
        "group_name": group.name,
        "message": f"Welcome to {group.name}, {guest_user.full_name}!"
    }


@router.post("/guest/restore")
def restore_guest_session(
    body: GuestRestoreRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db)
):
    """
    Restores an expired guest session securely using the guest's Recovery Code
    without exposing account details or allowing account enumeration.
    """
    enforce_rate_limit(request, "guest_restore", max_requests=10, window_seconds=60)
    code = (body.recovery_code or "").strip().upper()
    if len(code) < 6:
        raise HTTPException(status_code=400, detail="Please enter a valid guest recovery code.")

    code_hash = hash_token(code)
    old_session = db.query(GuestSession).filter(
        GuestSession.recovery_code_hash == code_hash
    ).order_by(GuestSession.created_at.desc()).first()

    if not old_session:
        raise HTTPException(status_code=401, detail="Invalid recovery code. Ask your group admin for a fresh invite link.")

    guest_user = db.query(User).filter(
        User.id == old_session.user_id,
        User.is_guest == True,
        User.is_active == True,
    ).first()
    if not guest_user:
        raise HTTPException(status_code=401, detail="Guest access not found.")

    if body.phone and guest_user.phone and body.phone.strip() != guest_user.phone.strip():
        raise HTTPException(status_code=401, detail="Verification details do not match.")

    # Revoke old session row so recovery code is rotated (single-use)
    old_session.is_revoked = True
    db.flush()

    new_recovery_code = issue_guest_session(
        db=db,
        request=request,
        response=response,
        guest_user=guest_user,
        invitation_id=old_session.invitation_id,
    )

    return {
        "success": True,
        "is_guest_session": True,
        "recovery_code": new_recovery_code,
        "user": {
            "id": guest_user.id,
            "full_name": guest_user.full_name,
            "email": mask_internal_email(guest_user.email, True),
            "phone": guest_user.phone,
            "is_guest": True,
            "is_active": True,
            "created_at": guest_user.created_at.isoformat() if guest_user.created_at else ""
        },
        "message": f"Welcome back, {guest_user.full_name}! Your guest access has been restored."
    }


@router.post("/{token}/decline")
@router.post("/{token}/reject")
def decline_invitation(
    token: str,
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db)
):
    inv = db.query(GroupInvitation).filter(
        GroupInvitation.token == token.strip()
    ).first()

    if not inv:
        raise HTTPException(status_code=404, detail="Invitation not found")

    if inv.status == "accepted":
        raise HTTPException(status_code=400, detail="This invitation has already been accepted.")

    if inv.status == "cancelled":
        raise HTTPException(status_code=400, detail="This invitation has been cancelled.")

    is_universal_share = (
        inv.invited_user_id is None and inv.invitee_email is None and inv.invitee_phone is None
    )
    now = datetime.datetime.utcnow()

    if not is_universal_share:
        inv.status = "declined"
        inv.declined_at = now
        db.commit()

    invited_user = db.query(User).filter(User.id == inv.invited_user_id).first() if inv.invited_user_id else None
    decliner_name = (
        (current_user.full_name if current_user else None)
        or (invited_user.full_name if invited_user else None)
        or inv.invitee_name
        or "Your friend"
    )

    if inv.invited_by and (not current_user or inv.invited_by != current_user.id):
        group = db.query(Group).filter(Group.id == inv.group_id).first()
        group_name = group.name if group else "Group"
        create_notification_if_enabled(
            db=db,
            user_id=inv.invited_by,
            title="Invitation Declined",
            message=f"{decliner_name} declined the invitation to join '{group_name}'.",
            notif_type="group_invite",
            action_url=f"/groups/{inv.group_id}",
            pref_field="group_updates",
            dedupe_key=f"grp_inv_dec:{inv.id}",
        )
        if current_user:
            log_user_activity(
                db,
                current_user.id,
                "invitation_declined",
                f"Declined invitation to '{group_name}'",
                entity_type="invitation",
                entity_id=inv.id,
            )
        db.commit()

    return {
        "success": True,
        "message": "Invitation declined. You have not been added to the group."
    }


@router.post("/{token}/cancel")
def cancel_invitation_by_token(
    token: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    inv = db.query(GroupInvitation).filter(GroupInvitation.token == token.strip()).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Invitation not found")

    mem = db.query(GroupMember).filter(
        GroupMember.group_id == inv.group_id,
        GroupMember.user_id == current_user.id,
        GroupMember.status == "active"
    ).first()
    if not mem or (mem.role != "admin" and inv.invited_by != current_user.id):
        raise HTTPException(status_code=403, detail="Not authorized to cancel this invitation")

    inv.status = "cancelled"
    log_user_activity(
        db,
        current_user.id,
        "invitation_cancelled",
        f"Cancelled group invitation #{inv.id}",
        entity_type="invitation",
        entity_id=inv.id,
    )
    db.commit()
    return {"success": True, "message": "Invitation cancelled successfully"}


@router.delete("/{invitation_id}")
def cancel_invitation(
    invitation_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    inv = db.query(GroupInvitation).filter(GroupInvitation.id == invitation_id).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Invitation not found")

    mem = db.query(GroupMember).filter(
        GroupMember.group_id == inv.group_id,
        GroupMember.user_id == current_user.id,
        GroupMember.status == "active"
    ).first()
    if not mem or (mem.role != "admin" and inv.invited_by != current_user.id):
        raise HTTPException(status_code=403, detail="Not authorized to cancel this invitation")

    inv.status = "cancelled"
    log_user_activity(
        db,
        current_user.id,
        "invitation_cancelled",
        f"Cancelled group invitation #{inv.id}",
        entity_type="invitation",
        entity_id=inv.id,
    )
    db.commit()
    return {"success": True, "message": "Invitation cancelled successfully"}
