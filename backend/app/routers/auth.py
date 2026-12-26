from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status, Request, Response
from sqlalchemy.orm import Session
from sqlalchemy import func
from app.database import get_db
from app.models.models import (
    User,
    ExpenseCategory,
    IncomeCategory,
    Group,
    GroupMember,
    GroupInvitation,
    GuestSession,
    UserSession,
    UserActivityLog,
    Notification,
    PasswordResetToken,
)
from app.schemas.schemas import (
    UserCreate,
    UserLogin,
    UserOut,
    TokenResponse,
    ChangePasswordRequest,
    UpdateProfileRequest,
    ForgotPasswordRequest,
    ResetPasswordRequest,
    GoogleAuthRequest,
    GoogleConfigOut
)
from app.config import settings
import hmac
import jwt
from jwt import PyJWKClient
import smtplib
import secrets
import datetime
from email.message import EmailMessage
from app.utils.security import (
    hash_password,
    verify_password,
    create_access_token,
    decode_access_token,
    hash_token,
    clear_guest_session_cookie,
    GUEST_COOKIE_NAME,
)
from app.dependencies.auth import get_current_user, is_user_admin
from app.routers.dashboard import DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES
from app.services.activity_service import log_user_activity, create_notification_if_enabled
from app.services.rate_limiter import enforce_rate_limit
from app.services.vault_service import get_runtime_integration_values

router = APIRouter(prefix="/api/auth", tags=["Authentication & Profile"])

_GOOGLE_JWKS_CLIENT = PyJWKClient("https://www.googleapis.com/oauth2/v3/certs")


def _serialize_user(user: User) -> UserOut:
    return UserOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        phone=user.phone,
        is_active=bool(user.is_active),
        is_guest=bool(user.is_guest),
        is_admin=is_user_admin(user),
        auth_provider=user.auth_provider or "local",
        profile_image=user.profile_image,
        created_at=user.created_at,
    )


def _extract_ip_and_device(request: Request) -> tuple[Optional[str], str]:
    xff = request.headers.get("x-forwarded-for", "")
    ip = xff.split(",")[0].strip() if xff else (request.client.host if getattr(request, "client", None) else None)
    ua = (request.headers.get("user-agent") or "FinMate Client").strip()[:255]
    return ip, ua


def _issue_session_token(db: Session, user: User, request: Request, action: str = "login") -> str:
    jti = secrets.token_hex(16)
    expires_at = datetime.datetime.utcnow() + datetime.timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    ip, ua = _extract_ip_and_device(request)
    db.add(UserSession(
        user_id=user.id,
        jti=jti,
        device_info=ua,
        ip_address=ip,
        is_revoked=False,
        expires_at=expires_at,
    ))
    log_user_activity(
        db,
        user.id,
        action,
        f"Signed in ({ua[:70]})" if "login" in action else "Registered new account",
        entity_type="session",
        ip_address=ip,
    )
    db.commit()
    return create_access_token(data={"sub": str(user.id), "email": user.email, "jti": jti})


def _current_jti_from_request(request: Request) -> Optional[str]:
    auth_hdr = request.headers.get("authorization", "")
    if auth_hdr.startswith("Bearer "):
        payload = decode_access_token(auth_hdr.split(" ", 1)[1].strip())
        if payload:
            return payload.get("jti")
    return None


def _seed_default_categories(db: Session, user_id: int):
    has_exp = db.query(ExpenseCategory).filter(ExpenseCategory.user_id == user_id).first()
    if not has_exp:
        for cat in DEFAULT_EXPENSE_CATEGORIES:
            db.add(ExpenseCategory(user_id=user_id, name=cat["name"], icon=cat["icon"], color=cat["color"]))
    has_inc = db.query(IncomeCategory).filter(IncomeCategory.user_id == user_id).first()
    if not has_inc:
        for cat in DEFAULT_INCOME_CATEGORIES:
            db.add(IncomeCategory(user_id=user_id, name=cat["name"], icon=cat["icon"], color=cat["color"]))
    db.commit()


def _attach_user_to_invitation(db: Session, user: User, invitation_token: str | None):
    if not invitation_token:
        return
    inv = db.query(GroupInvitation).filter(
        GroupInvitation.token == invitation_token.strip(),
        GroupInvitation.status == "pending"
    ).first()
    if not inv:
        return

    is_universal = (inv.invitee_email is None and inv.invitee_phone is None)
    if not is_universal:
        inv.status = "accepted"
        inv.accepted_at = datetime.datetime.utcnow()

    existing_member = db.query(GroupMember).filter(
        GroupMember.group_id == inv.group_id,
        GroupMember.user_id == user.id
    ).first()
    if not existing_member:
        db.add(GroupMember(
            group_id=inv.group_id,
            user_id=user.id,
            role="member",
            status="active",
            joined_at=datetime.datetime.utcnow()
        ))
        group = db.query(Group).filter(Group.id == inv.group_id).first()
        group_name = group.name if group else "Group"
        create_notification_if_enabled(
            db=db,
            user_id=user.id,
            title=f"Joined {group_name}",
            message=f"You successfully joined {group_name} through your invitation link!",
            notif_type="group_invite",
            action_url=f"/groups/{inv.group_id}",
            pref_field="group_updates",
            dedupe_key=f"inv_self_join:{inv.group_id}:{user.id}",
        )
        log_user_activity(
            db,
            user.id,
            "invitation_accepted",
            f"Joined group '{group_name}' via invitation link",
            entity_type="group",
            entity_id=inv.group_id,
        )
        if inv.invited_by != user.id:
            create_notification_if_enabled(
                db=db,
                user_id=inv.invited_by,
                title=f"New Member Joined {group_name}",
                message=f"{user.full_name} accepted your invitation and joined '{group_name}'!",
                notif_type="group_invite",
                action_url=f"/groups/{inv.group_id}",
                pref_field="group_updates",
                dedupe_key=f"inv_join_notify:{inv.group_id}:{user.id}",
            )
    db.commit()


def verify_google_id_token(id_token: str, expected_client_id: str) -> dict:
    """
    Cryptographically validates a Google Identity Services ID token against Google's OIDC JWKS.
    Verifies RS256 signature, audience, issuer, expiration, and verified email.
    """
    try:
        signing_key = _GOOGLE_JWKS_CLIENT.get_signing_key_from_jwt(id_token)
        payload = jwt.decode(
            id_token,
            signing_key.key,
            algorithms=["RS256"],
            audience=expected_client_id,
            options={"require": ["exp", "iat", "sub", "email"]},
        )
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid or expired Google credential: {str(exc)}"
        )

    issuer = payload.get("iss", "")
    if issuer not in ("accounts.google.com", "https://accounts.google.com"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Google token issuer")
    if not payload.get("email_verified", False):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Google email address is not verified")
    return payload


@router.post("/register", response_model=TokenResponse)
def register(user_in: UserCreate, request: Request, response: Response, db: Session = Depends(get_db)):
    enforce_rate_limit(request, "auth_register", max_requests=25, window_seconds=60)
    clear_guest_session_cookie(response, request)
    # Check if user already exists
    existing = db.query(User).filter(User.email == user_in.email.lower().strip()).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An account with this email address already exists"
        )

    if len(user_in.password or "") < 8:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password must be at least 8 characters long",
        )
    # Hash password and create user with strictly sequential ID
    hashed = hash_password(user_in.password)
    next_id = (db.query(func.max(User.id)).scalar() or 0) + 1
    user = User(
        id=next_id,
        full_name=user_in.full_name.strip(),
        email=user_in.email.lower().strip(),
        phone=user_in.phone.strip() if user_in.phone else None,
        hashed_password=hashed,
        utm_source=(user_in.utm_source or "").strip()[:120] or None,
        utm_medium=(user_in.utm_medium or "").strip()[:120] or None,
        utm_campaign=(user_in.utm_campaign or "").strip()[:120] or None,
        referral_code=(user_in.referral_code or "").strip()[:80] or None,
        is_active=True
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    _seed_default_categories(db, user.id)
    _attach_user_to_invitation(db, user, user_in.invitation_token)

    access_token = _issue_session_token(db, user, request, action="register")

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        user=_serialize_user(user),
    )


@router.post("/login", response_model=TokenResponse)
def login(credentials: UserLogin, request: Request, response: Response, db: Session = Depends(get_db)):
    enforce_rate_limit(request, "auth_login", max_requests=30, window_seconds=60)
    user = db.query(User).filter(User.email == credentials.email.lower().strip()).first()
    if not user or user.is_guest:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if not user.hashed_password:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="This account uses Google Sign-In. Please continue with Google or reset your password.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if not verify_password(credentials.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(status_code=400, detail="Account is deactivated")

    clear_guest_session_cookie(response, request)
    access_token = _issue_session_token(db, user, request, action="login")

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        user=_serialize_user(user),
    )


@router.get("/google/config", response_model=GoogleConfigOut)
def google_oauth_config(db: Session = Depends(get_db)):
    """Returns whether Google OAuth is configured and exposes ONLY the public Client ID."""
    vault_cfg = get_runtime_integration_values(db, "google_oauth")
    cid = (vault_cfg.get("client_id") or settings.GOOGLE_CLIENT_ID or "").strip()
    return GoogleConfigOut(enabled=bool(cid), client_id=cid or None)


@router.post("/google", response_model=TokenResponse)
def google_auth(
    payload: GoogleAuthRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db)
):
    """Verifies Google ID token, avoids duplicate users, and issues FinMate JWT session."""
    enforce_rate_limit(request, "auth_google", max_requests=30, window_seconds=60)
    vault_cfg = get_runtime_integration_values(db, "google_oauth")
    client_id = (vault_cfg.get("client_id") or settings.GOOGLE_CLIENT_ID or "").strip()
    if not client_id:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google OAuth is not configured on the server. Set GOOGLE_CLIENT_ID in environment variables."
        )

    claims = verify_google_id_token(payload.id_token, client_id)
    sub = str(claims["sub"])
    email = claims["email"].lower().strip()
    full_name = (claims.get("name") or email.split("@")[0] or "FinMate User").strip()
    picture = claims.get("picture")

    # 1. Identify user by Google subject or existing email (prevents duplicate accounts)
    user = db.query(User).filter(User.google_sub == sub).first()
    if not user:
        user = db.query(User).filter(User.email == email).first()

    if user:
        if not user.is_active:
            raise HTTPException(status_code=400, detail="Account is deactivated")
        user.google_sub = sub
        if user.is_guest:
            user.is_guest = False
            user.auth_provider = "google"
        if not user.auth_provider or user.auth_provider == "guest":
            user.auth_provider = "google"
        if picture and not user.profile_image:
            user.profile_image = picture
        if not user.full_name and full_name:
            user.full_name = full_name
        db.commit()
        db.refresh(user)
        _seed_default_categories(db, user.id)
    else:
        next_id = (db.query(func.max(User.id)).scalar() or 0) + 1
        user = User(
            id=next_id,
            full_name=full_name,
            email=email,
            google_sub=sub,
            auth_provider="google",
            hashed_password=None,
            profile_image=picture,
            is_active=True,
            is_guest=False,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        _seed_default_categories(db, user.id)

    _attach_user_to_invitation(db, user, payload.invitation_token)
    clear_guest_session_cookie(response, request)

    access_token = _issue_session_token(db, user, request, action="google_login")
    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        user=_serialize_user(user),
    )


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    """Revokes active JWT session (if jti present) and HTTP-only guest session cookie."""
    jti = _current_jti_from_request(request)
    if jti:
        sess = db.query(UserSession).filter(UserSession.jti == jti).first()
        if sess:
            sess.is_revoked = True
            log_user_activity(db, sess.user_id, "logout", "Signed out from session", entity_type="session")
            db.commit()

    raw_cookie = request.cookies.get(GUEST_COOKIE_NAME)
    if raw_cookie:
        token_hash = hash_token(raw_cookie.strip())
        gs = db.query(GuestSession).filter(GuestSession.session_token_hash == token_hash).first()
        if gs:
            gs.is_revoked = True
            db.commit()
    clear_guest_session_cookie(response, request)
    return {"success": True, "message": "Signed out cleanly"}


@router.get("/sessions")
def get_active_sessions(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    curr_jti = _current_jti_from_request(request)
    now = datetime.datetime.utcnow()
    rows = (
        db.query(UserSession)
        .filter(
            UserSession.user_id == current_user.id,
            UserSession.is_revoked == False,
            UserSession.expires_at >= now,
        )
        .order_by(UserSession.last_active_at.desc(), UserSession.id.desc())
        .all()
    )
    return [
        {
            "id": s.id,
            "device_info": s.device_info or "Web Browser",
            "ip_address": s.ip_address or "Unknown",
            "is_current": bool(curr_jti and s.jti == curr_jti),
            "last_active_at": s.last_active_at.strftime("%b %d, %Y - %I:%M %p") if s.last_active_at else "",
            "created_at": s.created_at.strftime("%b %d, %Y - %I:%M %p") if s.created_at else "",
        }
        for s in rows
    ]


@router.post("/sessions/revoke-others")
def revoke_other_sessions(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    curr_jti = _current_jti_from_request(request)
    q = db.query(UserSession).filter(
        UserSession.user_id == current_user.id,
        UserSession.is_revoked == False,
    )
    if curr_jti:
        q = q.filter(UserSession.jti != curr_jti)
    revoked_count = q.update({"is_revoked": True}, synchronize_session=False)
    log_user_activity(
        db,
        current_user.id,
        "sessions_revoked_others",
        f"Logged out from {revoked_count} other device session(s)",
        entity_type="session",
    )
    db.commit()
    return {"message": f"Revoked {revoked_count} other session(s)", "revoked_count": revoked_count}


@router.post("/sessions/{session_id}/revoke")
def revoke_single_session(
    session_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sess = db.query(UserSession).filter(
        UserSession.id == session_id,
        UserSession.user_id == current_user.id,
    ).first()
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    sess.is_revoked = True
    log_user_activity(
        db,
        current_user.id,
        "session_revoked",
        f"Revoked session ({sess.device_info or 'Device'})",
        entity_type="session",
        entity_id=sess.id,
    )
    db.commit()
    return {"message": "Session revoked"}


@router.get("/activity")
def get_account_activity(
    page: int = 1,
    limit: int = 30,
    category_filter: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    safe_page = max(1, page)
    safe_limit = min(max(1, limit), 100)
    q = db.query(UserActivityLog).filter(UserActivityLog.user_id == current_user.id)
    cf = (category_filter or "").strip().lower()
    if cf == "auth":
        q = q.filter(UserActivityLog.action.in_(["login", "register", "google_login", "logout"]))
    elif cf == "security":
        q = q.filter(UserActivityLog.action.in_(["password_changed", "password_reset", "session_revoked", "sessions_revoked_others"]))
    elif cf == "expense":
        q = q.filter(UserActivityLog.entity_type.in_(["expense", "group_expense", "recurring_expense", "budget", "savings_goal", "income"]))
    elif cf == "group":
        q = q.filter(UserActivityLog.entity_type.in_(["group", "invitation"]))
    elif cf == "settlement":
        q = q.filter(UserActivityLog.entity_type == "settlement")

    rows = (
        q.order_by(UserActivityLog.created_at.desc(), UserActivityLog.id.desc())
        .offset((safe_page - 1) * safe_limit)
        .limit(safe_limit)
        .all()
    )
    return [
        {
            "id": r.id,
            "actor_name": current_user.full_name,
            "action": r.action,
            "entity_type": r.entity_type,
            "entity_id": r.entity_id,
            "summary": r.summary,
            "ip_address": r.ip_address,
            "created_at": r.created_at.strftime("%b %d, %Y - %I:%M %p") if r.created_at else "",
        }
        for r in rows
    ]


@router.get("/me", response_model=UserOut)
def get_profile(current_user: User = Depends(get_current_user)):
    return _serialize_user(current_user)


@router.put("/profile", response_model=UserOut)
def update_profile(
    body: UpdateProfileRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    clean_name = (body.full_name or "").strip()
    if not clean_name or len(clean_name) > 100:
        raise HTTPException(status_code=400, detail="Full name must be between 1 and 100 characters")
    current_user.full_name = clean_name
    if body.phone is not None:
        current_user.phone = body.phone.strip()[:30]
    db.commit()
    db.refresh(current_user)
    return _serialize_user(current_user)


@router.put("/change-password")
def change_password(
    body: ChangePasswordRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if not current_user.hashed_password:
        raise HTTPException(status_code=400, detail="Account uses Google Sign-In. Use Forgot/Reset password to set a local password.")
    if not verify_password(body.current_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Current password does not match")

    if not body.new_password or len(body.new_password.strip()) < 8:
        raise HTTPException(status_code=400, detail="New password must be at least 8 characters")
    if verify_password(body.new_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="New password must be different from your current password")

    current_user.hashed_password = hash_password(body.new_password)
    curr_jti = _current_jti_from_request(request)
    revoke_q = db.query(UserSession).filter(
        UserSession.user_id == current_user.id,
        UserSession.is_revoked == False,
    )
    if curr_jti:
        revoke_q = revoke_q.filter(UserSession.jti != curr_jti)
    revoked_others = revoke_q.update({"is_revoked": True}, synchronize_session=False)

    ip, _ = _extract_ip_and_device(request)
    log_user_activity(
        db,
        current_user.id,
        "password_changed",
        f"Updated account password and signed out {revoked_others} other session(s)",
        entity_type="security",
        ip_address=ip,
    )
    create_notification_if_enabled(
        db=db,
        user_id=current_user.id,
        title="Account Password Changed",
        message=f"Your FinMate password was updated cleanly. {revoked_others} other device session(s) were signed out.",
        notif_type="security",
        action_url="/profile",
        dedupe_key=f"pwd_changed:{datetime.datetime.utcnow().strftime('%Y-%m-%d-%H-%M')}",
    )
    db.commit()
    return {"message": "Password changed successfully", "revoked_other_sessions": revoked_others}


def _send_reset_code_email(db: Session, to_email: str, full_name: str, reset_code: str) -> bool:
    """Dispatches a password reset verification code using encrypted SMTP vault config if enabled."""
    try:
        smtp_cfg = get_runtime_integration_values(db, "smtp_email")
        host = (smtp_cfg.get("smtp_host") or "").strip()
        from_email = (smtp_cfg.get("smtp_from_email") or "").strip()
        if not host or not from_email:
            return False
        port = int(smtp_cfg.get("smtp_port") or 587)
        username = (smtp_cfg.get("smtp_username") or "").strip()
        password = (smtp_cfg.get("smtp_password") or "").strip()

        msg = EmailMessage()
        msg["Subject"] = "FinMate Password Reset Verification Code"
        msg["From"] = from_email
        msg["To"] = to_email
        msg.set_content(
            f"Hi {full_name or 'there'},\n\n"
            f"Your FinMate password reset verification code is: {reset_code}\n"
            f"This code expires in 15 minutes and can only be used once.\n\n"
            f"If you did not request this reset, you can safely ignore this message.\n"
        )
        with smtplib.SMTP(host, port, timeout=8) as server:
            server.ehlo()
            if port in (587, 25):
                try:
                    server.starttls()
                    server.ehlo()
                except Exception:
                    pass
            if username and password:
                server.login(username, password)
            server.send_message(msg)
        return True
    except Exception:
        return False


@router.post("/forgot-password")
def forgot_password(body: ForgotPasswordRequest, request: Request, db: Session = Depends(get_db)):
    enforce_rate_limit(request, "auth_forgot", max_requests=10, window_seconds=60)
    email = body.email.lower().strip()
    generic_msg = "If an account exists for that email address, a verification code has been sent."
    user = db.query(User).filter(User.email == email).first()
    if not user or not user.is_active or user.is_guest:
        return {"message": generic_msg, "email": email}

    # Invalidate prior unused reset tokens for this account
    now = datetime.datetime.utcnow()
    db.query(PasswordResetToken).filter(
        PasswordResetToken.user_id == user.id,
        PasswordResetToken.is_used == False,
    ).update({"is_used": True, "used_at": now}, synchronize_session=False)

    reset_code = secrets.token_hex(4).upper()
    db.add(
        PasswordResetToken(
            user_id=user.id,
            token_hash=hash_token(reset_code),
            attempts=0,
            is_used=False,
            expires_at=now + datetime.timedelta(minutes=15),
        )
    )
    ip, _ = _extract_ip_and_device(request)
    log_user_activity(
        db,
        user.id,
        "password_reset_requested",
        "Requested password reset verification code",
        entity_type="security",
        ip_address=ip,
    )
    db.commit()

    email_sent = _send_reset_code_email(db, email, user.full_name, reset_code)
    resp = {"message": generic_msg, "email": email}
    # Never expose reset verification codes over HTTP in production
    if not settings.is_production and not email_sent:
        resp["reset_code"] = reset_code
        resp["message"] = f"Development mode: verification code issued for {email}."
    return resp


@router.post("/reset-password")
def reset_password(body: ResetPasswordRequest, request: Request, db: Session = Depends(get_db)):
    enforce_rate_limit(request, "auth_reset", max_requests=10, window_seconds=60)
    email = body.email.lower().strip()
    submitted_code = (body.reset_token or "").strip().upper()
    if len(submitted_code) < 6:
        raise HTTPException(status_code=400, detail="Invalid or expired verification code")

    if not body.new_password or len(body.new_password.strip()) < 8:
        raise HTTPException(status_code=400, detail="New password must be at least 8 characters")

    user = db.query(User).filter(User.email == email).first()
    if not user or not user.is_active or user.is_guest:
        raise HTTPException(status_code=400, detail="Invalid or expired verification code")

    now = datetime.datetime.utcnow()
    tok = (
        db.query(PasswordResetToken)
        .filter(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.is_used == False,
        )
        .order_by(PasswordResetToken.created_at.desc(), PasswordResetToken.id.desc())
        .first()
    )
    if not tok or tok.expires_at < now or (tok.attempts or 0) >= 5:
        if tok and not tok.is_used:
            tok.is_used = True
            db.commit()
        raise HTTPException(status_code=400, detail="Invalid or expired verification code")

    submitted_hash = hash_token(submitted_code)
    if not hmac.compare_digest(tok.token_hash, submitted_hash):
        tok.attempts = (tok.attempts or 0) + 1
        if tok.attempts >= 5:
            tok.is_used = True
        db.commit()
        raise HTTPException(status_code=400, detail="Invalid or expired verification code")

    tok.is_used = True
    tok.used_at = now
    user.hashed_password = hash_password(body.new_password)
    db.query(UserSession).filter(
        UserSession.user_id == user.id,
        UserSession.is_revoked == False,
    ).update({"is_revoked": True}, synchronize_session=False)
    ip, _ = _extract_ip_and_device(request)
    log_user_activity(
        db,
        user.id,
        "password_reset",
        "Password reset via verified recovery code; all previous sessions invalidated",
        entity_type="security",
        ip_address=ip,
    )
    db.commit()

    return {
        "message": "Password successfully reset! You can now sign in with your new password.",
        "email": email
    }

