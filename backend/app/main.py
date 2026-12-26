import os
import logging
import threading
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from app.config import settings
from app.database import engine, Base
import app.models.models
from app.routers import (
    health,
    dashboard,
    auth,
    incomes,
    expenses,
    transactions,
    categories,
    budgets,
    group_inbox,
    reports,
    notifications,
    groups,
    invitations,
    recurring,
    uploads,
    savings,
    pillars,
    admin,
)

# Relative directory paths
APP_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(APP_DIR, "static")
PROJECT_ROOT = os.path.dirname(os.path.dirname(APP_DIR))
FRONTEND_DIST = os.path.join(PROJECT_ROOT, "frontend", "dist")

_COMPOUND_INDEXES = [
    ("expenses", "idx_expenses_user_date", "CREATE INDEX idx_expenses_user_date ON expenses (user_id, transaction_date)"),
    ("incomes", "idx_incomes_user_date", "CREATE INDEX idx_incomes_user_date ON incomes (user_id, transaction_date)"),
    ("group_expenses", "idx_ge_group_status_date", "CREATE INDEX idx_ge_group_status_date ON group_expenses (group_id, status, expense_date)"),
    ("group_members", "idx_gm_user_status_group", "CREATE INDEX idx_gm_user_status_group ON group_members (user_id, status, group_id)"),
    ("notifications", "idx_notif_user_read_created", "CREATE INDEX idx_notif_user_read_created ON notifications (user_id, is_read, created_at)"),
    ("user_sessions", "idx_usess_user_revoked_exp", "CREATE INDEX idx_usess_user_revoked_exp ON user_sessions (user_id, is_revoked, expires_at)"),
]

_INCREMENTAL_COLUMNS: list[tuple[str, str, str]] = [
    ("groups", "required_approvals", "ALTER TABLE `groups` ADD COLUMN required_approvals INT NOT NULL DEFAULT 1"),
    ("groups", "default_split_type", "ALTER TABLE `groups` ADD COLUMN default_split_type VARCHAR(20) NOT NULL DEFAULT 'equal'"),
    ("groups", "default_payment_method", "ALTER TABLE `groups` ADD COLUMN default_payment_method VARCHAR(50) NOT NULL DEFAULT 'UPI'"),
    ("notification_preferences", "push_enabled", "ALTER TABLE notification_preferences ADD COLUMN push_enabled BOOLEAN NULL DEFAULT 1"),
    ("notification_preferences", "whatsapp_enabled", "ALTER TABLE notification_preferences ADD COLUMN whatsapp_enabled BOOLEAN NULL DEFAULT 0"),
    ("group_invitations", "invited_user_id", "ALTER TABLE group_invitations ADD COLUMN invited_user_id INT NULL"),
    ("users", "google_sub", "ALTER TABLE users ADD COLUMN google_sub VARCHAR(255) NULL"),
    ("users", "auth_provider", "ALTER TABLE users ADD COLUMN auth_provider VARCHAR(50) NULL DEFAULT 'local'"),
    ("users", "welfare_reserve_amount", "ALTER TABLE users ADD COLUMN welfare_reserve_amount DECIMAL(12, 2) NULL DEFAULT 0"),
    ("users", "welfare_reserve_enabled", "ALTER TABLE users ADD COLUMN welfare_reserve_enabled BOOLEAN NULL DEFAULT 0"),
    ("users", "utm_source", "ALTER TABLE users ADD COLUMN utm_source VARCHAR(120) NULL"),
    ("users", "utm_medium", "ALTER TABLE users ADD COLUMN utm_medium VARCHAR(120) NULL"),
    ("users", "utm_campaign", "ALTER TABLE users ADD COLUMN utm_campaign VARCHAR(120) NULL"),
    ("users", "referral_code", "ALTER TABLE users ADD COLUMN referral_code VARCHAR(80) NULL"),
    ("users", "is_admin", "ALTER TABLE users ADD COLUMN is_admin BOOLEAN NOT NULL DEFAULT 0"),
    ("group_expenses", "status", "ALTER TABLE group_expenses ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'confirmed'"),
    ("group_expenses", "reported_by", "ALTER TABLE group_expenses ADD COLUMN reported_by INT NULL"),
    ("group_expenses", "confirmed_by", "ALTER TABLE group_expenses ADD COLUMN confirmed_by INT NULL"),
    ("group_expenses", "cancelled_by", "ALTER TABLE group_expenses ADD COLUMN cancelled_by INT NULL"),
    ("group_expenses", "participant_ids_json", "ALTER TABLE group_expenses ADD COLUMN participant_ids_json TEXT NULL"),
    ("group_expenses", "reported_at", "ALTER TABLE group_expenses ADD COLUMN reported_at DATETIME NULL"),
    ("group_expenses", "confirmed_at", "ALTER TABLE group_expenses ADD COLUMN confirmed_at DATETIME NULL"),
    ("group_expenses", "cancelled_at", "ALTER TABLE group_expenses ADD COLUMN cancelled_at DATETIME NULL"),
    ("monthly_budgets", "start_date", "ALTER TABLE monthly_budgets ADD COLUMN start_date DATE NULL"),
    ("monthly_budgets", "end_date", "ALTER TABLE monthly_budgets ADD COLUMN end_date DATE NULL"),
    ("group_settlements", "payment_date", "ALTER TABLE group_settlements ADD COLUMN payment_date DATE NULL"),
    ("group_settlements", "receipt_url", "ALTER TABLE group_settlements ADD COLUMN receipt_url VARCHAR(255) NULL"),
    ("group_settlements", "status", "ALTER TABLE group_settlements ADD COLUMN status VARCHAR(20) NULL DEFAULT 'recorded'"),
    ("group_settlements", "settlement_type", "ALTER TABLE group_settlements ADD COLUMN settlement_type VARCHAR(20) NULL DEFAULT 'full'"),
    ("group_settlements", "remaining_balance_after", "ALTER TABLE group_settlements ADD COLUMN remaining_balance_after DECIMAL(12, 2) NULL"),
    ("group_settlements", "created_by", "ALTER TABLE group_settlements ADD COLUMN created_by INT NULL"),
    ("group_settlements", "confirmed_by", "ALTER TABLE group_settlements ADD COLUMN confirmed_by INT NULL"),
    ("group_settlements", "confirmed_at", "ALTER TABLE group_settlements ADD COLUMN confirmed_at DATETIME NULL"),
    ("group_settlements", "cancelled_by", "ALTER TABLE group_settlements ADD COLUMN cancelled_by INT NULL"),
    ("group_settlements", "cancelled_at", "ALTER TABLE group_settlements ADD COLUMN cancelled_at DATETIME NULL"),
    ("recurring_expenses", "scope", "ALTER TABLE recurring_expenses ADD COLUMN scope VARCHAR(20) NULL DEFAULT 'personal'"),
    ("recurring_expenses", "group_id", "ALTER TABLE recurring_expenses ADD COLUMN group_id INT NULL"),
    ("recurring_expenses", "payment_method", "ALTER TABLE recurring_expenses ADD COLUMN payment_method VARCHAR(50) NULL DEFAULT 'UPI'"),
    ("recurring_expenses", "end_date", "ALTER TABLE recurring_expenses ADD COLUMN end_date DATE NULL"),
    ("recurring_expenses", "status", "ALTER TABLE recurring_expenses ADD COLUMN status VARCHAR(20) NULL DEFAULT 'active'"),
    ("recurring_expenses", "last_run_at", "ALTER TABLE recurring_expenses ADD COLUMN last_run_at DATETIME NULL"),
    ("notifications", "dedupe_key", "ALTER TABLE notifications ADD COLUMN dedupe_key VARCHAR(120) NULL"),
]


def _ensure_schema_initialized() -> None:
    """Safely creates missing tables/columns/indexes using batched metadata inspection."""
    log = logging.getLogger("finmate.startup")
    try:
        from sqlalchemy import inspect as sa_inspect, text as sa_text

        is_sqlite = "sqlite" in str(engine.url).lower()
        if is_sqlite:
            Base.metadata.create_all(bind=engine)
            _insp = sa_inspect(engine)
            existing_tables = set(_insp.get_table_names())
            cols_by_table = {
                tbl: {c["name"] for c in _insp.get_columns(tbl)}
                for tbl in {t for t, _, _ in _INCREMENTAL_COLUMNS}
                if tbl in existing_tables
            }
            idx_by_table = {
                tbl: {ix["name"] for ix in _insp.get_indexes(tbl)}
                for tbl in {t for t, _, _ in _COMPOUND_INDEXES}
                if tbl in existing_tables
            }
            ge_amount_nullable = True
        else:
            with engine.connect() as _conn:
                col_rows = _conn.execute(
                    sa_text(
                        "SELECT TABLE_NAME, COLUMN_NAME, IS_NULLABLE "
                        "FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE()"
                    )
                ).all()
                idx_rows = _conn.execute(
                    sa_text(
                        "SELECT TABLE_NAME, INDEX_NAME "
                        "FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE()"
                    )
                ).all()

            cols_by_table: dict[str, set[str]] = {}
            ge_amount_nullable = True
            for tbl_name, col_name, is_null in col_rows:
                cols_by_table.setdefault(tbl_name, set()).add(col_name)
                if tbl_name == "group_expenses" and col_name == "amount" and str(is_null).upper() == "NO":
                    ge_amount_nullable = False

            existing_tables = set(cols_by_table.keys())
            missing_tables = [t for t in Base.metadata.tables.keys() if t not in existing_tables]
            if missing_tables:
                Base.metadata.create_all(bind=engine)
                for mt in missing_tables:
                    existing_tables.add(mt)

            idx_by_table: dict[str, set[str]] = {}
            for tbl_name, idx_name in idx_rows:
                idx_by_table.setdefault(tbl_name, set()).add(idx_name)

        pending_ddl: list[str] = []
        ge_cols_missing = False
        for tbl, col, ddl in _INCREMENTAL_COLUMNS:
            if tbl in existing_tables and col not in cols_by_table.get(tbl, set()):
                pending_ddl.append(ddl)
                if tbl == "group_expenses" and col in ("status", "reported_by"):
                    ge_cols_missing = True
        if not ge_amount_nullable:
            pending_ddl.append("ALTER TABLE group_expenses MODIFY COLUMN amount DECIMAL(12, 2) NULL")
        if ge_cols_missing:
            pending_ddl.append("UPDATE group_expenses SET status = 'confirmed' WHERE status IS NULL OR status = ''")
            pending_ddl.append("UPDATE group_expenses SET reported_by = paid_by WHERE reported_by IS NULL")
        for tbl, idx_name, ddl in _COMPOUND_INDEXES:
            if tbl in existing_tables and idx_name not in idx_by_table.get(tbl, set()):
                pending_ddl.append(ddl)

        if pending_ddl:
            with engine.connect() as _conn:
                for stmt in pending_ddl:
                    try:
                        _conn.execute(sa_text(stmt))
                    except Exception:
                        pass
                _conn.commit()
    except Exception as _mig_err:
        log.warning("Startup schema migration check notice: %s", type(_mig_err).__name__)


if "sqlite" in str(engine.url).lower():
    _ensure_schema_initialized()

from app.services.pending_reminders import start_reminder_scheduler, stop_reminder_scheduler


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.validate_production_config()
    if "sqlite" not in str(engine.url).lower():
        threading.Thread(
            target=_ensure_schema_initialized,
            name="finmate-schema-init",
            daemon=True,
        ).start()
    start_reminder_scheduler()
    try:
        yield
    finally:
        stop_reminder_scheduler()


app = FastAPI(
    title=settings.APP_NAME,
    description="Professional Personal Expense and Budget Management System",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

# CORS Configuration - Allow web hosts, Capacitor Android/iOS WebViews, and future custom domains
_extra_cors = [o.strip().rstrip("/") for o in (settings.CORS_ORIGINS or "").split(",") if o.strip()]
_cors_origins = list(
    dict.fromkeys(
        [
            settings.FRONTEND_URL.rstrip("/"),
            "https://budget-buddy-6b2y.onrender.com",
            "capacitor://localhost",
            "ionic://localhost",
            "https://localhost",
            "http://localhost",
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            *_extra_cors,
        ]
    )
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_origin_regex=r"https://.*\.onrender\.com",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


app.add_middleware(GZipMiddleware, minimum_size=500)


@app.middleware("http")
async def add_security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if settings.is_production:
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    if request.url.path.startswith(("/api/admin", "/api/auth/sessions", "/api/reports/master")):
        response.headers["Cache-Control"] = "no-store, private, max-age=0"
        response.headers["Pragma"] = "no-cache"
    elif request.url.path.startswith("/assets/"):
        response.headers.setdefault("Cache-Control", "public, max-age=31536000, immutable")
    elif request.url.path in ("/favicon.svg", "/favicon.png", "/favicon-16x16.png", "/favicon-32x32.png", "/favicon-48x48.png", "/apple-touch-icon.png", "/logo.png"):
        response.headers.setdefault("Cache-Control", "public, max-age=86400")
    return response


# Include Routers
app.include_router(health.router)
app.include_router(auth.router)
app.include_router(dashboard.router)
app.include_router(incomes.router)
app.include_router(expenses.router)
app.include_router(transactions.router)
app.include_router(categories.router)
app.include_router(budgets.router)
app.include_router(group_inbox.router)
app.include_router(reports.router)
app.include_router(notifications.router)
app.include_router(groups.router)
app.include_router(invitations.router)
app.include_router(recurring.router)
app.include_router(uploads.router)
app.include_router(savings.router)
app.include_router(pillars.router)
app.include_router(admin.router)

@app.get("/api/logo.png", tags=["Branding"])
def get_brand_logo():
    possible_paths = [
        os.path.join(STATIC_DIR, "logo.png"),
        os.path.join(PROJECT_ROOT, "frontend", "public", "logo.png"),
        os.path.join(PROJECT_ROOT, "frontend", "src", "assets", "logo.png"),
        os.path.join(FRONTEND_DIST, "logo.png")
    ]
    for p in possible_paths:
        if os.path.exists(p):
            return FileResponse(p, media_type="image/png")
    raise HTTPException(status_code=404, detail="Logo not found")

# Serve Frontend SPA on Render from any valid dist folder
POSSIBLE_DIST_DIRS = [
    FRONTEND_DIST,
    os.path.join(STATIC_DIR, "dist"),
    os.path.join(PROJECT_ROOT, "backend", "app", "static", "dist"),
    os.path.join(PROJECT_ROOT, "dist"),
]

ACTIVE_DIST = None
for candidate in POSSIBLE_DIST_DIRS:
    if os.path.exists(candidate) and os.path.exists(os.path.join(candidate, "index.html")):
        ACTIVE_DIST = candidate
        break

if ACTIVE_DIST:
    assets_path = os.path.join(ACTIVE_DIST, "assets")
    if os.path.exists(assets_path):
        app.mount("/assets", StaticFiles(directory=assets_path), name="assets")

    @app.get("/", tags=["Frontend"])
    async def serve_root_frontend():
        return FileResponse(os.path.join(ACTIVE_DIST, "index.html"))

    @app.get("/{full_path:path}", tags=["Frontend"])
    async def serve_spa_frontend(full_path: str):
        # Allow API endpoints and OpenAPI docs to be handled normally
        if (
            full_path.startswith("api")
            or full_path.startswith("docs")
            or full_path.startswith("redoc")
            or full_path == "openapi.json"
        ):
            raise HTTPException(status_code=404, detail="API endpoint not found")

        target_file = os.path.join(ACTIVE_DIST, full_path)
        if os.path.isfile(target_file):
            return FileResponse(target_file)
        return FileResponse(os.path.join(ACTIVE_DIST, "index.html"))
else:
    @app.get("/", tags=["Root"])
    def root():
        return {
            "app": settings.APP_NAME,
            "status": "online",
            "version": "1.0.0",
            "documentation": "/docs",
            "notice": "Frontend dist build not found. Run 'npm run build' in frontend folder."
        }
