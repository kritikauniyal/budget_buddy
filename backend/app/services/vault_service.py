import base64
import datetime
import hashlib
import json
import os
from typing import Any, Optional

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy.orm import Session

from app.config import settings
from app.models.models import SystemIntegrationConfig


INTEGRATION_CATALOG: dict[str, dict[str, Any]] = {
    "google_oauth": {
        "display_name": "Google OAuth Sign-In",
        "category": "auth",
        "description": "Google Identity Services client configuration for one-tap and web login.",
        "fields": [
            {"key": "client_id", "label": "Google Client ID", "secret": False, "env": "GOOGLE_CLIENT_ID", "placeholder": "123456-abc.apps.googleusercontent.com"},
            {"key": "client_secret", "label": "Google Client Secret", "secret": True, "env": "GOOGLE_CLIENT_SECRET", "placeholder": "GOCSPX-..."},
        ],
    },
    "firebase_push": {
        "display_name": "Firebase Push (FCM)",
        "category": "notifications",
        "description": "Mobile Android/iOS and Web Push notifications via Firebase Cloud Messaging.",
        "fields": [
            {"key": "firebase_project_id", "label": "Firebase Project ID", "secret": False, "env": "FIREBASE_PROJECT_ID", "placeholder": "finmate-prod"},
            {"key": "fcm_server_key", "label": "FCM Legacy Server Key", "secret": True, "env": "FCM_SERVER_KEY", "placeholder": "AAAA..."},
            {"key": "firebase_access_token", "label": "FCM v1 OAuth Access Token", "secret": True, "env": "FIREBASE_ACCESS_TOKEN", "placeholder": "ya29...."},
            {"key": "vapid_key", "label": "Web Push VAPID Public Key", "secret": False, "env": "FIREBASE_VAPID_KEY", "placeholder": "B..."},
        ],
    },
    "whatsapp_cloud": {
        "display_name": "WhatsApp API (Interakt / Meta Cloud)",
        "category": "notifications",
        "description": "Supports Interakt WhatsApp Business API (Basic Auth) or Meta Cloud API (Bearer) for Master Reports and alerts.",
        "fields": [
            {"key": "whatsapp_provider", "label": "Provider ('interakt' or 'meta_cloud')", "secret": False, "env": "WHATSAPP_PROVIDER", "placeholder": "interakt"},
            {"key": "whatsapp_api_url", "label": "API Endpoint URL", "secret": False, "env": "WHATSAPP_API_URL", "placeholder": "https://api.interakt.ai/v1/public/message/"},
            {"key": "whatsapp_phone_number_id", "label": "Phone Number ID (Meta only)", "secret": False, "env": "WHATSAPP_PHONE_NUMBER_ID", "placeholder": "1029384756"},
            {"key": "whatsapp_default_country_code", "label": "Default Country Code", "secret": False, "env": "WHATSAPP_COUNTRY_CODE", "placeholder": "+91"},
            {"key": "whatsapp_access_token", "label": "Interakt API Key / Meta Access Token", "secret": True, "env": "WHATSAPP_ACCESS_TOKEN", "placeholder": "Paste Interakt API key or EAAG..."},
            {"key": "whatsapp_verify_token", "label": "Webhook Verify Token", "secret": True, "env": "WHATSAPP_VERIFY_TOKEN", "placeholder": "finmate_wa_verify"},
        ],
    },
    "smtp_email": {
        "display_name": "SMTP Email Gateway",
        "category": "notifications",
        "description": "Transactional email provider for password resets and PDF statement backups.",
        "fields": [
            {"key": "smtp_host", "label": "SMTP Host", "secret": False, "env": "SMTP_HOST", "placeholder": "smtp.resend.com"},
            {"key": "smtp_port", "label": "SMTP Port", "secret": False, "env": "SMTP_PORT", "placeholder": "587"},
            {"key": "smtp_username", "label": "SMTP Username", "secret": False, "env": "SMTP_USERNAME", "placeholder": "resend"},
            {"key": "smtp_from_email", "label": "Sender Address", "secret": False, "env": "SMTP_FROM_EMAIL", "placeholder": "noreply@finmate.app"},
            {"key": "smtp_password", "label": "SMTP Password / API Key", "secret": True, "env": "SMTP_PASSWORD", "placeholder": "re_..."},
        ],
    },
    "payment_gateway": {
        "display_name": "Payment & Settlement Gateway",
        "category": "payments",
        "description": "Optional payment verification gateway keys (Razorpay / UPI intents).",
        "fields": [
            {"key": "gateway_provider", "label": "Provider Name", "secret": False, "env": "PAYMENT_GATEWAY_PROVIDER", "placeholder": "razorpay"},
            {"key": "key_id", "label": "Public Key ID", "secret": False, "env": "PAYMENT_GATEWAY_KEY_ID", "placeholder": "rzp_live_..."},
            {"key": "key_secret", "label": "Key Secret", "secret": True, "env": "PAYMENT_GATEWAY_KEY_SECRET", "placeholder": "secret..."},
            {"key": "webhook_secret", "label": "Webhook Signing Secret", "secret": True, "env": "PAYMENT_GATEWAY_WEBHOOK_SECRET", "placeholder": "whsec_..."},
        ],
    },
    "app_security": {
        "display_name": "Domain, Mobile & Security Config",
        "category": "general",
        "description": "Public frontend URL used inside mobile apps, WhatsApp links, and CORS checks.",
        "fields": [
            {"key": "public_app_url", "label": "Public App Domain URL", "secret": False, "env": "FRONTEND_URL", "placeholder": "https://budget-buddy-6b2y.onrender.com"},
            {"key": "app_timezone", "label": "App Timezone", "secret": False, "env": "APP_TIMEZONE", "placeholder": "Asia/Kolkata"},
        ],
    },
}


def _fernet() -> Fernet:
    digest = hashlib.sha256((settings.SECRET_KEY or "").encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_secret_dict(secrets_map: dict[str, str]) -> str:
    payload = json.dumps(secrets_map, separators=(",", ":")).encode("utf-8")
    return _fernet().encrypt(payload).decode("utf-8")


def decrypt_secret_dict(cipher_text: Optional[str]) -> dict[str, str]:
    if not cipher_text:
        return {}
    try:
        raw = _fernet().decrypt(cipher_text.encode("utf-8"))
        parsed = json.loads(raw.decode("utf-8"))
        return parsed if isinstance(parsed, dict) else {}
    except (InvalidToken, ValueError, TypeError):
        return {}


def mask_secret_value(val: Optional[str]) -> Optional[str]:
    clean = (val or "").strip()
    if not clean:
        return None
    if len(clean) <= 4:
        return "••••"
    return f"••••{clean[-4:]}"


def get_runtime_integration_values(db: Optional[Session], provider_key: str) -> dict[str, str]:
    """
    Resolves active configuration + decrypted secrets for backend services.
    Vault values take precedence when the provider row is enabled; otherwise falls back cleanly to ENV vars.
    NEVER return the output of this function to clients.
    """
    spec = INTEGRATION_CATALOG.get(provider_key)
    if not spec:
        return {}

    resolved: dict[str, str] = {}
    row: Optional[SystemIntegrationConfig] = None
    if db is not None:
        try:
            row = (
                db.query(SystemIntegrationConfig)
                .filter(SystemIntegrationConfig.provider_key == provider_key)
                .first()
            )
        except Exception:
            row = None

    vault_enabled = True if row is None else bool(row.is_enabled)
    cfg: dict[str, Any] = {}
    sec: dict[str, str] = {}
    if row and vault_enabled:
        try:
            cfg = json.loads(row.config_json) if row.config_json else {}
        except ValueError:
            cfg = {}
        sec = decrypt_secret_dict(row.encrypted_secrets)

    for f in spec["fields"]:
        k = f["key"]
        env_name = f.get("env", "")
        raw_val = ""
        if vault_enabled:
            raw_val = str(sec.get(k) if f["secret"] else cfg.get(k) or "").strip()
        if not raw_val and env_name:
            raw_val = (os.getenv(env_name) or "").strip()
        if raw_val:
            resolved[k] = raw_val

    return resolved


def serialize_integration_for_admin(db: Session, provider_key: str) -> dict[str, Any]:
    spec = INTEGRATION_CATALOG[provider_key]
    row = (
        db.query(SystemIntegrationConfig)
        .filter(SystemIntegrationConfig.provider_key == provider_key)
        .first()
    )
    cfg: dict[str, Any] = {}
    sec: dict[str, str] = {}
    if row:
        try:
            cfg = json.loads(row.config_json) if row.config_json else {}
        except ValueError:
            cfg = {}
        sec = decrypt_secret_dict(row.encrypted_secrets)

    fields_out = []
    has_any_value = False
    for f in spec["fields"]:
        k = f["key"]
        env_name = f.get("env", "")
        env_val = (os.getenv(env_name) or "").strip() if env_name else ""
        if f["secret"]:
            vault_val = (sec.get(k) or "").strip()
            active_val = vault_val or env_val
            if active_val:
                has_any_value = True
            fields_out.append(
                {
                    "key": k,
                    "label": f["label"],
                    "secret": True,
                    "placeholder": f["placeholder"],
                    "has_value": bool(active_val),
                    "masked_preview": mask_secret_value(active_val),
                    "source": "vault" if vault_val else "env" if env_val else "unset",
                    "value": None,
                }
            )
        else:
            vault_val = str(cfg.get(k) or "").strip()
            active_val = vault_val or env_val
            if active_val:
                has_any_value = True
            fields_out.append(
                {
                    "key": k,
                    "label": f["label"],
                    "secret": False,
                    "placeholder": f["placeholder"],
                    "has_value": bool(active_val),
                    "masked_preview": None,
                    "source": "vault" if vault_val else "env" if env_val else "unset",
                    "value": active_val,
                }
            )

    is_enabled = True if row is None else bool(row.is_enabled)
    return {
        "provider_key": provider_key,
        "display_name": spec["display_name"],
        "category": spec["category"],
        "description": spec["description"],
        "is_enabled": is_enabled,
        "configured": has_any_value and is_enabled,
        "updated_at": row.updated_at.strftime("%Y-%m-%d %H:%M UTC") if row and row.updated_at else None,
        "fields": fields_out,
    }


def upsert_integration(
    db: Session,
    provider_key: str,
    admin_user_id: int,
    is_enabled: Optional[bool] = None,
    values: Optional[dict[str, Any]] = None,
    clear_secrets: Optional[list[str]] = None,
) -> dict[str, Any]:
    if provider_key not in INTEGRATION_CATALOG:
        raise ValueError(f"Unknown integration provider: {provider_key}")

    spec = INTEGRATION_CATALOG[provider_key]
    field_map = {f["key"]: f for f in spec["fields"]}

    row = (
        db.query(SystemIntegrationConfig)
        .filter(SystemIntegrationConfig.provider_key == provider_key)
        .first()
    )
    if not row:
        row = SystemIntegrationConfig(
            provider_key=provider_key,
            display_name=spec["display_name"],
            category=spec["category"],
            is_enabled=True if is_enabled is None else bool(is_enabled),
        )
        db.add(row)

    try:
        cfg = json.loads(row.config_json) if row.config_json else {}
    except ValueError:
        cfg = {}
    sec = decrypt_secret_dict(row.encrypted_secrets)

    if is_enabled is not None:
        row.is_enabled = bool(is_enabled)

    for k in clear_secrets or []:
        sec.pop(k, None)
        cfg.pop(k, None)

    for k, raw in (values or {}).items():
        if k not in field_map:
            continue
        meta = field_map[k]
        clean = str(raw if raw is not None else "").strip()
        if meta["secret"]:
            # Blank secret inputs preserve existing encrypted value unless explicitly listed in clear_secrets
            if clean:
                sec[k] = clean
        else:
            if clean:
                cfg[k] = clean
            else:
                cfg.pop(k, None)

    row.config_json = json.dumps(cfg)
    row.encrypted_secrets = encrypt_secret_dict(sec) if sec else None
    row.updated_by = admin_user_id
    row.updated_at = datetime.datetime.utcnow()
    db.commit()
    db.refresh(row)
    return serialize_integration_for_admin(db, provider_key)
