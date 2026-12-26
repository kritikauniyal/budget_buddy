import datetime
import json
from typing import Any, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.dependencies.auth import is_user_admin, require_admin_user
from app.models.models import (
    Expense,
    ExpenseCategory,
    Group,
    GroupExpense,
    GroupInvitation,
    GroupMember,
    GroupRentContribution,
    GroupRentPool,
    GroupSettlement,
    GuestSession,
    Income,
    MonthlyBudget,
    Notification,
    NotificationDelivery,
    RecurringExpense,
    SavingsGoal,
    SupportTicket,
    User,
    UserActivityLog,
    UserSession,
)
from app.services.activity_service import log_user_activity
from app.services.master_report_service import dispatch_monthly_master_reports
from app.services.notification_dispatcher import get_channel_config_status
from app.services.rate_limiter import enforce_rate_limit
from app.services.vault_service import (
    INTEGRATION_CATALOG,
    get_runtime_integration_values,
    serialize_integration_for_admin,
    upsert_integration,
)

router = APIRouter(prefix="/api/admin", tags=["Admin Master Dashboard"])


class IntegrationUpdateIn(BaseModel):
    is_enabled: Optional[bool] = None
    values: Optional[dict[str, Any]] = None
    clear_secrets: Optional[list[str]] = None


class UserStatusUpdateIn(BaseModel):
    is_active: bool


class UserRoleUpdateIn(BaseModel):
    is_admin: bool


class SupportTicketStatusIn(BaseModel):
    status: str  # open, in_review, resolved


@router.get("/overview")
def get_admin_overview(
    current_admin: User = Depends(require_admin_user),
    db: Session = Depends(get_db),
):
    now = datetime.datetime.utcnow()
    total_users = db.query(User).count()
    registered_users = db.query(User).filter(User.is_guest == False).count()
    guest_users = db.query(User).filter(User.is_guest == True).count()
    active_users = db.query(User).filter(User.is_active == True).count()
    admin_users = len([u for u in db.query(User).all() if is_user_admin(u)])

    active_sessions = (
        db.query(UserSession)
        .filter(UserSession.is_revoked == False, UserSession.expires_at >= now)
        .count()
    )
    total_groups = db.query(Group).count()
    personal_expense_count = db.query(Expense).count()
    group_expense_count = db.query(GroupExpense).count()
    confirmed_group_volume = float(
        db.query(func.coalesce(func.sum(GroupExpense.amount), 0))
        .filter(GroupExpense.status == "confirmed", GroupExpense.amount.isnot(None))
        .scalar()
        or 0
    )
    personal_volume = float(
        db.query(func.coalesce(func.sum(Expense.amount), 0)).scalar() or 0
    )
    settlement_count = db.query(GroupSettlement).filter(GroupSettlement.status == "confirmed").count()

    open_tickets = db.query(SupportTicket).filter(SupportTicket.status == "open").count()
    in_review_tickets = db.query(SupportTicket).filter(SupportTicket.status == "in_review").count()
    master_reports_sent = db.query(Notification).filter(Notification.type == "master_report").count()

    delivery_rows = (
        db.query(NotificationDelivery.channel, NotificationDelivery.status, func.count(NotificationDelivery.id))
        .group_by(NotificationDelivery.channel, NotificationDelivery.status)
        .all()
    )
    deliveries_summary: dict[str, dict[str, int]] = {}
    for ch, st, cnt in delivery_rows:
        deliveries_summary.setdefault(ch, {})[st] = int(cnt)

    # ── Business Insights Analytics (100% live TiDB/MySQL records) ──
    cutoff_7d = now - datetime.timedelta(days=7)
    cutoff_30d = now - datetime.timedelta(days=30)
    cutoff_30d_date = cutoff_30d.date()

    signups_7d = db.query(User).filter(User.created_at >= cutoff_7d).count()
    signups_30d = db.query(User).filter(User.created_at >= cutoff_30d).count()
    referral_signups = db.query(User).filter(User.referral_code.isnot(None), User.referral_code != "").count()

    active_poster_ids: set[int] = set()
    for (uid,) in db.query(Expense.user_id).filter(Expense.transaction_date >= cutoff_30d_date).distinct().all():
        if uid is not None:
            active_poster_ids.add(int(uid))
    for (uid,) in db.query(Income.user_id).filter(Income.transaction_date >= cutoff_30d_date).distinct().all():
        if uid is not None:
            active_poster_ids.add(int(uid))
    for uid, rep_id in db.query(GroupExpense.paid_by, GroupExpense.reported_by).filter(GroupExpense.expense_date >= cutoff_30d_date).all():
        if uid is not None:
            active_poster_ids.add(int(uid))
        if rep_id is not None:
            active_poster_ids.add(int(rep_id))

    source_counts: dict[str, int] = {}
    for utm_src, auth_prov in db.query(User.utm_source, User.auth_provider).all():
        src = (utm_src or auth_prov or "direct").strip() or "direct"
        source_counts[src] = source_counts.get(src, 0) + 1
    top_sources = [
        {"source": k, "users": v}
        for k, v in sorted(source_counts.items(), key=lambda x: (-x[1], x[0]))[:6]
    ]

    inv_total = db.query(GroupInvitation).count()
    inv_accepted = db.query(GroupInvitation).filter(GroupInvitation.status == "accepted").count()
    inv_pending = db.query(GroupInvitation).filter(GroupInvitation.status == "pending").count()
    inv_declined = db.query(GroupInvitation).filter(
        GroupInvitation.status.in_(["declined", "rejected", "cancelled", "expired"])
    ).count()

    total_income_volume = float(db.query(func.coalesce(func.sum(Income.amount), 0)).scalar() or 0)
    confirmed_group_count = db.query(GroupExpense).filter(GroupExpense.status == "confirmed").count()
    total_managed_volume = round(total_income_volume + personal_volume + confirmed_group_volume, 2)
    net_savings_rate_pct = (
        round(((total_income_volume - personal_volume) / total_income_volume) * 100.0, 1)
        if total_income_volume > 0
        else 0.0
    )

    # Last 6 calendar months cashflow trend (computed cleanly in Python for TiDB + SQLite parity)
    month_buckets: list[tuple[int, int, str, str]] = []
    cur_y, cur_m = now.year, now.month
    for offset in range(5, -1, -1):
        m_idx = (cur_y * 12 + (cur_m - 1)) - offset
        yy = m_idx // 12
        mm = (m_idx % 12) + 1
        dt_label = datetime.date(yy, mm, 1)
        month_buckets.append((yy, mm, dt_label.strftime("%b"), dt_label.strftime("%b %Y")))
    earliest_y, earliest_m = month_buckets[0][0], month_buckets[0][1]
    earliest_date = datetime.date(earliest_y, earliest_m, 1)
    series_map = {
        (yy, mm): {"month": short_lbl, "title": full_lbl, "income": 0.0, "personal": 0.0, "group": 0.0}
        for yy, mm, short_lbl, full_lbl in month_buckets
    }
    for dt_val, amt in db.query(Income.transaction_date, Income.amount).filter(Income.transaction_date >= earliest_date).all():
        if dt_val and (dt_val.year, dt_val.month) in series_map:
            series_map[(dt_val.year, dt_val.month)]["income"] += float(amt or 0)
    for dt_val, amt in db.query(Expense.transaction_date, Expense.amount).filter(Expense.transaction_date >= earliest_date).all():
        if dt_val and (dt_val.year, dt_val.month) in series_map:
            series_map[(dt_val.year, dt_val.month)]["personal"] += float(amt or 0)
    for dt_val, amt in (
        db.query(GroupExpense.expense_date, GroupExpense.amount)
        .filter(GroupExpense.status == "confirmed", GroupExpense.amount.isnot(None), GroupExpense.expense_date >= earliest_date)
        .all()
    ):
        if dt_val and (dt_val.year, dt_val.month) in series_map:
            series_map[(dt_val.year, dt_val.month)]["group"] += float(amt or 0)
    monthly_series = [
        {
            "month": series_map[(yy, mm)]["month"],
            "title": series_map[(yy, mm)]["title"],
            "income": round(series_map[(yy, mm)]["income"], 2),
            "personal": round(series_map[(yy, mm)]["personal"], 2),
            "group": round(series_map[(yy, mm)]["group"], 2),
        }
        for yy, mm, _s, _f in month_buckets
    ]

    # Category & payment method mix across personal + confirmed group expenses
    cat_names = {c.id: c.name for c in db.query(ExpenseCategory).all()}
    cat_agg: dict[str, dict[str, Any]] = {}
    pm_agg: dict[str, dict[str, Any]] = {}

    def _accum_bucket(agg: dict[str, dict[str, Any]], key: str, amt: float) -> None:
        item = agg.setdefault(key, {"amount": 0.0, "count": 0})
        item["amount"] += amt
        item["count"] += 1

    for cid, pm, amt in db.query(Expense.category_id, Expense.payment_method, Expense.amount).all():
        val = float(amt or 0)
        _accum_bucket(cat_agg, cat_names.get(cid, "Uncategorized") if cid else "Uncategorized", val)
        _accum_bucket(pm_agg, (pm or "Other").strip() or "Other", val)

    for cid, pm, amt in (
        db.query(GroupExpense.category_id, GroupExpense.payment_method, GroupExpense.amount)
        .filter(GroupExpense.status == "confirmed", GroupExpense.amount.isnot(None))
        .all()
    ):
        val = float(amt or 0)
        _accum_bucket(cat_agg, cat_names.get(cid, "Group Shared") if cid else "Group Shared", val)
        _accum_bucket(pm_agg, (pm or "Other").strip() or "Other", val)

    total_spend_combined = max(sum(v["amount"] for v in cat_agg.values()), 0.0)
    top_categories = [
        {
            "category": k,
            "amount": round(v["amount"], 2),
            "count": v["count"],
            "share": round((v["amount"] / total_spend_combined) * 100.0, 1) if total_spend_combined > 0 else 0.0,
        }
        for k, v in sorted(cat_agg.items(), key=lambda x: (-x[1]["amount"], x[0]))[:6]
    ]
    total_pm_combined = max(sum(v["amount"] for v in pm_agg.values()), 0.0)
    payment_methods = [
        {
            "method": k,
            "amount": round(v["amount"], 2),
            "count": v["count"],
            "share": round((v["amount"] / total_pm_combined) * 100.0, 1) if total_pm_combined > 0 else 0.0,
        }
        for k, v in sorted(pm_agg.items(), key=lambda x: (-x[1]["amount"], x[0]))
    ]

    # Product adoption & operational backlog
    active_goals = db.query(SavingsGoal).filter(SavingsGoal.status == "active").count()
    completed_goals = db.query(SavingsGoal).filter(SavingsGoal.status == "completed").count()
    total_goals_saved = float(db.query(func.coalesce(func.sum(SavingsGoal.saved_amount), 0)).scalar() or 0)
    budgets_count = db.query(MonthlyBudget).count()
    active_recurring = db.query(RecurringExpense).filter(RecurringExpense.is_active == True, RecurringExpense.status == "active").count()
    pending_approval_bills = db.query(GroupExpense).filter(GroupExpense.status == "pending_approval").count()
    pending_amount_bills = db.query(GroupExpense).filter(GroupExpense.status == "pending_amount").count()
    rent_pools_count = db.query(GroupRentPool).count()
    rent_pool_collected = float(db.query(func.coalesce(func.sum(GroupRentContribution.amount), 0)).scalar() or 0)

    deliv_total = sum(sum(st_map.values()) for st_map in deliveries_summary.values())
    deliv_sent = sum(st_map.get("sent", 0) + st_map.get("delivered", 0) for st_map in deliveries_summary.values())
    deliv_failed = sum(st_map.get("failed", 0) for st_map in deliveries_summary.values())
    deliv_skipped = sum(st_map.get("skipped", 0) for st_map in deliveries_summary.values())

    business_insights = {
        "growth": {
            "signups_7d": signups_7d,
            "signups_30d": signups_30d,
            "active_posters_30d": len(active_poster_ids),
            "registered_share_pct": round((registered_users / total_users) * 100.0, 1) if total_users > 0 else 0.0,
            "referral_signups": referral_signups,
            "top_sources": top_sources,
        },
        "invitations": {
            "total": inv_total,
            "accepted": inv_accepted,
            "pending": inv_pending,
            "declined_or_cancelled": inv_declined,
            "acceptance_rate": round((inv_accepted / inv_total) * 100.0, 1) if inv_total > 0 else 0.0,
        },
        "cashflow": {
            "total_income_volume": round(total_income_volume, 2),
            "personal_expense_volume": round(personal_volume, 2),
            "confirmed_group_volume": round(confirmed_group_volume, 2),
            "total_managed_volume": total_managed_volume,
            "net_savings_rate_pct": net_savings_rate_pct,
            "avg_personal_tx": round(personal_volume / personal_expense_count, 2) if personal_expense_count > 0 else 0.0,
            "confirmed_group_count": confirmed_group_count,
            "avg_group_bill": round(confirmed_group_volume / confirmed_group_count, 2) if confirmed_group_count > 0 else 0.0,
            "monthly_series": monthly_series,
        },
        "engagement": {
            "active_goals": active_goals,
            "completed_goals": completed_goals,
            "total_goals_saved": round(total_goals_saved, 2),
            "budgets_count": budgets_count,
            "active_recurring": active_recurring,
            "pending_approval_bills": pending_approval_bills,
            "pending_amount_bills": pending_amount_bills,
            "rent_pools_count": rent_pools_count,
            "rent_pool_collected": round(rent_pool_collected, 2),
        },
        "top_categories": top_categories,
        "payment_methods": payment_methods,
        "delivery_health": {
            "total": deliv_total,
            "sent": deliv_sent,
            "failed": deliv_failed,
            "skipped": deliv_skipped,
            "success_rate_pct": round((deliv_sent / deliv_total) * 100.0, 1) if deliv_total > 0 else 100.0,
        },
    }

    channels_cfg = get_channel_config_status(db)
    integrations = [serialize_integration_for_admin(db, k) for k in INTEGRATION_CATALOG]
    app_sec = get_runtime_integration_values(db, "app_security")

    sec_secret_strong = bool(settings.SECRET_KEY and len(settings.SECRET_KEY) >= 32 and "budget_buddy_super_secret" not in settings.SECRET_KEY)
    security_posture = {
        "environment": settings.APP_ENV,
        "encryption_at_rest": True,
        "rate_limiting_enabled": True,
        "security_headers_enabled": True,
        "session_revocation_enabled": True,
        "jwt_secret_custom": sec_secret_strong,
        "public_app_url": app_sec.get("public_app_url") or settings.FRONTEND_URL,
        "channels": channels_cfg,
    }

    return {
        "admin": {"id": current_admin.id, "full_name": current_admin.full_name, "email": current_admin.email},
        "metrics": {
            "total_users": total_users,
            "registered_users": registered_users,
            "guest_users": guest_users,
            "active_users": active_users,
            "admin_users": admin_users,
            "active_sessions": active_sessions,
            "total_groups": total_groups,
            "personal_expense_count": personal_expense_count,
            "group_expense_count": group_expense_count,
            "personal_volume": round(personal_volume, 2),
            "confirmed_group_volume": round(confirmed_group_volume, 2),
            "settlement_count": settlement_count,
            "open_tickets": open_tickets,
            "in_review_tickets": in_review_tickets,
            "master_reports_sent": master_reports_sent,
        },
        "deliveries_summary": deliveries_summary,
        "business_insights": business_insights,
        "integrations_configured_count": sum(1 for i in integrations if i["configured"]),
        "integrations_total_count": len(integrations),
        "security_posture": security_posture,
    }


@router.get("/integrations")
def list_integrations(
    _admin: User = Depends(require_admin_user),
    db: Session = Depends(get_db),
):
    return [serialize_integration_for_admin(db, k) for k in INTEGRATION_CATALOG]


@router.put("/integrations/{provider_key}")
def update_integration(
    provider_key: str,
    body: IntegrationUpdateIn,
    request: Request,
    current_admin: User = Depends(require_admin_user),
    db: Session = Depends(get_db),
):
    enforce_rate_limit(request, "admin_mutation", max_requests=40, window_seconds=60)
    if provider_key not in INTEGRATION_CATALOG:
        raise HTTPException(status_code=404, detail="Unknown integration provider")

    updated = upsert_integration(
        db=db,
        provider_key=provider_key,
        admin_user_id=current_admin.id,
        is_enabled=body.is_enabled,
        values=body.values,
        clear_secrets=body.clear_secrets,
    )
    # Audit log intentionally records provider key and changed field names ONLY, never secret values
    changed_fields = sorted(list((body.values or {}).keys()))
    log_user_activity(
        db,
        current_admin.id,
        "admin_integration_updated",
        f"Updated '{provider_key}' integration (enabled={updated['is_enabled']}, fields={changed_fields})",
        entity_type="admin",
    )
    db.commit()
    return updated


@router.post("/integrations/{provider_key}/test")
def test_integration(
    provider_key: str,
    current_admin: User = Depends(require_admin_user),
    db: Session = Depends(get_db),
):
    if provider_key not in INTEGRATION_CATALOG:
        raise HTTPException(status_code=404, detail="Unknown integration provider")

    info = serialize_integration_for_admin(db, provider_key)
    resolved = get_runtime_integration_values(db, provider_key)
    if not info["is_enabled"]:
        return {"provider_key": provider_key, "ok": False, "status": "disabled", "detail": "Integration is currently disabled in Admin Vault."}

    if provider_key == "google_oauth":
        ok = bool(resolved.get("client_id"))
        detail = "Google OAuth Client ID is active." if ok else "Set Google Client ID to enable Google Sign-In."
    elif provider_key == "firebase_push":
        ok = bool(resolved.get("fcm_server_key") or (resolved.get("firebase_project_id") and resolved.get("firebase_access_token")))
        detail = "Firebase Cloud Messaging credentials present." if ok else "Provide FCM Server Key or Firebase Project ID + Access Token."
    elif provider_key == "whatsapp_cloud":
        prov = (resolved.get("whatsapp_provider") or "").strip().lower()
        wa_url = (resolved.get("whatsapp_api_url") or "").strip()
        is_interakt = prov == "interakt" or "interakt.ai" in wa_url.lower()
        ok = bool(resolved.get("whatsapp_access_token") and (is_interakt or wa_url))
        detail = (
            "Interakt WhatsApp Business API key is ready."
            if ok and is_interakt
            else "WhatsApp Cloud API URL and Bearer token present."
            if ok
            else "Provide Interakt API Key (or Meta WhatsApp API URL + Access Token)."
        )
    elif provider_key == "smtp_email":
        ok = bool(resolved.get("smtp_host") and resolved.get("smtp_from_email"))
        detail = "SMTP host and sender address configured." if ok else "Provide SMTP Host and Sender Address."
    elif provider_key == "payment_gateway":
        ok = bool(resolved.get("key_id") and resolved.get("key_secret"))
        detail = "Payment gateway Key ID and Secret configured." if ok else "Provide Public Key ID and Key Secret."
    else:
        ok = bool(resolved.get("public_app_url"))
        detail = f"Public URL active: {resolved.get('public_app_url')}" if ok else "Using fallback server URL."

    return {"provider_key": provider_key, "ok": ok, "status": "ready" if ok else "incomplete", "detail": detail}


@router.get("/users")
def list_users(
    search: str = Query(""),
    role: str = Query("all"),
    limit: int = Query(100, ge=1, le=200),
    _admin: User = Depends(require_admin_user),
    db: Session = Depends(get_db),
):
    now = datetime.datetime.utcnow()
    q = db.query(User)
    if search.strip():
        like = f"%{search.strip()}%"
        q = q.filter((User.full_name.ilike(like)) | (User.email.ilike(like)) | (User.phone.ilike(like)))
    users = q.order_by(User.id.asc()).limit(limit).all()

    sess_counts = dict(
        db.query(UserSession.user_id, func.count(UserSession.id))
        .filter(UserSession.is_revoked == False, UserSession.expires_at >= now)
        .group_by(UserSession.user_id)
        .all()
    )

    out = []
    for u in users:
        admin_flag = is_user_admin(u)
        if role == "admin" and not admin_flag:
            continue
        if role == "guest" and not u.is_guest:
            continue
        if role == "registered" and (u.is_guest or admin_flag):
            continue
        out.append(
            {
                "id": u.id,
                "full_name": u.full_name,
                "email": u.email,
                "phone": u.phone,
                "is_active": bool(u.is_active),
                "is_guest": bool(u.is_guest),
                "is_admin": admin_flag,
                "auth_provider": u.auth_provider or "local",
                "active_sessions": int(sess_counts.get(u.id, 0)),
                "created_at": u.created_at.strftime("%Y-%m-%d") if u.created_at else "",
            }
        )
    return out


@router.put("/users/{user_id}/status")
def update_user_status(
    user_id: int,
    body: UserStatusUpdateIn,
    request: Request,
    current_admin: User = Depends(require_admin_user),
    db: Session = Depends(get_db),
):
    enforce_rate_limit(request, "admin_mutation", max_requests=40, window_seconds=60)
    if user_id == current_admin.id and not body.is_active:
        raise HTTPException(status_code=400, detail="You cannot deactivate your own admin account.")

    u = db.query(User).filter(User.id == user_id).first()
    if not u:
        raise HTTPException(status_code=404, detail="User not found")

    u.is_active = bool(body.is_active)
    if not u.is_active:
        db.query(UserSession).filter(UserSession.user_id == u.id, UserSession.is_revoked == False).update(
            {"is_revoked": True}, synchronize_session=False
        )
        db.query(GuestSession).filter(GuestSession.user_id == u.id, GuestSession.is_revoked == False).update(
            {"is_revoked": True}, synchronize_session=False
        )

    log_user_activity(
        db,
        current_admin.id,
        "admin_user_status",
        f"Set user #{u.id} ({u.email}) active={u.is_active}",
        entity_type="admin",
        entity_id=u.id,
    )
    db.commit()
    return {"id": u.id, "is_active": bool(u.is_active)}


@router.put("/users/{user_id}/role")
def update_user_role(
    user_id: int,
    body: UserRoleUpdateIn,
    request: Request,
    current_admin: User = Depends(require_admin_user),
    db: Session = Depends(get_db),
):
    enforce_rate_limit(request, "admin_mutation", max_requests=40, window_seconds=60)
    if user_id == current_admin.id and not body.is_admin:
        raise HTTPException(status_code=400, detail="You cannot remove your own administrator role.")

    u = db.query(User).filter(User.id == user_id).first()
    if not u:
        raise HTTPException(status_code=404, detail="User not found")
    if u.is_guest and body.is_admin:
        raise HTTPException(status_code=400, detail="Guest users cannot be granted administrator privileges.")

    u.is_admin = bool(body.is_admin)
    log_user_activity(
        db,
        current_admin.id,
        "admin_user_role",
        f"Set user #{u.id} ({u.email}) is_admin={u.is_admin}",
        entity_type="admin",
        entity_id=u.id,
    )
    db.commit()
    return {"id": u.id, "is_admin": is_user_admin(u)}


@router.post("/users/{user_id}/revoke-sessions")
def revoke_all_user_sessions(
    user_id: int,
    request: Request,
    current_admin: User = Depends(require_admin_user),
    db: Session = Depends(get_db),
):
    enforce_rate_limit(request, "admin_mutation", max_requests=40, window_seconds=60)
    u = db.query(User).filter(User.id == user_id).first()
    if not u:
        raise HTTPException(status_code=404, detail="User not found")

    cnt_jwt = (
        db.query(UserSession)
        .filter(UserSession.user_id == u.id, UserSession.is_revoked == False)
        .update({"is_revoked": True}, synchronize_session=False)
    )
    cnt_guest = (
        db.query(GuestSession)
        .filter(GuestSession.user_id == u.id, GuestSession.is_revoked == False)
        .update({"is_revoked": True}, synchronize_session=False)
    )
    log_user_activity(
        db,
        current_admin.id,
        "admin_sessions_revoked",
        f"Revoked {cnt_jwt + cnt_guest} session(s) for user #{u.id} ({u.email})",
        entity_type="admin",
        entity_id=u.id,
    )
    db.commit()
    return {"revoked_count": int(cnt_jwt + cnt_guest)}


@router.get("/groups")
def list_platform_groups(
    limit: int = Query(100, ge=1, le=200),
    _admin: User = Depends(require_admin_user),
    db: Session = Depends(get_db),
):
    groups = db.query(Group).order_by(Group.id.desc()).limit(limit).all()
    mem_counts = dict(
        db.query(GroupMember.group_id, func.count(GroupMember.id))
        .filter(GroupMember.status == "active")
        .group_by(GroupMember.group_id)
        .all()
    )
    bill_counts = dict(
        db.query(GroupExpense.group_id, func.count(GroupExpense.id))
        .group_by(GroupExpense.group_id)
        .all()
    )
    return [
        {
            "id": g.id,
            "name": g.name,
            "group_type": g.group_type or "Friends",
            "required_approvals": int(g.required_approvals if g.required_approvals is not None else 1),
            "default_split_type": getattr(g, "default_split_type", "equal") or "equal",
            "default_payment_method": getattr(g, "default_payment_method", "UPI") or "UPI",
            "member_count": int(mem_counts.get(g.id, 0)),
            "bill_count": int(bill_counts.get(g.id, 0)),
            "created_at": g.created_at.strftime("%Y-%m-%d") if g.created_at else "",
        }
        for g in groups
    ]


@router.get("/support-tickets")
def list_all_support_tickets(
    _admin: User = Depends(require_admin_user),
    db: Session = Depends(get_db),
):
    users = {u.id: u for u in db.query(User).all()}
    rows = db.query(SupportTicket).order_by(SupportTicket.created_at.desc(), SupportTicket.id.desc()).limit(100).all()
    return [
        {
            "id": t.id,
            "user_id": t.user_id,
            "user_name": users[t.user_id].full_name if t.user_id in users else "User",
            "user_email": users[t.user_id].email if t.user_id in users else "",
            "category": t.category,
            "subject": t.subject,
            "message": t.message,
            "status": t.status,
            "created_at": t.created_at.strftime("%Y-%m-%d %H:%M UTC") if t.created_at else "",
        }
        for t in rows
    ]


@router.put("/support-tickets/{ticket_id}")
def update_support_ticket_status(
    ticket_id: int,
    body: SupportTicketStatusIn,
    request: Request,
    current_admin: User = Depends(require_admin_user),
    db: Session = Depends(get_db),
):
    enforce_rate_limit(request, "admin_mutation", max_requests=40, window_seconds=60)
    clean_st = (body.status or "").strip().lower()
    if clean_st not in ("open", "in_review", "resolved"):
        raise HTTPException(status_code=400, detail="Allowed statuses: open, in_review, resolved")
    t = db.query(SupportTicket).filter(SupportTicket.id == ticket_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Support ticket not found")
    t.status = clean_st
    log_user_activity(
        db,
        current_admin.id,
        "admin_ticket_updated",
        f"Updated support ticket #{t.id} to status '{clean_st}'",
        entity_type="admin",
        entity_id=t.id,
    )
    db.commit()
    return {"id": t.id, "status": t.status}


@router.get("/audit-logs")
def get_admin_audit_logs(
    limit: int = Query(50, ge=1, le=200),
    _admin: User = Depends(require_admin_user),
    db: Session = Depends(get_db),
):
    users = {u.id: u.full_name for u in db.query(User).all()}
    logs = (
        db.query(UserActivityLog)
        .order_by(UserActivityLog.created_at.desc(), UserActivityLog.id.desc())
        .limit(limit)
        .all()
    )
    deliveries = (
        db.query(NotificationDelivery)
        .order_by(NotificationDelivery.created_at.desc(), NotificationDelivery.id.desc())
        .limit(40)
        .all()
    )
    return {
        "activities": [
            {
                "id": l.id,
                "user_id": l.user_id,
                "actor_name": users.get(l.user_id, f"User #{l.user_id}"),
                "action": l.action,
                "entity_type": l.entity_type,
                "summary": l.summary,
                "ip_address": l.ip_address,
                "created_at": l.created_at.strftime("%Y-%m-%d %H:%M UTC") if l.created_at else "",
            }
            for l in logs
        ],
        "deliveries": [
            {
                "id": d.id,
                "user_id": d.user_id,
                "channel": d.channel,
                "status": d.status,
                "provider_ref": d.provider_ref,
                "error_detail": d.error_detail,
                "created_at": d.created_at.strftime("%Y-%m-%d %H:%M UTC") if d.created_at else "",
            }
            for d in deliveries
        ],
    }


@router.post("/master-report/dispatch")
def trigger_master_report_dispatch(
    request: Request,
    force: bool = Query(False),
    current_admin: User = Depends(require_admin_user),
    db: Session = Depends(get_db),
):
    """Triggers a 1st-of-month Master Report notification run (safe & idempotent)."""
    enforce_rate_limit(request, "admin_mutation", max_requests=10, window_seconds=60)
    res = dispatch_monthly_master_reports(db, force=force)
    log_user_activity(
        db,
        current_admin.id,
        "admin_master_report_dispatch",
        f"Triggered master report dispatch (force={force}, sent={res.get('sent', 0)})",
        entity_type="admin",
    )
    db.commit()
    return res
