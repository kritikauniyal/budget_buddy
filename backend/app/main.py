import os
import logging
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

# Create database tables automatically
Base.metadata.create_all(bind=engine)

# Ensure incremental columns exist on existing MySQL/SQLite tables safely
try:
    from sqlalchemy import inspect as sa_inspect, text as sa_text
    _insp = sa_inspect(engine)
    if "groups" in _insp.get_table_names():
        _grp_cols = [c["name"] for c in _insp.get_columns("groups")]
        with engine.connect() as _conn:
            if "required_approvals" not in _grp_cols:
                _conn.execute(sa_text("ALTER TABLE `groups` ADD COLUMN required_approvals INT NOT NULL DEFAULT 1"))
            if "default_split_type" not in _grp_cols:
                _conn.execute(sa_text("ALTER TABLE `groups` ADD COLUMN default_split_type VARCHAR(20) NOT NULL DEFAULT 'equal'"))
            if "default_payment_method" not in _grp_cols:
                _conn.execute(sa_text("ALTER TABLE `groups` ADD COLUMN default_payment_method VARCHAR(50) NOT NULL DEFAULT 'UPI'"))
            _conn.commit()
    if "notification_preferences" in _insp.get_table_names():
        _np_cols = [c["name"] for c in _insp.get_columns("notification_preferences")]
        with engine.connect() as _conn:
            if "push_enabled" not in _np_cols:
                _conn.execute(sa_text("ALTER TABLE notification_preferences ADD COLUMN push_enabled BOOLEAN NULL DEFAULT 1"))
            if "whatsapp_enabled" not in _np_cols:
                _conn.execute(sa_text("ALTER TABLE notification_preferences ADD COLUMN whatsapp_enabled BOOLEAN NULL DEFAULT 0"))
            _conn.commit()
    if "group_invitations" in _insp.get_table_names():
        _inv_cols = [c["name"] for c in _insp.get_columns("group_invitations")]
        if "invited_user_id" not in _inv_cols:
            with engine.connect() as _conn:
                _conn.execute(sa_text("ALTER TABLE group_invitations ADD COLUMN invited_user_id INT NULL"))
                _conn.commit()
    if "users" in _insp.get_table_names():
        _user_cols = [c["name"] for c in _insp.get_columns("users")]
        with engine.connect() as _conn:
            if "google_sub" not in _user_cols:
                _conn.execute(sa_text("ALTER TABLE users ADD COLUMN google_sub VARCHAR(255) NULL"))
            if "auth_provider" not in _user_cols:
                _conn.execute(sa_text("ALTER TABLE users ADD COLUMN auth_provider VARCHAR(50) NULL DEFAULT 'local'"))
            if "welfare_reserve_amount" not in _user_cols:
                _conn.execute(sa_text("ALTER TABLE users ADD COLUMN welfare_reserve_amount DECIMAL(12, 2) NULL DEFAULT 0"))
            if "welfare_reserve_enabled" not in _user_cols:
                _conn.execute(sa_text("ALTER TABLE users ADD COLUMN welfare_reserve_enabled BOOLEAN NULL DEFAULT 0"))
            if "utm_source" not in _user_cols:
                _conn.execute(sa_text("ALTER TABLE users ADD COLUMN utm_source VARCHAR(120) NULL"))
            if "utm_medium" not in _user_cols:
                _conn.execute(sa_text("ALTER TABLE users ADD COLUMN utm_medium VARCHAR(120) NULL"))
            if "utm_campaign" not in _user_cols:
                _conn.execute(sa_text("ALTER TABLE users ADD COLUMN utm_campaign VARCHAR(120) NULL"))
            if "referral_code" not in _user_cols:
                _conn.execute(sa_text("ALTER TABLE users ADD COLUMN referral_code VARCHAR(80) NULL"))
            if "is_admin" not in _user_cols:
                _conn.execute(sa_text("ALTER TABLE users ADD COLUMN is_admin BOOLEAN NOT NULL DEFAULT 0"))
            _conn.commit()
    if "group_expenses" in _insp.get_table_names():
        _ge_cols = [c["name"] for c in _insp.get_columns("group_expenses")]
        with engine.connect() as _conn:
            try:
                _conn.execute(sa_text("ALTER TABLE group_expenses MODIFY COLUMN amount DECIMAL(12, 2) NULL"))
            except Exception:
                pass
            if "status" not in _ge_cols:
                _conn.execute(sa_text("ALTER TABLE group_expenses ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'confirmed'"))
            if "reported_by" not in _ge_cols:
                _conn.execute(sa_text("ALTER TABLE group_expenses ADD COLUMN reported_by INT NULL"))
            if "confirmed_by" not in _ge_cols:
                _conn.execute(sa_text("ALTER TABLE group_expenses ADD COLUMN confirmed_by INT NULL"))
            if "cancelled_by" not in _ge_cols:
                _conn.execute(sa_text("ALTER TABLE group_expenses ADD COLUMN cancelled_by INT NULL"))
            if "participant_ids_json" not in _ge_cols:
                _conn.execute(sa_text("ALTER TABLE group_expenses ADD COLUMN participant_ids_json TEXT NULL"))
            if "reported_at" not in _ge_cols:
                _conn.execute(sa_text("ALTER TABLE group_expenses ADD COLUMN reported_at DATETIME NULL"))
            if "confirmed_at" not in _ge_cols:
                _conn.execute(sa_text("ALTER TABLE group_expenses ADD COLUMN confirmed_at DATETIME NULL"))
            if "cancelled_at" not in _ge_cols:
                _conn.execute(sa_text("ALTER TABLE group_expenses ADD COLUMN cancelled_at DATETIME NULL"))
            _conn.execute(sa_text("UPDATE group_expenses SET status = 'confirmed' WHERE status IS NULL OR status = ''"))
            _conn.execute(sa_text("UPDATE group_expenses SET reported_by = paid_by WHERE reported_by IS NULL"))
            _conn.commit()
    if "monthly_budgets" in _insp.get_table_names():
        _mb_cols = [c["name"] for c in _insp.get_columns("monthly_budgets")]
        with engine.connect() as _conn:
            if "start_date" not in _mb_cols:
                _conn.execute(sa_text("ALTER TABLE monthly_budgets ADD COLUMN start_date DATE NULL"))
            if "end_date" not in _mb_cols:
                _conn.execute(sa_text("ALTER TABLE monthly_budgets ADD COLUMN end_date DATE NULL"))
            _conn.commit()
    if "group_settlements" in _insp.get_table_names():
        _gs_cols = [c["name"] for c in _insp.get_columns("group_settlements")]
        with engine.connect() as _conn:
            if "payment_date" not in _gs_cols:
                _conn.execute(sa_text("ALTER TABLE group_settlements ADD COLUMN payment_date DATE NULL"))
            if "receipt_url" not in _gs_cols:
                _conn.execute(sa_text("ALTER TABLE group_settlements ADD COLUMN receipt_url VARCHAR(255) NULL"))
            if "status" not in _gs_cols:
                _conn.execute(sa_text("ALTER TABLE group_settlements ADD COLUMN status VARCHAR(20) NULL DEFAULT 'recorded'"))
            if "settlement_type" not in _gs_cols:
                _conn.execute(sa_text("ALTER TABLE group_settlements ADD COLUMN settlement_type VARCHAR(20) NULL DEFAULT 'full'"))
            if "remaining_balance_after" not in _gs_cols:
                _conn.execute(sa_text("ALTER TABLE group_settlements ADD COLUMN remaining_balance_after DECIMAL(12, 2) NULL"))
            if "created_by" not in _gs_cols:
                _conn.execute(sa_text("ALTER TABLE group_settlements ADD COLUMN created_by INT NULL"))
            if "confirmed_by" not in _gs_cols:
                _conn.execute(sa_text("ALTER TABLE group_settlements ADD COLUMN confirmed_by INT NULL"))
            if "confirmed_at" not in _gs_cols:
                _conn.execute(sa_text("ALTER TABLE group_settlements ADD COLUMN confirmed_at DATETIME NULL"))
            if "cancelled_by" not in _gs_cols:
                _conn.execute(sa_text("ALTER TABLE group_settlements ADD COLUMN cancelled_by INT NULL"))
            if "cancelled_at" not in _gs_cols:
                _conn.execute(sa_text("ALTER TABLE group_settlements ADD COLUMN cancelled_at DATETIME NULL"))
            _conn.commit()
    if "recurring_expenses" in _insp.get_table_names():
        _rec_cols = [c["name"] for c in _insp.get_columns("recurring_expenses")]
        with engine.connect() as _conn:
            if "scope" not in _rec_cols:
                _conn.execute(sa_text("ALTER TABLE recurring_expenses ADD COLUMN scope VARCHAR(20) NULL DEFAULT 'personal'"))
            if "group_id" not in _rec_cols:
                _conn.execute(sa_text("ALTER TABLE recurring_expenses ADD COLUMN group_id INT NULL"))
            if "payment_method" not in _rec_cols:
                _conn.execute(sa_text("ALTER TABLE recurring_expenses ADD COLUMN payment_method VARCHAR(50) NULL DEFAULT 'UPI'"))
            if "end_date" not in _rec_cols:
                _conn.execute(sa_text("ALTER TABLE recurring_expenses ADD COLUMN end_date DATE NULL"))
            if "status" not in _rec_cols:
                _conn.execute(sa_text("ALTER TABLE recurring_expenses ADD COLUMN status VARCHAR(20) NULL DEFAULT 'active'"))
            if "last_run_at" not in _rec_cols:
                _conn.execute(sa_text("ALTER TABLE recurring_expenses ADD COLUMN last_run_at DATETIME NULL"))
            _conn.commit()
    if "notifications" in _insp.get_table_names():
        _n_cols = [c["name"] for c in _insp.get_columns("notifications")]
        if "dedupe_key" not in _n_cols:
            with engine.connect() as _conn:
                _conn.execute(sa_text("ALTER TABLE notifications ADD COLUMN dedupe_key VARCHAR(120) NULL"))
                _conn.commit()
    # High-concurrency compound indexes for dashboard, reports, groups, inbox & active sessions
    _compound_indexes = [
        ("expenses", "idx_expenses_user_date", "CREATE INDEX idx_expenses_user_date ON expenses (user_id, transaction_date)"),
        ("incomes", "idx_incomes_user_date", "CREATE INDEX idx_incomes_user_date ON incomes (user_id, transaction_date)"),
        ("group_expenses", "idx_ge_group_status_date", "CREATE INDEX idx_ge_group_status_date ON group_expenses (group_id, status, expense_date)"),
        ("group_members", "idx_gm_user_status_group", "CREATE INDEX idx_gm_user_status_group ON group_members (user_id, status, group_id)"),
        ("notifications", "idx_notif_user_read_created", "CREATE INDEX idx_notif_user_read_created ON notifications (user_id, is_read, created_at)"),
        ("user_sessions", "idx_usess_user_revoked_exp", "CREATE INDEX idx_usess_user_revoked_exp ON user_sessions (user_id, is_revoked, expires_at)"),
    ]
    _existing_tables = set(_insp.get_table_names())
    with engine.connect() as _conn:
        for _tbl, _idx_name, _ddl in _compound_indexes:
            if _tbl in _existing_tables:
                _existing_idx = {ix["name"] for ix in _insp.get_indexes(_tbl)}
                if _idx_name not in _existing_idx:
                    try:
                        _conn.execute(sa_text(_ddl))
                        _conn.commit()
                    except Exception:
                        pass
except Exception as _mig_err:
    logging.getLogger("finmate.startup").warning("Startup schema migration check notice: %s", type(_mig_err).__name__)

from app.services.pending_reminders import start_reminder_scheduler, stop_reminder_scheduler


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.validate_production_config()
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
