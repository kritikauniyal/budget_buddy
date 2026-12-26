import os
import logging
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker
from app.config import settings

DATABASE_URL = settings.DATABASE_URL
if DATABASE_URL:
    if DATABASE_URL.startswith("postgres://"):
        DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql://", 1)
    elif DATABASE_URL.startswith("mysql://"):
        DATABASE_URL = DATABASE_URL.replace("mysql://", "mysql+pymysql://", 1)

# Configure SSL for remote cloud databases (TiDB Cloud, Aiven, AWS RDS, etc.)
connect_args = {}
if DATABASE_URL and "mysql" in DATABASE_URL:
    is_local = "127.0.0.1" in DATABASE_URL or "localhost" in DATABASE_URL
    if not is_local:
        connect_args["ssl"] = {}

# Attempt to auto-create MySQL database only in local development
if not settings.is_production and (not DATABASE_URL or "127.0.0.1" in DATABASE_URL or "localhost" in DATABASE_URL):
    try:
        import pymysql
        conn = pymysql.connect(host="127.0.0.1", port=3306, user="root", password="", connect_timeout=1)
        with conn.cursor() as cursor:
            cursor.execute("CREATE DATABASE IF NOT EXISTS budget_buddy CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;")
        conn.commit()
        conn.close()
        print("[Database] Verified local MySQL database 'budget_buddy' exists.")
    except Exception:
        pass

if settings.is_production:
    settings.validate_production_config()

try:
    if not DATABASE_URL:
        raise ValueError("DATABASE_URL not configured")
    is_mysql = "mysql" in DATABASE_URL
    pool_kwargs = {}
    if is_mysql:
        connect_args.setdefault("connect_timeout", 5)
        pool_kwargs = {
            "pool_size": int(os.getenv("DB_POOL_SIZE", "20")),
            "max_overflow": int(os.getenv("DB_MAX_OVERFLOW", "30")),
            "pool_timeout": int(os.getenv("DB_POOL_TIMEOUT", "15")),
        }
    temp_engine = create_engine(
        DATABASE_URL,
        connect_args=connect_args,
        pool_pre_ping=True,
        pool_recycle=280,
        **pool_kwargs,
    )
    # In production, avoid blocking module import on a synchronous WAN handshake before $PORT binds
    if not settings.is_production:
        with temp_engine.connect() as conn:
            pass
    engine = temp_engine
    db_target = DATABASE_URL.split("@")[-1].split("?")[0] if "@" in DATABASE_URL else "configured database"
    print(f"[Database] Engine ready for database: {db_target}")
except Exception as e:
    if settings.is_production:
        raise RuntimeError(
            f"[Database] Fatal: Production database configuration failed ({type(e).__name__}). Refusing SQLite fallback."
        ) from None
    print(f"[Database] Notice: Configured database not reachable ({type(e).__name__}). Using SQLite (budget_buddy.db) fallback.")
    engine = create_engine(
        "sqlite:///./budget_buddy.db",
        connect_args={"check_same_thread": False}
    )

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine
)

Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
