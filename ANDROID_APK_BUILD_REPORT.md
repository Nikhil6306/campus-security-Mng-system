# Android APK Build Report — Campus Security Management System (CSMS)

## Build Summary

| Field | Value |
|---|---|
| **GitHub Repository** | `https://github.com/Nikhil6306/campus-security-Mng-system.git` |
| **Branch & Commit** | `main` (`200bd02649b075b9e10594f5f5ff84d8d713453a`) |
| **Build Date** | `2026-12-03` (`23:55 IST` / `18:26 UTC`) |
| **App Name** | `Security` |
| **Application ID** | `com.dsvv.campussecurity` |
| **Version Name / Code** | `1.0.0` (`versionCode: 1`) |
| **Target / Compile / Min SDK** | `targetSdk: 36`, `compileSdk: 36`, `minSdk: 24`, ABI `arm64-v8a` |
| **Production API URL** | `https://campus-security-management.vercel.app` |
| **Build Command** | `Set-Location "mobile\android"; $env:CMAKE_BUILD_PARALLEL_LEVEL = "1"; .\gradlew.bat assembleRelease --no-daemon --no-parallel --max-workers=1 "-Dorg.gradle.jvmargs=-Xmx1536m -XX:MaxMetaspaceSize=384m"` |
| **Build Status** | **Passed** (`BUILD SUCCESSFUL in 22m 5s`, 576 tasks: 128 executed, 448 up-to-date) |
| **Gradle Output APK** | `mobile/android/app/build/outputs/apk/release/Security.apk` (`55,395,360` bytes / `52.83 MB`) |
| **Required APK Paths** | `mobile/android/app/build/outputs/apk/release/app-release.apk` (`55,395,360` bytes) and `dist/CSMS-Security-Latest.apk` (`55,395,360` bytes) |
| **SHA-256 Checksum** | `1840A526DE10AA07090938E86B28B5033DDF8F118E7AA1494D1B9F94C19A94A4` |
| **Signing Status** | Signed with project `debug.keystore` via APK Signature Scheme v2 (`CN=Android Debug`, per `mobile/android/app/build.gradle`) |

---

## Mobile Code & Configuration Verified (`200bd02`)

- **Identical Router Screens (`mobile/src/app/*` & `mobile/app/*`):** Verified all 15 route files (`index.tsx`, `_layout.tsx`, `login.tsx`, `register.tsx`, `forgot-password.tsx`, `dashboard.tsx`, `scan.tsx`, `verification.tsx`, `check-in.tsx`, `check-out.tsx`, `history.tsx`, `notifications.tsx`, `emergency.tsx`, `emergency-history.tsx`, `profile.tsx`) match cleanly; Metro bundled `3,279` modules from `src/app` + `30` assets (`mobile/src/assets/*`).
- **API & Auth Configuration (`mobile/src/services/api.ts`, `mobile/.env`):**
  - Configured to call `https://campus-security-management.vercel.app`.
  - Authenticated photo loading in `mobile/src/app/verification.tsx` sends `getAuthHeaders()` (`Authorization: Bearer ...`) to `/api/visitor-photo/[id]`.
  - Guard registration (`register.tsx`), forgot-password OTP (`forgot-password.tsx`), email change OTP (`profile.tsx`), shift start/end, QR scan, check-in/check-out, emergency SOS, and logout all target the live production API endpoints with no mock responses.

---

## Verification Checks Completed

| Check | Result | Details |
|---|---|---|
| **Mobile TypeScript (`npm --prefix mobile run typecheck`)** | **Passed** | `tsc --noEmit --skipLibCheck` exited `0` (0 errors). |
| **APK Badging (`aapt2 dump badging`)** | **Passed** | Confirmed `com.dsvv.campussecurity`, `versionCode='1'`, `versionName='1.0.0'`, label `Security`, `arm64-v8a`. |
| **Permissions Declared** | **Passed** | Verified `android.permission.CAMERA`, `android.permission.INTERNET`, and `android.permission.ACCESS_NETWORK_STATE`. |
| **APK Signature (`apksigner verify`)** | **Passed** | `Verifies` cleanly using APK Signature Scheme v2 (`CN=Android Debug`). |
| **Hermes Bundle Inspection (`assets/index.android.bundle`)** | **Passed** | Confirmed Hermes bytecode (`C6-1F-BC-03`), `https://campus-security-management.vercel.app` present (`True`), `Register New Guard` / `/api/visitor-photo/` / `change-email/request` present (`True`). |
| **Secret & Dev-URL Hygiene Check** | **Passed** | Confirmed `localhost:3000`, `10.0.2.2`, `service_role`, `xxbeoomzxwbdwuvdcpsh`, `Security@123`, and `Admin@123` are **not** present (`False`) in the compiled release bundle. |

---

## Physical Device Installation Status

- **ADB Device Detected:** `1A19263210BA09GU` (`RMX3263`, Android `11`)
- **Installation:** `adb -s 1A19263210BA09GU install -r -d dist\CSMS-Security-Latest.apk` -> **`Performing Streamed Install: Success`** (`lastUpdateTime=2026-12-04 00:04:03`).
- **Startup & UI Verification:**
  - Launched `com.dsvv.campussecurity/.MainActivity` cleanly (`PID 22416`), zero crashes/exceptions in `logcat`.
  - Clean startup displayed the branded DSVV Security Portal (`Sign In with Guard Credentials` / `Register New Guard Account`).
  - Subsequent live device capture confirmed guard navigation onto `Scan Visitor QR` (`Camera Access Required` / `Allow Camera` + `Manual Visitor ID / Pass Lookup`).

---

## Remaining Issues / Notes

1. **Release Signing Keystore:** `mobile/android/app/build.gradle` currently sets `release.signingConfig = signingConfigs.debug` (`debug.keystore`). Before publishing to Google Play Store, configure a dedicated release upload keystore in `mobile/android/app/build.gradle`.
2. **Pending Guard Banner Matching (`mobile/src/services/api.ts`):** `loginGuard` checks `/pending administrator approval/i` while the backend returns `"awaiting Admin approval"`; pending guards still see the exact server error message cleanly in `login.tsx`, styled under the error text state rather than the amber `PENDING` notice card (left unmodified to preserve exact commit `200bd02`).
3. **Host Build Concurrency Note:** Running `gradlew.bat assembleRelease` with default multi-worker Gradle/CMake parallelism hit a Windows virtual memory/pagefile limit (`0x5AF`) during C++ compilation; single-worker flags (`--no-parallel --max-workers=1` and `CMAKE_BUILD_PARALLEL_LEVEL=1`) resolved the build cleanly.
