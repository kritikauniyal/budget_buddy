import json
import datetime
from typing import Optional
from sqlalchemy.orm import Session

from app.models.models import (
    Notification,
    NotificationPreference,
    UserActivityLog,
)

_REDACTED_KEYS = {"password", "hashed_password", "token", "secret", "id_token", "reset_token", "recovery_code"}


def _sanitize_metadata(metadata: Optional[dict]) -> Optional[str]:
    if not metadata:
        return None
    cleaned = {}
    for k, v in metadata.items():
        if str(k).lower() in _REDACTED_KEYS:
            continue
        cleaned[k] = v
    return json.dumps(cleaned, default=str) if cleaned else None


def get_or_create_notification_prefs(db: Session, user_id: int) -> NotificationPreference:
    prefs = db.query(NotificationPreference).filter(NotificationPreference.user_id == user_id).first()
    if not prefs:
        prefs = NotificationPreference(user_id=user_id)
        db.add(prefs)
        db.commit()
        db.refresh(prefs)
    return prefs


def is_notification_enabled(db: Session, user_id: int, pref_field: Optional[str]) -> bool:
    if not pref_field:
        return True
    prefs = db.query(NotificationPreference).filter(NotificationPreference.user_id == user_id).first()
    if not prefs:
        return True
    return bool(getattr(prefs, pref_field, True))


def create_notification_if_enabled(
    db: Session,
    user_id: int,
    title: str,
    message: str,
    notif_type: str = "info",
    action_url: Optional[str] = None,
    pref_field: Optional[str] = None,
) -> Optional[Notification]:
    if not is_notification_enabled(db, user_id, pref_field):
        return None
    note = Notification(
        user_id=user_id,
        title=title[:150],
        message=message[:255],
        type=notif_type,
        action_url=action_url,
        is_read=False,
        created_at=datetime.datetime.utcnow(),
    )
    db.add(note)
    return note


def log_user_activity(
    db: Session,
    user_id: int,
    action: str,
    summary: str,
    entity_type: Optional[str] = None,
    entity_id: Optional[int] = None,
    metadata: Optional[dict] = None,
    ip_address: Optional[str] = None,
    commit: bool = False,
):
    entry = UserActivityLog(
        user_id=user_id,
        action=action[:80],
        entity_type=entity_type[:50] if entity_type else None,
        entity_id=entity_id,
        summary=summary[:255],
        metadata_json=_sanitize_metadata(metadata),
        ip_address=ip_address[:64] if ip_address else None,
        created_at=datetime.datetime.utcnow(),
    )
    db.add(entry)
    if commit:
        db.commit()
    return entry
