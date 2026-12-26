import datetime
from typing import Optional
from fastapi import Depends, HTTPException, status, Header, Query, Request
from sqlalchemy.orm import Session
from app.config import settings
from app.database import get_db
from app.models.models import User, GuestSession, UserSession
from app.utils.security import decode_access_token, hash_token, GUEST_COOKIE_NAME


def is_user_admin(user: Optional[User]) -> bool:
    if not user or not getattr(user, "is_active", False) or getattr(user, "is_guest", False):
        return False
    if bool(getattr(user, "is_admin", False)):
        return True
    email = (getattr(user, "email", "") or "").strip().lower()
    return bool(email and email in settings.admin_email_set)


def _resolve_user_from_jwt(token: str, db: Session) -> Optional[User]:
    payload = decode_access_token(token)
    if payload is None:
        return None

    sub = payload.get("sub")
    if sub is None:
        return None

    user = None
    if str(sub).isdigit():
        user = db.query(User).filter(User.id == int(sub)).first()
    else:
        user = db.query(User).filter(User.email == str(sub).lower().strip()).first()

    if user is None and "user_id" in payload:
        user = db.query(User).filter(User.id == int(payload["user_id"])).first()

    if user is not None and not user.is_active:
        return None

    # Check active login session revocation when token carries a session jti
    jti = payload.get("jti")
    if user and jti:
        sess = db.query(UserSession).filter(UserSession.jti == str(jti)).first()
        if sess:
            now = datetime.datetime.utcnow()
            if sess.is_revoked or sess.expires_at < now:
                return None
            if not sess.last_active_at or (now - sess.last_active_at).total_seconds() > 300:
                sess.last_active_at = now
                try:
                    db.commit()
                except Exception:
                    db.rollback()

    return user


def _resolve_guest_from_cookie(request: Request, db: Session) -> tuple[Optional[User], Optional[str]]:
    """
    Validates HTTP-only guest session cookie against guest_sessions table.
    Returns (user, error_reason).
    """
    raw_cookie = request.cookies.get(GUEST_COOKIE_NAME)
    if not raw_cookie:
        return None, None

    token_hash = hash_token(raw_cookie.strip())
    gs = db.query(GuestSession).filter(GuestSession.session_token_hash == token_hash).first()
    if not gs:
        return None, "Invalid guest session"

    now = datetime.datetime.utcnow()
    if gs.is_revoked or gs.expires_at < now:
        return None, "Guest session expired"

    user = db.query(User).filter(User.id == gs.user_id, User.is_guest == True).first()
    if not user or not user.is_active:
        return None, "Guest account not found or inactive"

    # Update last_seen_at periodically (every 5 minutes)
    if not gs.last_seen_at or (now - gs.last_seen_at).total_seconds() > 300:
        gs.last_seen_at = now
        try:
            db.commit()
        except Exception:
            db.rollback()

    return user, None


def get_current_user(
    request: Request,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )

    if authorization and authorization.startswith("Bearer "):
        token = authorization.split(" ")[1]
        user = _resolve_user_from_jwt(token, db)
        if user is None:
            raise credentials_exception
        if not user.is_active:
            raise HTTPException(status_code=400, detail="Inactive user account")
        return user

    # Fall back to HTTP-only Guest Session Cookie
    guest_user, guest_err = _resolve_guest_from_cookie(request, db)
    if guest_user:
        return guest_user
    if guest_err == "Guest session expired":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Guest session expired",
        )

    raise credentials_exception


def get_current_user_from_header_or_query(
    request: Request,
    authorization: Optional[str] = Header(None),
    token: Optional[str] = Query(None),
    db: Session = Depends(get_db)
) -> User:
    """Extracts user from Bearer header, ?token= query parameter, or HTTP-only guest session cookie."""
    raw_token = None
    if authorization and authorization.startswith("Bearer "):
        raw_token = authorization.split(" ")[1]
    elif token:
        raw_token = token.strip()

    if raw_token:
        user = _resolve_user_from_jwt(raw_token, db)
        if not user or not user.is_active:
            raise HTTPException(status_code=401, detail="User account not found or inactive")
        return user

    guest_user, guest_err = _resolve_guest_from_cookie(request, db)
    if guest_user:
        return guest_user

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=guest_err or "Authentication required",
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_optional_current_user(
    request: Request,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db)
) -> Optional[User]:
    """Extracts user if valid Bearer token or guest session cookie is provided, otherwise returns None."""
    if authorization and authorization.startswith("Bearer "):
        try:
            token = authorization.split(" ")[1]
            user = _resolve_user_from_jwt(token, db)
            if user and user.is_active:
                return user
        except Exception:
            pass

    try:
        guest_user, _ = _resolve_guest_from_cookie(request, db)
        if guest_user:
            return guest_user
    except Exception:
        pass

    return None


def require_registered_user(current_user: User = Depends(get_current_user)) -> User:
    """Restricts personal-finance endpoints strictly to registered (non-guest) users."""
    if current_user.is_guest:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Guest access is limited to invited groups and shared group balances.",
        )
    return current_user


def require_admin_user(current_user: User = Depends(require_registered_user)) -> User:
    """Strictly enforces platform administrator authorization."""
    if not is_user_admin(current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator privileges are required to access this resource.",
        )
    return current_user
