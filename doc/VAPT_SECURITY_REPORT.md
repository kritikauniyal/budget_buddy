# FinMate — Vulnerability Assessment & Penetration Testing (VAPT) Security Report

**Product:** FinMate (`Smart Finance. Better Living.`)
**Assessment Type:** Full-Stack Defensive API Bypass, Authorization, Session, File Handling & Input Validation VAPT
**Scope:** FastAPI Backend (`backend/app/**`), MySQL/TiDB Data Models (`backend/app/models/models.py`), React + Capacitor Frontend (`frontend/src/**`)
**Status:** All Discovered Critical, High, and Medium Vulnerabilities Remediated & Verified

---

## 1. Executive Summary

A full-stack defensive VAPT audit was conducted across FinMate's authentication flows, session management, guest access tokens, personal finance endpoints, shared group splitting/approval/settlement workflows, receipt storage, reporting/export engines, admin key vault, and rate-limiting middleware.

### Key Findings Summary

| Finding ID | Severity | CWE | Title | Status |
| :--- | :--- | :--- | :--- | :--- |
| **VAPT-01** | **CRITICAL** | CWE-640 / CWE-287 | Unverified Password Reset Token & HTTP Code Disclosure Allowing Unauthenticated Account Takeover | **FIXED & VERIFIED** |
| **VAPT-02** | **HIGH** | CWE-639 / CWE-284 | Cross-Tenant Category Deletion & Enumeration IDOR (`/api/categories`) | **FIXED & VERIFIED** |
| **VAPT-03** | **HIGH** | CWE-20 / CWE-840 | Missing Positive Monetary Bounds Allowing Negative/Zero Amounts in Incomes, Expense Updates & Group Inbox | **FIXED & VERIFIED** |
| **VAPT-04** | **HIGH** | CWE-200 / CWE-307 | Missing Brute-Force Rate Limits & Unmasked PII Directory Leakage (`/invitations/eligible-friends`, `/guest/restore`, `/upload/receipt`) | **FIXED & VERIFIED** |
| **VAPT-05** | **MEDIUM** | CWE-284 / CWE-862 | Inconsistent Guest Role Enforcement on Personal Welfare & Activation Endpoints (`/api/pillars/welfare`, `/api/pillars/activation`) | **FIXED & VERIFIED** |
| **VAPT-06** | **MEDIUM** | CWE-1236 | Spreadsheet Formula Injection Risk in Backend CSV & Excel Exports (`/api/reports/export/csv`, `/api/reports/export/excel`) | **FIXED & VERIFIED** |
| **VAPT-07** | **LOW** | CWE-284 | Legacy Attachment Fallback Ownership Check on Receipt Deletion (`/api/upload/receipts/{filename}`) | **FIXED & VERIFIED** |

---

## 2. Detailed Vulnerability Findings & Remediations

### VAPT-01 [CRITICAL]: Unverified Password Reset Token & HTTP Code Disclosure
- **CWE:** CWE-640 (Weak Password Recovery Mechanism for Forgotten Password), CWE-287 (Improper Authentication)
- **Affected Endpoints & Files:** `POST /api/auth/forgot-password`, `POST /api/auth/reset-password` ([auth.py](file:///d:/budget_buddy/backend/app/routers/auth.py))
- **Vulnerability Description:**
  1. `forgot_password` generated a temporary 6-character code, did not persist or hash it in the database, and returned `reset_code` directly in the HTTP JSON response while distinguishing missing accounts with HTTP `404`.
  2. `reset_password` only validated `len(reset_token.strip()) >= 4` without verifying any stored token hash, expiration, or attempt limit. Any unauthenticated caller knowing an account email could supply any 4+ character string to reset any user or admin password.
- **Remediation Applied:**
  - Added the `password_reset_tokens` table ([models.py](file:///d:/budget_buddy/backend/app/models/models.py) — `PasswordResetToken` with `user_id`, SHA-256 `token_hash`, `attempts`, `is_used`, `expires_at`, `used_at`).
  - Replaced `forgot_password` with a non-enumerating `200 OK` response, invalidating prior unused tokens for that account, generating an 8-character cryptographically random token hashed with SHA-256 (`15-minute` TTL), attempting SMTP dispatch via encrypted vault credentials (`smtp_email`), and suppressing `reset_code` from HTTP responses whenever `settings.is_production` is enabled.
  - Replaced `reset_password` with strict token verification via `hmac.compare_digest`, 15-minute expiry validation, 5-attempt lockout, single-use invalidation, atomic `UserSession` revocation (`is_revoked=True`) across all active sessions, and security audit logging.

### VAPT-02 [HIGH]: Cross-Tenant Category Deletion & Enumeration IDOR
- **CWE:** CWE-639 (Authorization Bypass Through User-Controlled Key)
- **Affected Endpoints & Files:** `GET /api/categories`, `POST /api/categories`, `DELETE /api/categories/{category_id}` ([categories.py](file:///d:/budget_buddy/backend/app/routers/categories.py))
- **Vulnerability Description:**
  - `get_categories` queried all rows across `ExpenseCategory` and `IncomeCategory` globally, leaking other users' custom category names.
  - `delete_category` verified `Expense.category_id == category_id` globally across all tenants and deleted `ExpenseCategory`/`IncomeCategory` without verifying `cat.user_id == current_user.id`, allowing an authenticated registered user to delete unused custom categories owned by another user or shared default categories (`user_id=None`).
- **Remediation Applied:**
  - Scoped `get_categories` strictly to `(user_id == current_user.id) | (user_id IS NULL)`.
  - Enforced strict ownership check (`cat.user_id == current_user.id`, returning HTTP `403` otherwise) and user-scoped transaction usage check in `delete_category`.
  - Added strict non-empty trimmed name length validation (`1..60` chars) on `create_category`.

### VAPT-03 [HIGH]: Missing Positive Monetary Validation on Financial Inputs
- **CWE:** CWE-20 (Improper Input Validation), CWE-840 (Business Logic Errors)
- **Affected Endpoints & Files:**
  - `POST /api/incomes`, `PUT /api/incomes/{income_id}` ([incomes.py](file:///d:/budget_buddy/backend/app/routers/incomes.py))
  - `PUT /api/expenses/{expense_id}` ([expenses.py](file:///d:/budget_buddy/backend/app/routers/expenses.py))
  - `POST /api/group-inbox` ([group_inbox.py](file:///d:/budget_buddy/backend/app/routers/group_inbox.py))
- **Vulnerability Description:**
  - Income creation/update accepted negative or zero decimal amounts; personal expense update silently ignored negative/zero amounts (`if item.amount and item.amount > 0`) instead of rejecting malformed inputs; and `POST /api/group-inbox` accepted zero or negative amounts.
- **Remediation Applied:**
  - Added finite, strictly positive `Decimal > 0.00` validation (`400 Bad Request` on `<= 0` or non-finite values) across all three modules.

### VAPT-04 [HIGH]: Missing Brute-Force Rate Limits & Unmasked User Directory Leakage
- **CWE:** CWE-200 (Exposure of Sensitive Information), CWE-307 (Improper Restriction of Excessive Authentication Attempts)
- **Affected Endpoints & Files:**
  - `POST /api/invitations/guest/restore`, `GET /api/invitations/{token}`, `GET /api/invitations/group/{group_id}/eligible-friends` ([invitations.py](file:///d:/budget_buddy/backend/app/routers/invitations.py))
  - `POST /api/upload/receipt` ([uploads.py](file:///d:/budget_buddy/backend/app/routers/uploads.py))
- **Vulnerability Description:**
  - `/guest/restore` and `GET /invitations/{token}` lacked `enforce_rate_limit`, allowing rapid automated recovery/invitation token guessing.
  - `/eligible-friends` returned up to 50 full unmasked registered user emails and phone numbers without rate limiting, enabling directory scraping by any group member.
  - `/upload/receipt` lacked upload rate limiting against storage-exhaustion floods.
- **Remediation Applied:**
  - Added sliding-window rate limits (`10/min` on `guest/restore`, `30/min` on `inspect_invitation` and `eligible-friends`, `25/min` on `upload_receipt`).
  - Masked email (`ab***@domain.com`) and phone (`******1234`) fields in `eligible-friends` responses and tightened the result cap to 20 matching records while preserving invitation creation by `invited_user_id`.

### VAPT-05 [MEDIUM]: Inconsistent Guest Role Enforcement on Personal Guardrails
- **CWE:** CWE-284 (Improper Access Control), CWE-862 (Missing Authorization)
- **Affected Endpoints & Files:** `GET /api/pillars/welfare`, `PUT /api/pillars/welfare`, `GET /api/pillars/activation` ([pillars.py](file:///d:/budget_buddy/backend/app/routers/pillars.py))
- **Vulnerability Description:** Guest accounts (whose scope is strictly invited group participation and are blocked `403` from `/api/expenses`, `/api/incomes`, `/api/budgets`, `/api/savings`, and `/api/reports/master`) could read and mutate personal welfare reserve settings and personal activation milestones via `get_current_user`.
- **Remediation Applied:** Upgraded those three personal-scope endpoints from `get_current_user` to `require_registered_user` (`403` for guest tokens/cookies).

### VAPT-06 [MEDIUM]: CSV / Excel Spreadsheet Formula Injection
- **CWE:** CWE-1236 (Improper Neutralization of Formula Elements in a CSV File)
- **Affected Endpoints & Files:** `GET /api/reports/export/csv`, `GET /api/reports/export/excel` ([reports.py](file:///d:/budget_buddy/backend/app/routers/reports.py)), Client CSV helper ([report.ts](file:///d:/budget_buddy/frontend/src/lib/report.ts))
- **Vulnerability Description:** User-supplied text fields (`description`, `full_name`, group/category names) starting with `=`, `+`, `-`, `@`, `\t`, or `\r` could be interpreted as formulas when exported CSV/XLSX reports are opened in Microsoft Excel or LibreOffice Calc.
- **Remediation Applied:** Added `_csv_safe` / `_csv_row` prefix neutralization (`'`) on all untrusted string cells in backend CSV and XLSX exports, and added `\r` to the client CSV sanitizer regex in `report.ts`.

### VAPT-07 [LOW]: Legacy Receipt Attachment Fallback Ownership Check
- **CWE:** CWE-284 (Improper Access Control)
- **Affected Endpoint & File:** `DELETE /api/upload/receipts/{filename}` ([uploads.py](file:///d:/budget_buddy/backend/app/routers/uploads.py))
- **Remediation Applied:** Added explicit filename ownership enforcement (`receipt_{current_user.id}_`) whenever an `ExpenseAttachment` metadata row is absent (`att is None`), preventing another group member from attempting deletion of legacy unindexed receipt filenames.

---

## 3. Verified Security Controls Inventory (Passing Baseline)

The following existing controls were audited and confirmed intact:
1. **Authentication & Session Revocation (`dependencies/auth.py`, `auth.py`):**
   - Passwords hashed with `bcrypt` (`utils/security.py`).
   - JWT tokens verified with `HS256` signature, expiration check, and active `UserSession` (`jti`, `is_revoked=False`, `expires_at >= utcnow`) lookup on every request; `/logout` and password changes/resets revoke JWT `jti` sessions in MySQL immediately.
   - Google Sign-In verifies RS256 OIDC ID tokens cryptographically against Google's public JWKS (`accounts.google.com`), verifying `aud`, `iss`, `exp`, `email_verified`.
   - Mass-assignment escalation blocked: `UserCreate` schema ignores admin/role flags; new accounts always default `is_admin=False`.
2. **Admin RBAC & Encrypted Key Vault (`admin.py`, `vault_service.py`):**
   - All `/api/admin/**` endpoints depend on `require_admin_user` (`403` for standard registered users and guests).
   - Admin third-party keys (`whatsapp_interakt`, `firebase_push`, `google_oauth`, `smtp_email`) stored encrypted at rest using Fernet (`vault_service.py`), masked on read, and rejected for self-demotion (`last admin`).
3. **Guest Session Cookie Security (`utils/security.py`, `invitations.py`):**
   - `HttpOnly`, `SameSite=Lax`, `Secure` (production) cookies storing only random token hashes (`GuestSession.session_token_hash`).
   - Single-use targeted invitations enforced; guests scoped strictly to their invited active groups (`403` on non-member groups and all personal finance endpoints).
4. **File Upload & Path Traversal Protections (`uploads.py`):**
   - Allowlist of extensions (`.jpg`, `.jpeg`, `.png`, `.webp`, `.pdf`), strict file signature / magic-byte inspection, 10 MB size cap, `os.path.realpath` containment guard, `X-Content-Type-Options: nosniff`, and authorization check (`_can_user_access_attachment`) before serving or deleting.
5. **Security HTTP Headers (`main.py`):**
   - `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, `Strict-Transport-Security` (in production), and `Cache-Control: no-store` on sensitive endpoints (`/api/admin`, `/api/auth/sessions`, `/api/reports/master`).
6. **Production Fail-Closed Config (`config.py`):**
   - Rejects SQLite fallback, ephemeral random secrets, or localhost CORS origins when `ENVIRONMENT=production`.

---

## 4. Defensive Security & Regression Verification Results

All VAPT remediations and end-to-end flows were verified against the live local FastAPI + TiDB Cloud test instance (`127.0.0.1:8000`) using isolated `appr_*` test accounts with full database cleanup afterward:

- **VAPT Defensive Boundary Suite (`verify_vapt_fixes.py`)**: **59 / 59 PASSED**
  - Security response headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`).
  - Unauthenticated HTTP `401` rejections across all protected personal, group, notification, report, and admin endpoints.
  - Mass-assignment `is_admin=true` escalation blocked during registration (`is_admin: false`) and HTTP `403` on Admin APIs.
  - **VAPT-01**: Non-enumerating `200` on unknown email reset requests; arbitrary/short reset codes rejected (`400`); 5 failed attempts trigger token invalidation; single-use verified code updates password, revokes previous JWT `jti` sessions (`401`), and prevents replay (`400`).
  - **VAPT-02**: Cross-tenant category isolation verified (`403` on deleting another user's category, non-enumeration across `GET /api/categories`, blank category `400`).
  - **VAPT-03**: Negative/zero income, expense update, and group-inbox amount mutations rejected (`400`).
  - **VAPT-04 & VAPT-05**: Private receipt upload rejects spoofed magic bytes and disallowed extensions (`400`), strips path traversal, and blocks cross-tenant access/deletion (`403`); `/invitations/group/{id}/eligible-friends` masks emails/phones and caps at 20 rows; guest cookie (`bb_guest_session`) blocked (`403`) from `/expenses`, `/incomes`, `/budgets`, `/savings`, `/reports/master`, `/pillars/welfare`, `/pillars/activation`, and `/admin/overview`; single-use targeted invitation replay blocked; brute-force rate limit (`429`) verified on `/api/invitations/guest/restore`.
  - **VAPT-06**: Backend CSV & Excel exports neutralize leading formula characters (`'=` prefix) without regression.
- **Admin RBAC & Key Vault Suite (`verify_admin_security.py` + `verify_admin_security_e2e.mjs`)**: Passed completely (`encrypted_not_plaintext: true`, `masked_never_exposes_secret: true`, `rate_blocked_429: true`, `bobBlockedInUi: true`, `bobSessionKilledStatus: 401`, `axeCriticalCount: 0`, `desktopOverflow: false`, `mobileOverflow: false`).
- **Master Report & Charts E2E Suite (`verify_master_report.py` + `verify_master_report_e2e.mjs`)**: Passed completely (unauthenticated block, verified session gate, PDF `%PDF-` export, Personal & Groups chart analytics, `axeCriticalCount: 0`, `revokedLockedOut: true`).
- **Capacitor CORS Check (`verify_capacitor_cors.py`)**: Passed across `capacitor://localhost`, `https://localhost`, `http://localhost`, and `https://budget-buddy-6b2y.onrender.com`.
- **Frontend Static & Unit Checks**: `tsc --noEmit` (0 errors), `oxlint` (0 errors, 38 warnings), `vitest` (4 files / 113 tests passed), `vite build` succeeded cleanly, synced to `backend/app/static/dist`, `frontend/android`, and `frontend/ios`.
- **Database Integrity**: Cleanup verified after every run — `base_users`: `{1: "kittu", 2: "chhotu", 5: "S13Guest_26554bd0"}`, `base_groups`: `{2: "yariyaan"}`, `total_users: 3`, `total_groups: 1`.

