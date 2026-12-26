import os
from pydantic_settings import BaseSettings

_BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_ROOT_DIR = os.path.dirname(_BACKEND_DIR)
_DEFAULT_DEV_SECRET = "budget_buddy_super_secret_key_2026_finance_secure_hash_jwt"

class Settings(BaseSettings):
    APP_NAME: str = "FinMate"
    APP_ENV: str = os.getenv("APP_ENV", "production" if os.getenv("RENDER") else "development")
    HOST: str = os.getenv("HOST", "0.0.0.0" if (os.getenv("RENDER") or os.getenv("PORT")) else "127.0.0.1")
    PORT: int = int(os.getenv("PORT", 8000))
    DATABASE_URL: str = os.getenv("DATABASE_URL", "")
    SECRET_KEY: str = os.getenv("SECRET_KEY", _DEFAULT_DEV_SECRET)
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440
    FRONTEND_URL: str = os.getenv("FRONTEND_URL", "http://localhost:5173")
    CORS_ORIGINS: str = os.getenv("CORS_ORIGINS", "")
    ADMIN_EMAILS: str = os.getenv("ADMIN_EMAILS", "")
    GOOGLE_CLIENT_ID: str = os.getenv("GOOGLE_CLIENT_ID", "")
    PENDING_REMINDER_1_HOURS: float = float(os.getenv("PENDING_REMINDER_1_HOURS", "24"))
    PENDING_REMINDER_2_HOURS: float = float(os.getenv("PENDING_REMINDER_2_HOURS", "48"))
    PENDING_REMINDER_3_HOURS: float = float(os.getenv("PENDING_REMINDER_3_HOURS", "72"))
    PENDING_REMINDER_POLL_SECONDS: int = int(os.getenv("PENDING_REMINDER_POLL_SECONDS", "60"))
    APP_TIMEZONE: str = os.getenv("APP_TIMEZONE", "Asia/Kolkata")

    @property
    def admin_email_set(self) -> set[str]:
        return {e.strip().lower() for e in (self.ADMIN_EMAILS or "").split(",") if e.strip()}

    @property
    def is_production(self) -> bool:
        return (self.APP_ENV or "").strip().lower() == "production" or bool(os.getenv("RENDER"))

    def validate_production_config(self) -> None:
        if not self.is_production:
            return
        errors = []
        db_url = (self.DATABASE_URL or "").strip()
        if not db_url:
            errors.append("DATABASE_URL is missing")
        elif db_url.lower().startswith("sqlite"):
            errors.append("SQLite is not permitted in production")
        sec = (self.SECRET_KEY or "").strip()
        if not sec or sec == _DEFAULT_DEV_SECRET or len(sec) < 32:
            errors.append("SECRET_KEY must be explicitly set (>= 32 chars, non-default) in production")
        if errors:
            raise RuntimeError("Invalid production configuration: " + "; ".join(errors))

    class Config:
        env_file = [
            os.path.join(_BACKEND_DIR, ".env"),
            os.path.join(_ROOT_DIR, ".env"),
            ".env"
        ]
        env_file_encoding = "utf-8"
        extra = "ignore"

settings = Settings()

