# FinMate — Hostinger Shared Hosting Deployment & 10 Lakh (1M) DAU Scaling Plan

> **Current Stack**: React + Vite + Tailwind + Capacitor (Frontend) | FastAPI + SQLAlchemy (Backend) | TiDB / MySQL (Database)  
> **Current Live URL**: `https://budget-buddy-6b2y.onrender.com`

---

## 1. Optimizations Already Applied in the Codebase

To make FinMate fast on mobile networks, low-end phones, and high concurrency:

1. **Database Connection Pooling & Timeout Hardening** (`backend/app/database.py`):
   - Enabled configurable MySQL/TiDB `QueuePool` (`DB_POOL_SIZE=20`, `DB_MAX_OVERFLOW=30`, `DB_POOL_TIMEOUT=15`, `pool_recycle=280`, `pool_pre_ping=True`, `connect_timeout=5`).
2. **Compound Database Indexes** (`backend/app/main.py`):
   - Added startup creation for 6 compound indexes covering the highest-traffic paths:
     - `idx_expenses_user_date` on `expenses(user_id, transaction_date)`
     - `idx_incomes_user_date` on `incomes(user_id, transaction_date)`
     - `idx_ge_group_status_date` on `group_expenses(group_id, status, expense_date)`
     - `idx_gm_user_status_group` on `group_members(user_id, status, group_id)`
     - `idx_notif_user_read_created` on `notifications(user_id, is_read, created_at)`
     - `idx_usess_user_revoked_exp` on `user_sessions(user_id, is_revoked, expires_at)`
3. **HTTP Compression & Edge Cache Headers** (`backend/app/main.py`):
   - Enabled `GZipMiddleware(minimum_size=500)` across all JSON API and HTML responses (typically 70–85% payload reduction on mobile data).
   - Added `Cache-Control: public, max-age=31536000, immutable` on hashed `/assets/*` bundles and `max-age=86400` on static icons, while enforcing `no-store, private, max-age=0` on `/api/admin/*`, `/api/auth/sessions*`, and `/api/reports/master*`.
4. **Frontend Code-Splitting & Lazy Screens** (`frontend/vite.config.js` & `frontend/src/App.jsx`):
   - Separated vendor chunks (`react-vendor`, `icons-vendor`, `alerts-vendor`) and lazy-loaded secondary screens (`Reports`, `MasterReport`, `AdminDashboard`, `Groups`, `Plan`, `Account`, `Gallery`, `MorePage`) so cold start downloads only what `Auth` / `Home` needs immediately.
5. **Native WebView Feel & Offline Cache** (`frontend/src/styles/index.css`, `Shell.tsx`, `lib/offline.ts`):
   - Added `viewport-fit=cover`, `env(safe-area-inset-top/bottom)` notches/home-indicator insets, `-webkit-tap-highlight-color: transparent`, `overscroll-behavior-y: contain`, `touch-action: manipulation`, native `@capacitor/status-bar` theme sync, and offline read cache + queued transaction sync.

---

## 2. Hostinger Shared Hosting Deployment Plan (Current Stage)

### Important Technical Reality About Hostinger Shared Hosting
Hostinger **Shared Hosting** (Single / Premium / Business Web Hosting with hPanel) is built for **static HTML/JS sites and PHP/LiteSpeed**, NOT long-lived Python ASGI servers (`uvicorn` / `gunicorn`), WebSockets, or always-on background schedulers (`start_reminder_scheduler()`). Specifically:
- Shared hosting kills idle background Python daemons, restricts RAM/CPU processes (`Entry Processes` cap ~20–40), and has no native systemd for `uvicorn`.
- Trying to force FastAPI into CGI on shared hosting causes slow cold starts (3–8s per request) and fails under concurrent load.

### Recommended Hostinger Shared Hosting Architecture (Zero Downtime & Fast!)
Use **Hostinger Shared Hosting for what it excels at** (Static Frontend + Custom Domain + SSL + Cloudflare CDN), and keep your **FastAPI API + Background Scheduler** on Render (or upgrade to Hostinger **KVM VPS** when ready):

1. **Domain & Frontend on Hostinger Shared Hosting (`https://yourdomain.com`)**:
   - Build the frontend locally targeting your backend API URL (keep Render as API `https://budget-buddy-6b2y.onrender.com` OR `https://api.yourdomain.com`):
     ```powershell
     cd d:\budget_buddy\frontend
     $env:VITE_API_BASE_URL="https://budget-buddy-6b2y.onrender.com"
     $env:VITE_PUBLIC_APP_URL="https://yourdomain.com"
     npm run build
     ```
   - Upload the contents of `d:\budget_buddy\frontend\dist\*` into Hostinger `public_html/` via hPanel File Manager or Git/FTP deploy.
   - Add a `public_html/.htaccess` file on Hostinger for HTTPS redirect, GZip, immutable caching, and React SPA routing:
     ```apache
     <IfModule mod_rewrite.c>
       RewriteEngine On
       RewriteBase /
       RewriteCond %{HTTPS} !=on
       RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]
       RewriteCond %{REQUEST_FILENAME} !-f
       RewriteCond %{REQUEST_FILENAME} !-d
       RewriteRule ^ index.html [L]
     </IfModule>

     <IfModule mod_headers.c>
       <FilesMatch "\.(js|css|woff2|ttf|svg|png)$">
         Header set Cache-Control "public, max-age=31536000, immutable"
       </FilesMatch>
       <FilesMatch "index\.html$">
         Header set Cache-Control "no-cache, no-store, must-revalidate"
       </FilesMatch>
     </IfModule>
     ```
2. **Backend API Configuration (Render / Subdomain `https://api.yourdomain.com`)**:
   - Point DNS `CNAME` `api.yourdomain.com` -> your Render service hostname (or Hostinger KVM VPS running `uvicorn`).
   - Update Backend Environment Variables:
     - `FRONTEND_URL=https://yourdomain.com`
     - `CORS_ORIGINS=https://yourdomain.com,https://www.yourdomain.com,capacitor://localhost,https://localhost`
     - `ADMIN_EMAILS=your-admin-email@example.com`
     - `SECRET_KEY=<64-char cryptographically random hex>`
   - Enable Cloudflare Free Proxy (Orange Cloud) in front of `yourdomain.com` so HTML/JS/CSS load from nearest Indian edge POPs in < 40 ms with free unlimited bandwidth.
3. **Database on TiDB Cloud**:
   - Keep `DATABASE_URL` pointing to TiDB Cloud (already SSL-secured). Shared hosting MySQL has strict 15–30 max connection limits and is unsuitable for multi-region mobile apps.

> **When you move Backend to Hostinger**: Upgrade from Shared Hosting to **Hostinger KVM 2 / KVM 4 VPS** (Ubuntu + Docker + Nginx + Gunicorn/Uvicorn + Redis).

---

## 3. Scaling Blueprint for 10 Lakh (1,000,000) Daily Active Users

At **10 Lakh (1M) DAU**:
- Typical traffic estimate: ~20–40 requests/user/day = **20M–40M requests/day**, with evening peak (~3x average) hitting **1,500 – 4,500+ requests/second**.
- A single Hostinger Shared Hosting plan or a single free/starter Render instance **cannot** sustain 1M DAU. Below is the exact multi-stage upgrade path as traffic scales:

### Stage 1: 10K – 100K DAU (Early Growth)
- Move FastAPI backend to **2–4 dedicated vCPU instances** (Hostinger KVM 4 / Render Pro / AWS ECS) running **`gunicorn -k uvicorn.workers.UvicornWorker -w 4 app.main:app`**.
- Add **Managed Redis (Upstash / Redis Cloud / Self-hosted)**:
  - Replace the single-process in-memory dictionary inside `app/services/rate_limiter.py` with **Redis atomic `INCR`/`EXPIRE` sliding windows** (critical as soon as `workers > 1`!).
  - Cache read-heavy dashboard/category lookups (`TTL 30–60s`, invalidated on write) and `SystemIntegrationConfig` vault reads in Redis (`TTL 60s`).
- Move receipt uploads (`backend/uploads/`) from local ephemeral disk to **Cloudflare R2 or AWS S3** with short-lived pre-signed URLs so horizontal backend scaling shares zero local filesystem state.

### Stage 2: 100K – 500K DAU (Scale-Up)
- **Decouple the Background Scheduler**: Extract `_scheduler_loop` (`pending_reminders.py` & `master_report_service.py`) out of the web process into a dedicated Worker Service (**Celery / ARQ + Redis** or **BullMQ**), running batch fan-outs of 1st-of-month Master Reports cleanly with rate-limited WhatsApp/FCM queues so HTTP API latency stays < 50 ms on the 1st of every month.
- **Database Read/Write Separation**:
  - Enable TiDB Dedicated or MySQL Primary + Read Replicas.
  - Route heavy read endpoints (`/api/admin/overview`, `/api/reports/*`, `/api/dashboard`) to a Read Replica session (`get_read_db`) while writes stay on Primary.
  - Use **Async SQLAlchemy (`aiomysql` / `asyncmy`)** for high I/O concurrency instead of synchronous threadpool blocking.

### Stage 3: 10 Lakh (1,000,000+) DAU (Production FinTech Scale)
- **Edge CDN + Load Balancer**: Cloudflare Load Balancer / AWS ALB distributing across **6–12 auto-scaling stateless FastAPI pods** across Mumbai (`ap-south-1`) & Singapore (`ap-southeast-1`).
- **Database Tier**: Distributed SQL (**TiDB Dedicated Cluster** with horizontal TiKV nodes, or vitess/sharded MySQL partitioned by `user_id` / `group_id`) with connection pooling (`DB_POOL_SIZE` tuned per pod so total connections stay under cluster limit).
- **Pre-Computed Materialized Monthly Summaries**: Store rolled-up monthly user/group totals in a summary table (`monthly_ledgers`) instead of scanning full history tables on every `/api/admin/overview` or `/api/reports/master` call.
- **Full Observability**: Prometheus metrics + OpenTelemetry + Sentry error tracking + P95 latency alerting (< 150 ms target).
