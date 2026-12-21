import os
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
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
except Exception:
    pass

from app.services.pending_reminders import start_reminder_scheduler, stop_reminder_scheduler


@asynccontextmanager
async def lifespan(_app: FastAPI):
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

# CORS Configuration - Allow local dev and Render deployments
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        settings.FRONTEND_URL,
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_origin_regex=r"https://.*\.onrender\.com",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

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
