from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.database import get_db
from app.models.models import (
    Notification,
    NotificationDelivery,
    User,
    UserDeviceToken,
    UnusualSpendingAlert,
)
from app.dependencies.auth import get_current_user
from app.services.activity_service import get_or_create_notification_prefs
from app.services.notification_dispatcher import get_channel_config_status
from app.services.smart_alerts import evaluate_budget_alerts, evaluate_unusual_spending

router = APIRouter(prefix="/api/notifications", tags=["Notifications & Preferences"])


class NotificationOut(BaseModel):
    id: int
    title: str
    message: str
    type: str
    action_url: Optional[str] = None
    is_read: bool
    created_at: str
    category: Optional[str] = None
    comparison_period: Optional[str] = None
    spending_difference: Optional[float] = None
    reason: Optional[str] = None


class NotificationPreferenceIn(BaseModel):
    pending_reminders: Optional[bool] = None
    budget_alerts: Optional[bool] = None
    savings_alerts: Optional[bool] = None
    group_updates: Optional[bool] = None
    settlement_updates: Optional[bool] = None
    recurring_alerts: Optional[bool] = None
    unusual_spending_alerts: Optional[bool] = None
    push_enabled: Optional[bool] = None
    whatsapp_enabled: Optional[bool] = None


class NotificationPreferenceOut(BaseModel):
    pending_reminders: bool
    budget_alerts: bool
    savings_alerts: bool
    group_updates: bool
    settlement_updates: bool
    recurring_alerts: bool
    unusual_spending_alerts: bool
    push_enabled: bool = True
    whatsapp_enabled: bool = False


class DeviceTokenIn(BaseModel):
    fcm_token: str
    platform: str = "web"
    device_name: Optional[str] = None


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
            evaluate_unusual_spending(db, user.id)
        except Exception:
            pass

    q = db.query(Notification).filter(Notification.user_id == user.id)
    if unread_only:
        q = q.filter(Notification.is_read == False)
    if type_filter:
        types = [t.strip() for t in type_filter.split(",") if t.strip()]
        if len(types) == 1:
            q = q.filter(Notification.type == types[0])
        elif len(types) > 1:
            q = q.filter(Notification.type.in_(types))

    offset = (page - 1) * limit
    notes = q.order_by(Notification.created_at.desc(), Notification.id.desc()).offset(offset).limit(limit).all()

    unusual_rows = db.query(UnusualSpendingAlert).filter(
        UnusualSpendingAlert.user_id == user.id
    ).all()
    unusual_by_title = {u.title: u for u in unusual_rows}

    out = []
    for n in notes:
        u_meta = unusual_by_title.get(n.title) if n.type == "unusual_spending" else None
        out.append(
            NotificationOut(
                id=n.id,
                title=n.title,
                message=n.message,
                type=n.type,
                action_url=n.action_url,
                is_read=bool(n.is_read),
                created_at=n.created_at.strftime("%b %d, %Y - %I:%M %p") if n.created_at else "",
                category=u_meta.category_name if u_meta else None,
                comparison_period=u_meta.comparison_period if u_meta else None,
                spending_difference=float(u_meta.spending_difference) if u_meta else None,
                reason=u_meta.reason if u_meta else None,
            )
        )
    return out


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
        push_enabled=True if prefs.push_enabled is None else bool(prefs.push_enabled),
        whatsapp_enabled=bool(prefs.whatsapp_enabled),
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
        "push_enabled",
        "whatsapp_enabled",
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
        push_enabled=True if prefs.push_enabled is None else bool(prefs.push_enabled),
        whatsapp_enabled=bool(prefs.whatsapp_enabled),
    )


@router.get("/channels")
def get_notification_channels(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    prefs = get_or_create_notification_prefs(db, current_user.id)
    cfg = get_channel_config_status(db)
    device_count = (
        db.query(UserDeviceToken)
        .filter(UserDeviceToken.user_id == current_user.id, UserDeviceToken.is_active == True)
        .count()
    )
    recent_deliveries = (
        db.query(NotificationDelivery)
        .filter(NotificationDelivery.user_id == current_user.id)
        .order_by(NotificationDelivery.created_at.desc())
        .limit(10)
        .all()
    )
    return {
        "in_app": {"configured": True, "enabled": True},
        "firebase_push": {
            "configured": cfg["firebase_push"]["configured"],
            "enabled": True if prefs.push_enabled is None else bool(prefs.push_enabled),
            "device_count": device_count,
        },
        "whatsapp": {
            "configured": cfg["whatsapp"]["configured"],
            "enabled": bool(prefs.whatsapp_enabled),
            "has_phone": bool(current_user.phone),
        },
        "recent_deliveries": [
            {
                "channel": d.channel,
                "status": d.status,
                "created_at": d.created_at.isoformat() if d.created_at else "",
            }
            for d in recent_deliveries
        ],
    }


@router.post("/devices")
def register_device_token(
    body: DeviceTokenIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    tok = (body.fcm_token or "").strip()
    if not tok:
        raise HTTPException(status_code=400, detail="FCM token is required")
    existing = (
        db.query(UserDeviceToken)
        .filter(UserDeviceToken.user_id == current_user.id, UserDeviceToken.fcm_token == tok)
        .first()
    )
    if existing:
        existing.is_active = True
        existing.platform = (body.platform or "web")[:30]
        existing.device_name = (body.device_name or "")[:120] or existing.device_name
    else:
        db.add(
            UserDeviceToken(
                user_id=current_user.id,
                platform=(body.platform or "web")[:30],
                fcm_token=tok[:512],
                device_name=(body.device_name or "")[:120] or None,
                is_active=True,
            )
        )
    db.commit()
    return {"message": "Device token registered for Firebase push notifications"}


@router.delete("/devices")
def deactivate_device_token(
    fcm_token: str = Query(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    db.query(UserDeviceToken).filter(
        UserDeviceToken.user_id == current_user.id,
        UserDeviceToken.fcm_token == fcm_token.strip(),
    ).update({"is_active": False}, synchronize_session=False)
    db.commit()
    return {"message": "Device token removed"}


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


@router.delete("/clear-read")
def clear_read_notifications(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    deleted = db.query(Notification).filter(
        Notification.user_id == current_user.id,
        Notification.is_read == True,
    ).delete(synchronize_session=False)
    db.commit()
    return {"message": f"Cleared {deleted} read notification(s)", "deleted_count": deleted}


@router.delete("/{notification_id}")
def delete_notification(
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
    db.delete(note)
    db.commit()
    return {"message": "Notification deleted"}
