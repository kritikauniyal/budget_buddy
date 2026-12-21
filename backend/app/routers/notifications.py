from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.database import get_db
from app.models.models import Notification, User
from app.dependencies.auth import get_current_user
from app.services.activity_service import get_or_create_notification_prefs
from app.services.smart_alerts import evaluate_budget_alerts

router = APIRouter(prefix="/api/notifications", tags=["Notifications & Preferences"])


class NotificationOut(BaseModel):
    id: int
    title: str
    message: str
    type: str
    action_url: Optional[str] = None
    is_read: bool
    created_at: str


class NotificationPreferenceIn(BaseModel):
    pending_reminders: Optional[bool] = None
    budget_alerts: Optional[bool] = None
    savings_alerts: Optional[bool] = None
    group_updates: Optional[bool] = None
    settlement_updates: Optional[bool] = None
    recurring_alerts: Optional[bool] = None
    unusual_spending_alerts: Optional[bool] = None


class NotificationPreferenceOut(BaseModel):
    pending_reminders: bool
    budget_alerts: bool
    savings_alerts: bool
    group_updates: bool
    settlement_updates: bool
    recurring_alerts: bool
    unusual_spending_alerts: bool


@router.get("", response_model=List[NotificationOut])
def get_notifications(
    unread_only: bool = Query(False),
    type_filter: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(100, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user = current_user
    if not user.is_guest:
        try:
            evaluate_budget_alerts(db, user.id)
        except Exception:
            pass

    q = db.query(Notification).filter(Notification.user_id == user.id)
    if unread_only:
        q = q.filter(Notification.is_read == False)
    if type_filter:
        q = q.filter(Notification.type == type_filter)

    offset = (page - 1) * limit
    notes = q.order_by(Notification.created_at.desc(), Notification.id.desc()).offset(offset).limit(limit).all()

    return [
        NotificationOut(
            id=n.id,
            title=n.title,
            message=n.message,
            type=n.type,
            action_url=n.action_url,
            is_read=bool(n.is_read),
            created_at=n.created_at.strftime("%b %d, %Y - %I:%M %p") if n.created_at else "",
        )
        for n in notes
    ]


@router.get("/unread-count")
def get_unread_count(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cnt = db.query(Notification).filter(
        Notification.user_id == current_user.id,
        Notification.is_read == False,
    ).count()
    return {"unread_count": cnt}


@router.get("/preferences", response_model=NotificationPreferenceOut)
def get_notification_preferences(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    prefs = get_or_create_notification_prefs(db, current_user.id)
    return NotificationPreferenceOut(
        pending_reminders=bool(prefs.pending_reminders),
        budget_alerts=bool(prefs.budget_alerts),
        savings_alerts=bool(prefs.savings_alerts),
        group_updates=bool(prefs.group_updates),
        settlement_updates=bool(prefs.settlement_updates),
        recurring_alerts=bool(prefs.recurring_alerts),
        unusual_spending_alerts=bool(prefs.unusual_spending_alerts),
    )


@router.put("/preferences", response_model=NotificationPreferenceOut)
def update_notification_preferences(
    body: NotificationPreferenceIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    prefs = get_or_create_notification_prefs(db, current_user.id)
    for field in [
        "pending_reminders",
        "budget_alerts",
        "savings_alerts",
        "group_updates",
        "settlement_updates",
        "recurring_alerts",
        "unusual_spending_alerts",
    ]:
        val = getattr(body, field)
        if val is not None:
            setattr(prefs, field, val)
    db.commit()
    db.refresh(prefs)
    return NotificationPreferenceOut(
        pending_reminders=bool(prefs.pending_reminders),
        budget_alerts=bool(prefs.budget_alerts),
        savings_alerts=bool(prefs.savings_alerts),
        group_updates=bool(prefs.group_updates),
        settlement_updates=bool(prefs.settlement_updates),
        recurring_alerts=bool(prefs.recurring_alerts),
        unusual_spending_alerts=bool(prefs.unusual_spending_alerts),
    )


@router.put("/{notification_id}/read")
def mark_read(
    notification_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    note = db.query(Notification).filter(
        Notification.id == notification_id,
        Notification.user_id == current_user.id,
    ).first()
    if not note:
        raise HTTPException(status_code=404, detail="Notification not found")
    note.is_read = True
    db.commit()
    return {"message": "Notification marked as read"}


@router.put("/read-all")
def mark_all_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    db.query(Notification).filter(
        Notification.user_id == current_user.id,
        Notification.is_read == False,
    ).update({"is_read": True})
    db.commit()
    return {"message": "All notifications marked as read"}
