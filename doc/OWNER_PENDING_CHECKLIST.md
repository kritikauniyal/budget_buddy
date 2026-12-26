# FinMate — Owner Pending Actions & API Setup Checklist

Everything in code is implemented and tested. Complete the items below from your accounts/dashboard before opening public onboarding at scale or submitting to Play Store / App Store:

---

## 1. Admin Access & Production Environment Variables (Immediate)

Set these in **Render Dashboard -> Environment** (or your future VPS `.env`):

- [ ] **`ADMIN_EMAILS`**: Set your login email(s), e.g. `kittu@gmail.com` (comma-separated if multiple). Without this (or `is_admin=1` in DB), `/admin` shows access denied for safety.
- [ ] **`SECRET_KEY`**: Replace any default dev value with a **64-character cryptographically random secret** (`python -c "import secrets; print(secrets.token_hex(32))"`).
- [ ] **`APP_ENV=production`**: Ensures HSTS, strict MySQL/TiDB verification (no SQLite fallback), and stricter cookie/session rules.
- [ ] **`FRONTEND_URL` & `CORS_ORIGINS`**: Update when you connect your custom domain (e.g., `FRONTEND_URL=https://app.yourdomain.com`, `CORS_ORIGINS=https://app.yourdomain.com,capacitor://localhost,https://localhost`).
- [ ] **Open Admin Master Console**: Visit **`https://budget-buddy-6b2y.onrender.com/admin`** (or **Account -> Admin Master Console**) to inspect Business Insights and paste third-party keys below into the **Fernet-Encrypted Key Vault** under **API Keys**.

---

## 2. WhatsApp Notifications & 1st-of-Month Reports (**Interakt API** or Meta Cloud API)

In **Admin Master Console -> API Keys -> WhatsApp API (Interakt / Meta Cloud)**:

- **If using Interakt API (Recommended for India/SMB fast approval)**:
  - [ ] Log in to **Interakt Dashboard -> Settings -> Developer Settings** and copy your **Secret API Key**.
  - [ ] In FinMate **Admin -> API Keys -> WhatsApp API**, set:
    - Provider: `interakt`
    - API Endpoint URL: `https://api.interakt.ai/v1/public/message/`
    - Default Country Code: `+91`
    - Interakt API Key / Meta Access Token: *paste your Interakt Secret Key*
  - [ ] Click **Verify** inside the Admin Vault.
- **If using Meta WhatsApp Cloud API directly**:
  - [ ] Create Meta Business App -> WhatsApp product -> generate Permanent System User Token & Phone Number ID.
  - [ ] Set Provider: `meta_cloud`, URL: `https://graph.facebook.com/v20.0/<PHONE_ID>/messages`, Phone Number ID, and Permanent Access Token.
- **Optional**: Note that **WhatsApp opt-in** + **User phone numbers** saved in Profile determine which users receive instant alerts (1st-of-month Master Reports attempt delivery to every user with a valid phone number).

---

## 3. Firebase Push Notifications (FCM) — Android, iOS & Web

1. Create a project at [console.firebase.google.com](https://console.firebase.google.com).
2. Add **Android App** (`com.finmate.app`):
   - [ ] Download **`google-services.json`** and place it at `d:\budget_buddy\frontend\android\app\google-services.json` before building your release `.aab`.
3. Add **iOS App** (`com.finmate.app`):
   - [ ] Download **`GoogleService-Info.plist`**, place it in `d:\budget_buddy\frontend\ios\App\App\`, and upload your **APNs Auth Key (.p8)** inside Firebase Project Settings -> Cloud Messaging.
4. Add **Web App** (for Web Push VAPID):
   - [ ] Copy **Firebase Project ID**, **FCM v1 OAuth Access Token / Legacy Server Key**, and **Web Push VAPID Key**.
   - [ ] Paste them into **Admin Master Console -> API Keys -> Firebase Push (FCM)** and click **Verify**.

---

## 4. Google Sign-In (OAuth)

- [ ] Go to **Google Cloud Console -> APIs & Services -> Credentials -> OAuth 2.0 Client IDs**.
- [ ] Add Authorized JavaScript Origins: `https://budget-buddy-6b2y.onrender.com`, your future custom domain, and `https://localhost`.
- [ ] Add Android OAuth client (`com.finmate.app` + release keystore **SHA-1** fingerprint) and iOS OAuth client (`com.finmate.app`).
- [ ] Paste **Google Client ID** and **Google Client Secret** into **Admin Master Console -> API Keys -> Google OAuth Sign-In** (or set `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` env vars).

---

## 5. Email (SMTP) & Optional Payment Links

- [ ] **SMTP Gateway** *(Recommended before scaling)*: Sign up on Resend, Brevo, Amazon SES, or Mailgun, verify your domain SPF/DKIM, and add `SMTP Host`, `Port`, `Username`, `Sender Address`, and `SMTP API Key` in **Admin -> API Keys -> SMTP Email Gateway** so Password Reset & backup emails send reliably.
- [ ] **Payment Gateway** *(Optional for future automated UPI/Razorpay checkout)*: Add Razorpay `Key ID`, `Key Secret`, and `Webhook Secret` if you enable automated gateway verification later.

---

## 6. Mobile Store Submission Requirements (Play Store & App Store)

- [ ] **Upload Keystore (`finmate-release.jks`)**: Generate on your machine & save secure backup + `keystore.properties` (see [CAPACITOR_MOBILE_BUILD_GUIDE.md](./CAPACITOR_MOBILE_BUILD_GUIDE.md)).
- [ ] **Google Play Console Account** ($25 one-time): Complete Identity Verification, **Data Safety Form** (declare FinMate's Personal/Group expenses, optional receipts, email/phone, encrypted transit), **Privacy Policy URL**, and **Account Deletion URL/instructions**.
- [ ] **Apple Developer Account** ($99/year): Complete **App Privacy** details, upload **App Store Connect screenshots** (`6.7"` iPhone & `13"` iPad), provide a **Demo Reviewer Login** (`email + password`) for Apple App Review, and submit via TestFlight on macOS/Xcode.
- [ ] **Public Legal URLs on Your Domain**: Publish `/privacy-policy` and `/terms` links before Play Store / App Store submission.

---

## 7. Infrastructure Actions Before Reaching High Scale (10K -> 10 Lakh DAU)

- [ ] **Hostinger Domain & Static Hosting** *(if deploying frontend on Hostinger Shared Hosting)*: Upload `frontend/dist/*` + `.htaccess` to `public_html/`, point API to Render or Hostinger KVM VPS, and update `FRONTEND_URL` + `CORS_ORIGINS`.
- [ ] **Object Storage for Receipts**: Switch receipt uploads (`backend/app/routers/uploads.py`) from local server filesystem to **Cloudflare R2 / AWS S3** before running >1 backend server instance.
- [ ] **Redis Provisioning**: Required when scaling >1 FastAPI worker for distributed rate limiting (`rate_limiter.py`), caching, and Celery/ARQ background jobs (see [HOSTINGER_AND_1M_SCALING_PLAN.md](./HOSTINGER_AND_1M_SCALING_PLAN.md)).
