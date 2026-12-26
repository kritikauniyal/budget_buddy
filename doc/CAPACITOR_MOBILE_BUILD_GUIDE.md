# FinMate — Capacitor Android (`.aab`) & iOS (`.ipa`) Release Build Guide

> **Bundle / Package ID**: `com.finmate.app`  
> **App Name**: `FinMate`  
> **Tagline**: `Smart Finance. Better Living.`  
> **Default Server**: `https://budget-buddy-6b2y.onrender.com`

---

## 1. Native App UI, Icons & Splash Screens (Already Configured)

The Capacitor wrappers (`frontend/android` and `frontend/ios`) are configured to look and feel like a native mobile app:
- **App Icons & Adaptive Icons**: FinMate Navy (`#172554`) + White & Teal (`#2BB8A6`) **F** monogram generated across all Android mipmaps (`mdpi` through `xxxhdpi`, square, round, adaptive vector) and iOS `AppIcon-512@2x.png` (`1024x1024`, opaque per App Store rules).
- **Branded Splash Screens**: Deep Navy gradient splash with centered FinMate mark & tagline across Android portrait/landscape densities and iOS `2732x2732` Universal splash, dismissed smoothly once React mounts via `SplashScreen.hide()`.
- **Native Shell Polish**:
  - `@capacitor/status-bar` syncs Android/iOS status bar background (`#172554` Light / `#0A0F1E` Dark) with zero notch overlap (`overlaysWebView: false`).
  - `viewport-fit=cover` + `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)` protect notched/gesture displays.
  - Native WebView touch rules (`-webkit-tap-highlight-color: transparent`, `overscroll-behavior-y: contain`, `touch-action: manipulation`, Chrome UI `user-select: none`).
  - Android hardware Back button handles closing open sheets/modals before navigating history (`src/main.jsx`).

---

## 2. How to Generate Android Release `.aab` (Google Play Store)

### Prerequisites on Your PC
1. **Node.js 20+**
2. **Java JDK 17** (`temurin-17` recommended)
3. **Android Studio** (install Android SDK Platform 35/36 & Command-Line Tools via SDK Manager)

### Step 1 — Create Your Release Signing Keystore (One-Time Setup!)
> **CRITICAL**: Back up `finmate-release.jks` and its passwords in a secure password manager! Google Play rejects updates forever if you lose this key.

Open PowerShell in `d:\budget_buddy\frontend\android`:
```powershell
keytool -genkey -v -keystore finmate-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias finmate
```

### Step 2 — Create `keystore.properties` (Gitignored — Never Commit!)
Create `d:\budget_buddy\frontend\android\keystore.properties`:
```properties
storeFile=finmate-release.jks
storePassword=YOUR_STORE_PASSWORD
keyAlias=finmate
keyPassword=YOUR_KEY_PASSWORD
```
*(Already configured in `android/app/build.gradle` — `minifyEnabled true` + `shrinkResources true` + automatic `signingConfigs.release` when this file exists!)*

### Step 3 — Update Version Code & Production URL Before Every Release
1. In `d:\budget_buddy\frontend\android\app\build.gradle`, increment `versionCode` (e.g. `1 -> 2`) and `versionName` (e.g. `"1.0" -> "1.0.1"`).
2. *(Optional Push Notifications)* Download **`google-services.json`** from Firebase Console (`com.finmate.app`) and copy it to `d:\budget_buddy\frontend\android\app\google-services.json`.

### Step 4 — Build Frontend & Sync to Android
```powershell
cd d:\budget_buddy\frontend
$env:VITE_API_BASE_URL="https://budget-buddy-6b2y.onrender.com"   # Replace with custom domain when live
$env:VITE_PUBLIC_APP_URL="https://budget-buddy-6b2y.onrender.com" # Replace with custom domain when live
$env:RAYON_NUM_THREADS="1"; $env:TOKIO_WORKER_THREADS="1"; $env:UV_THREADPOOL_SIZE="1"
npm run cap:android
```

### Step 5 — Generate Signed Release `.aab` Bundle
```powershell
cd d:\budget_buddy\frontend\android
.\gradlew.bat bundleRelease
```
Your Play Store upload file is generated at:
> **`d:\budget_buddy\frontend\android\app\build\outputs\bundle\release\app-release.aab`**

*(To generate an installable test APK for direct Android phone testing instead: run `.\gradlew.bat assembleRelease` or `.\gradlew.bat assembleDebug`.)*

---

## 3. How to Generate iOS Build (`.ipa` / TestFlight / App Store)

iOS apps can **only** be compiled, signed, and uploaded from **macOS + Xcode** (either a Mac / MacStadium OR GitHub Actions `macos-latest`).

### Option A — Automated Check via GitHub Actions (No Mac Needed Yet)
1. Push your repo to GitHub.
2. Open **GitHub -> Actions -> `Build FinMate Mobile Apps (Capacitor Android & iOS)` -> Run workflow**.
3. Enter `server_url` (`https://budget-buddy-6b2y.onrender.com` or your future domain).
4. GitHub automatically builds Android `app-debug.apk` + `app-release.aab` artifacts AND verifies the full `xcodebuild` iOS archive on `macos-latest`.

### Option B — Final Signed App Store `.ipa` Build (On a Mac with Xcode 15/16+)
1. Enroll in the **Apple Developer Program** ($99/year).
2. Clone the repository on macOS and sync web assets:
   ```bash
   cd frontend
   npm ci
   VITE_API_BASE_URL="https://budget-buddy-6b2y.onrender.com" \
   VITE_PUBLIC_APP_URL="https://budget-buddy-6b2y.onrender.com" \
   npm run cap:ios
   ```
3. *(Optional Push Notifications)* Copy **`GoogleService-Info.plist`** from Firebase Console into `frontend/ios/App/App/GoogleService-Info.plist` (add it inside Xcode under **App** target) and add **Push Notifications** + **Background Modes -> Remote notifications** under **Signing & Capabilities**.
4. Open Xcode:
   ```bash
   npx cap open ios
   ```
5. In Xcode:
   - Select **App** project -> **Signing & Capabilities** -> select your **Apple Developer Team** (`Bundle Identifier: com.finmate.app`).
   - Increment **Version** & **Build** numbers.
   - Set destination device to **Any iOS Device (arm64)**.
   - Click **Product -> Archive**.
   - When Organizer opens, click **Distribute App -> App Store Connect -> Upload** to push directly to **TestFlight** and App Store review.
