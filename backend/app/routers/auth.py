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
    Notification
)
from app.schemas.schemas import (
    UserCreate,
    UserLogin,
    UserOut,
    TokenResponse,
    ChangePasswordRequest,
    UpdateProfileRequest,
    ForgotPasswordRequest,
    ResetPasswordRequest
)
import secrets
import datetime
from app.utils.security import (
    hash_password,
    verify_password,
    create_access_token,
    hash_token,
    clear_guest_session_cookie,
    GUEST_COOKIE_NAME,
)
from app.dependencies.auth import get_current_user
from app.routers.dashboard import DEFAULT_EXPENSE_CATEGORIES, DEFAULT_INCOME_CATEGORIES

router = APIRouter(prefix="/api/auth", tags=["Authentication & Profile"])


@router.post("/register", response_model=TokenResponse)
def register(user_in: UserCreate, request: Request, response: Response, db: Session = Depends(get_db)):
    clear_guest_session_cookie(response, request)
    # Check if user already exists
    existing = db.query(User).filter(User.email == user_in.email.lower().strip()).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An account with this email address already exists"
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
        is_active=True
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    # Automatically seed personal categories for this new user
    for cat in DEFAULT_EXPENSE_CATEGORIES:
        db.add(ExpenseCategory(user_id=user.id, name=cat["name"], icon=cat["icon"], color=cat["color"]))
    for cat in DEFAULT_INCOME_CATEGORIES:
        db.add(IncomeCategory(user_id=user.id, name=cat["name"], icon=cat["icon"], color=cat["color"]))
    db.commit()

    # Check for invitation token to automatically join group
    if user_in.invitation_token:
        inv = db.query(GroupInvitation).filter(
            GroupInvitation.token == user_in.invitation_token.strip(),
            GroupInvitation.status == "pending"
        ).first()
        if inv:
            is_universal = (inv.invitee_email is None and inv.invitee_phone is None)
            if not is_universal:
                inv.status = "accepted"
                inv.accepted_at = datetime.datetime.utcnow()

            # Add member if not already added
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
                db.add(Notification(
                    user_id=user.id,
                    title=f"Joined {group_name}",
                    message=f"You successfully joined {group_name} through your invitation link!",
                    type="group_invite"
                ))
                if inv.invited_by != user.id:
                    db.add(Notification(
                        user_id=inv.invited_by,
                        title=f"New Member Joined {group_name}",
                        message=f"{user.full_name} accepted your invitation and joined '{group_name}'!",
                        type="group_invite"
                    ))
            db.commit()

    # Generate JWT access token
    access_token = create_access_token(data={"sub": str(user.id), "email": user.email})

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        user=user
    )


@router.post("/login", response_model=TokenResponse)
def login(credentials: UserLogin, request: Request, response: Response, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == credentials.email.lower().strip()).first()
    if not user or user.is_guest or not verify_password(credentials.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(status_code=400, detail="Account is deactivated")

    clear_guest_session_cookie(response, request)
    access_token = create_access_token(data={"sub": str(user.id), "email": user.email})

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        user=user
    )


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    """Revokes active HTTP-only guest session (if present) and clears cookie."""
    raw_cookie = request.cookies.get(GUEST_COOKIE_NAME)
    if raw_cookie:
        token_hash = hash_token(raw_cookie.strip())
        gs = db.query(GuestSession).filter(GuestSession.session_token_hash == token_hash).first()
        if gs:
            gs.is_revoked = True
            db.commit()
    clear_guest_session_cookie(response, request)
    return {"success": True, "message": "Signed out cleanly"}


@router.get("/me", response_model=UserOut)
def get_profile(current_user: User = Depends(get_current_user)):
    return current_user


@router.put("/profile", response_model=UserOut)
def update_profile(
    body: UpdateProfileRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    current_user.full_name = body.full_name.strip()
    if body.phone is not None:
        current_user.phone = body.phone.strip()
    db.commit()
    db.refresh(current_user)
    return current_user


@router.put("/change-password")
def change_password(
    body: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if not verify_password(body.current_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Current password does not match")

    if len(body.new_password) < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters")

    current_user.hashed_password = hash_password(body.new_password)
    db.commit()
    return {"message": "Password changed successfully"}


@router.post("/forgot-password")
def forgot_password(body: ForgotPasswordRequest, db: Session = Depends(get_db)):
    email = body.email.lower().strip()
    user = db.query(User).filter(User.email == email).first()
    if not user:
        raise HTTPException(
            status_code=404,
            detail="No account found with this email address"
        )

    # Generate a user-friendly 6-character reset code
    reset_code = secrets.token_hex(3).upper()

    return {
        "message": f"Reset code generated for {email}. Use code {reset_code} to reset your password.",
        "reset_code": reset_code,
        "email": email
    }


@router.post("/reset-password")
def reset_password(body: ResetPasswordRequest, db: Session = Depends(get_db)):
    email = body.email.lower().strip()
    user = db.query(User).filter(User.email == email).first()
    if not user:
        raise HTTPException(status_code=404, detail="No account found with this email address")

    if not body.reset_token or len(body.reset_token.strip()) < 4:
        raise HTTPException(status_code=400, detail="Invalid reset code or token")

    if len(body.new_password) < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters")

    user.hashed_password = hash_password(body.new_password)
    db.commit()

    return {
        "message": "Password successfully reset! You can now sign in with your new password.",
        "email": email
    }

