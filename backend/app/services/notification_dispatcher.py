import json
import os
import logging
import urllib.request
from sqlalchemy.orm import Session

from app.config import settings
from app.models.models import (
    Notification,
    NotificationDelivery,
    NotificationPreference,
    User,
    UserDeviceToken,
)
from app.services.vault_service import get_runtime_integration_values

logger = logging.getLogger(__name__)


def _build_in_app_link(action_url: str | None, db: Session | None = None) -> str:
    app_cfg = get_runtime_integration_values(db, "app_security")
    base = (app_cfg.get("public_app_url") or settings.FRONTEND_URL or "https://budget-buddy-6b2y.onrender.com").rstrip("/")
    clean = (action_url or "/alerts").strip()
    if not clean.startswith("/"):
        clean = f"/{clean}"
    return f"{base}/#{clean}"


def get_channel_config_status(db: Session | None = None) -> dict:
    fcm_cfg = get_runtime_integration_values(db, "firebase_push")
    wa_cfg = get_runtime_integration_values(db, "whatsapp_cloud")
    fcm_ready = bool(
        fcm_cfg.get("fcm_server_key")
        or (fcm_cfg.get("firebase_project_id") and fcm_cfg.get("firebase_access_token"))
    )
    wa_prov = (wa_cfg.get("whatsapp_provider") or "").strip().lower()
    wa_url = (wa_cfg.get("whatsapp_api_url") or "").strip()
    is_interakt = wa_prov == "interakt" or "interakt.ai" in wa_url.lower()
    wa_ready = bool(wa_cfg.get("whatsapp_access_token") and (is_interakt or wa_url))
    return {
        "in_app": {"configured": True},
        "firebase_push": {"configured": fcm_ready},
        "whatsapp": {"configured": wa_ready, "provider": "interakt" if is_interakt else "meta_cloud"},
    }


def _send_fcm_http(
    token: str,
    title: str,
    message: str,
    action_url: str | None,
    db: Session | None = None,
) -> tuple[str, str | None, str | None]:
    fcm_cfg = get_runtime_integration_values(db, "firebase_push")
    fcm_key = fcm_cfg.get("fcm_server_key", "").strip()
    fb_project = fcm_cfg.get("firebase_project_id", "").strip()
    fb_bearer = fcm_cfg.get("firebase_access_token", "").strip()

    try:
        if fb_project and fb_bearer:
            url = f"https://fcm.googleapis.com/v1/projects/{fb_project}/messages:send"
            payload = {
                "message": {
                    "token": token,
                    "notification": {"title": title, "body": message},
                    "data": {"action_url": action_url or "/alerts"},
                }
            }
            req = urllib.request.Request(
                url,
                data=json.dumps(payload).encode("utf-8"),
                headers={"Authorization": f"Bearer {fb_bearer}", "Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=4) as resp:
                return "sent", f"fcm_v1:{resp.status}", None

        if fcm_key:
            payload = {
                "to": token,
                "notification": {"title": title, "body": message},
                "data": {"action_url": action_url or "/alerts"},
            }
            req = urllib.request.Request(
                "https://fcm.googleapis.com/fcm/send",
                data=json.dumps(payload).encode("utf-8"),
                headers={"Authorization": f"key={fcm_key}", "Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=4) as resp:
                return "sent", f"fcm:{resp.status}", None
    except Exception as exc:
        logger.warning("Firebase push dispatch failed: %s", type(exc).__name__)
        return "failed", None, type(exc).__name__

    return "queued_not_configured", None, "Configure FCM Server Key or Firebase v1 token in Admin Vault"


def _send_whatsapp_http(
    phone: str,
    title: str,
    message: str,
    db: Session | None = None,
) -> tuple[str, str | None, str | None]:
    wa_cfg = get_runtime_integration_values(db, "whatsapp_cloud")
    wa_prov = (wa_cfg.get("whatsapp_provider") or "").strip().lower()
    wa_url = (wa_cfg.get("whatsapp_api_url") or "").strip()
    wa_token = (wa_cfg.get("whatsapp_access_token") or "").strip()
    default_cc = (wa_cfg.get("whatsapp_default_country_code") or "+91").strip() or "+91"
    if not default_cc.startswith("+"):
        default_cc = f"+{default_cc}"

    is_interakt = wa_prov == "interakt" or "interakt.ai" in wa_url.lower()
    if is_interakt and not wa_url:
        wa_url = "https://api.interakt.ai/v1/public/message/"

    if not (wa_url and wa_token):
        return "queued_not_configured", None, "Configure WhatsApp / Interakt API Key in Admin Vault"

    digits = "".join(ch for ch in phone if ch.isdigit())
    if not digits:
        return "skipped_no_phone", None, "User phone number missing"

    try:
        if is_interakt:
            full_phone = f"+{digits}" if (phone.strip().startswith("+") or len(digits) > 10) else f"{default_cc}{digits}"
            payload = {
                "fullPhoneNumber": full_phone,
                "callbackData": "finmate_notification",
                "type": "Text",
                "data": {"message": f"*{title}*\n{message}"},
            }
            auth_header = wa_token if wa_token.lower().startswith("basic ") else f"Basic {wa_token}"
            req = urllib.request.Request(
                wa_url,
                data=json.dumps(payload).encode("utf-8"),
                headers={"Authorization": auth_header, "Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                return "sent", f"interakt:{resp.status}", None

        payload = {
            "messaging_product": "whatsapp",
            "to": digits,
            "type": "text",
            "text": {"body": f"{title}\n{message}"},
        }
        req = urllib.request.Request(
            wa_url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Authorization": f"Bearer {wa_token}", "Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=5) as resp:
            return "sent", f"whatsapp:{resp.status}", None
    except Exception as exc:
        logger.warning("WhatsApp notification dispatch failed: %s", type(exc).__name__)
        return "failed", None, type(exc).__name__


def dispatch_notification_channels(db: Session, note: Notification) -> None:
    """
    Records in-app delivery and dispatches/queues Firebase Push and WhatsApp notifications
    for every generated Notification when user preferences allow.
    """
    if not note or not note.user_id:
        return

    db.add(
        NotificationDelivery(
            notification_id=note.id,
            user_id=note.user_id,
            channel="in_app",
            status="delivered",
        )
    )

    prefs = db.query(NotificationPreference).filter(NotificationPreference.user_id == note.user_id).first()
    push_enabled = True if prefs is None else bool(getattr(prefs, "push_enabled", True))
    wa_enabled = False if prefs is None else bool(getattr(prefs, "whatsapp_enabled", False))
    user = db.query(User).filter(User.id == note.user_id).first()

    if push_enabled:
        tokens = (
            db.query(UserDeviceToken)
            .filter(UserDeviceToken.user_id == note.user_id, UserDeviceToken.is_active == True)
            .all()
        )
        if tokens:
            for t in tokens:
                st, ref, err = _send_fcm_http(t.fcm_token, note.title, note.message, note.action_url, db=db)
                db.add(
                    NotificationDelivery(
                        notification_id=note.id,
                        user_id=note.user_id,
                        channel="firebase_push",
                        status=st,
                        provider_ref=ref,
                        error_detail=err,
                    )
                )
        else:
            db.add(
                NotificationDelivery(
                    notification_id=note.id,
                    user_id=note.user_id,
                    channel="firebase_push",
                    status="queued_not_configured",
                    error_detail="No registered device token yet",
                )
            )

    if note.type == "master_report" or (wa_enabled and user and user.phone):
        if user and user.phone:
            link = _build_in_app_link(note.action_url, db=db)
            wa_msg = f"{note.message}\nOpen report securely in FinMate: {link}" if note.type == "master_report" else note.message
            st, ref, err = _send_whatsapp_http(user.phone, note.title, wa_msg, db=db)
            db.add(
                NotificationDelivery(
                    notification_id=note.id,
                    user_id=note.user_id,
                    channel="whatsapp",
                    status=st,
                    provider_ref=ref,
                    error_detail=err,
                )
            )
        else:
            db.add(
                NotificationDelivery(
                    notification_id=note.id,
                    user_id=note.user_id,
                    channel="whatsapp",
                    status="skipped_no_phone",
                    error_detail="Add a phone number in Profile to receive WhatsApp reports",
                )
            )
