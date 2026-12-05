<p align="center">
  <img src="docs/screenshots/README-assets/csms-banner.png" alt="Campus Security Management System Banner" width="100%" />
</p>

# Campus Security Management System

[![Next.js](https://img.shields.io/badge/Next.js-15.5-000000?style=flat-square&logo=next.js)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19.0-2563EB?style=flat-square&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3.4-0EA5E9?style=flat-square&logo=tailwind-css)](https://tailwindcss.com/)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL_&_Storage-10B981?style=flat-square&logo=supabase)](https://supabase.com/)
[![Expo Android](https://img.shields.io/badge/Android-Expo_SDK_57_/_RN_0.86-1E293B?style=flat-square&logo=android)](https://expo.dev/)

**Live Web Application:** [https://campus-security-management.vercel.app](https://campus-security-management.vercel.app)  
**Institution:** Dev Sanskriti Vishwavidyalaya (DSVV), Haridwar, Uttarakhand

---

## Project Overview

The **Campus Security Management System (CSMS)** is a full-stack campus access control, digital visitor pass, gate verification, and security guard operations platform. It unifies public visitor pre-registration, 24-hour IST visit scheduling, cryptographic QR pass issuance, administrative oversight, and a dedicated native Android application (`com.dsvv.campussecurity`) used by security personnel at campus gates.

### Core Objectives

* **Zero-Trust Gate Verification:** QR codes store only an HMAC-SHA256 signed opaque token (`<nonce>.<signature>`) or booking reference—never visitor PII. Validity, visit date, pass expiry, and facial photo retrieval are enforced server-side.
* **24-Hour Same-Day Scheduling (IST):** Visitors can submit requests for any hour (`00:00 – 23:59 IST`) on a valid visit date while past dates, expired passes, tampered tokens, and duplicate check-ins remain blocked.
* **Multi-Surface Operations:** Combines a responsive Next.js web application for visitors, faculty, students, guards, and administrators with a native Android mobile client featuring camera QR scanning and silent JWT session refresh.
* **Offline-Resilient Dual Persistence:** Pairs Node.js SQLite (WAL mode + `sync_outbox`) with Supabase PostgreSQL, Row Level Security (RLS), and private Supabase Storage (`campus-security` bucket) for visitor photographs.

---

## Web Application

### Desktop Interface

Captured directly from the running Next.js web application at **1440 × 900** desktop resolution.

#### Public Portal, Visitor Registration & Digital QR Pass

| Public Homepage | Visitor Registration Portal |
| :---: | :---: |
| <img src="docs/screenshots/web/desktop/01-public-homepage.png" alt="Public Homepage Desktop" width="430" /> | <img src="docs/screenshots/web/desktop/02-visitor-registration.png" alt="Visitor Registration Desktop" width="430" /> |
| *Landing portal with campus overview and quick visitor pre-booking entry.* | *Pre-booking portal header, policy summary cards, and Section A details.* |

| 24-Hour Visit Schedule & Photo Capture | Digital QR Visitor Pass |
| :---: | :---: |
| <img src="docs/screenshots/web/desktop/03-visitor-booking-form.png" alt="Visitor Booking Form Schedule Desktop" width="430" /> | <img src="docs/screenshots/web/desktop/04-qr-visitor-pass.png" alt="QR Visitor Pass Desktop" width="430" /> |
| *Section B & C schedule (`00:00 – 23:59 IST`) and live facial photograph upload.* | *Printable & downloadable digital visitor pass with opaque QR verification code.* |

#### Admin Authentication & Operations Console

| Admin Sign-In Portal | Administrative Security Dashboard |
| :---: | :---: |
| <img src="docs/screenshots/web/desktop/05-admin-login.png" alt="Admin Login Desktop" width="430" /> | <img src="docs/screenshots/web/desktop/06-admin-dashboard.png" alt="Admin Dashboard Desktop" width="430" /> |
| *Role-isolated Admin login console with OTP recovery and guard registration links.* | *Real-time gate telemetry, active occupancy, pending approvals, and alerts.* |

| Visitor Management Registry | Live Gate Monitoring (Check-In / Check-Out) |
| :---: | :---: |
| <img src="docs/screenshots/web/desktop/07-visitor-management.png" alt="Visitor Management Desktop" width="430" /> | <img src="docs/screenshots/web/desktop/08-live-visitor-monitoring.png" alt="Live Visitor Monitoring Desktop" width="430" /> |
| *Searchable visitor log with status filters and single-click approval controls.* | *Gate lookup, pass scanner launch, active campus table, and movement feed.* |

| Security Guard Management | Incident Management |
| :---: | :---: |
| <img src="docs/screenshots/web/desktop/09-security-guard-management.png" alt="Security Guard Management Desktop" width="430" /> | <img src="docs/screenshots/web/desktop/10-incident-management.png" alt="Incident Management Desktop" width="430" /> |
| *Guard roster overview, active duty counts, and self-registration approvals.* | *Categorized campus safety incidents with severity tags and resolution actions.* |

| Reports & Analytics |
| :---: |
| <img src="docs/screenshots/web/desktop/11-reports-analytics.png" alt="Reports and Analytics Desktop" width="680" /> |
| *Date-range and department filters with CSV formula-safe export and print views.* |

---

### Mobile Responsive Interface

Captured using browser mobile device emulation at **390 × 844** (`deviceScaleFactor: 2`).

| Public Homepage | Registration Form | Schedule & Photo | Digital QR Pass |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/web/mobile/01-public-homepage.png" alt="Public Homepage Mobile" width="195" /> | <img src="docs/screenshots/web/mobile/02-visitor-registration.png" alt="Visitor Registration Mobile" width="195" /> | <img src="docs/screenshots/web/mobile/03-visitor-booking-form.png" alt="Booking Form Mobile" width="195" /> | <img src="docs/screenshots/web/mobile/04-qr-visitor-pass.png" alt="QR Visitor Pass Mobile" width="195" /> |

| Admin Login | Admin Dashboard | Visitor Management | Live Gate Monitoring |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/web/mobile/05-admin-login.png" alt="Admin Login Mobile" width="195" /> | <img src="docs/screenshots/web/mobile/06-admin-dashboard.png" alt="Admin Dashboard Mobile" width="195" /> | <img src="docs/screenshots/web/mobile/07-visitor-management.png" alt="Visitor Management Mobile" width="195" /> | <img src="docs/screenshots/web/mobile/08-live-visitor-monitoring.png" alt="Live Gate Monitoring Mobile" width="195" /> |

| Guard Management | Incident Management | Reports & Analytics |
| :---: | :---: | :---: |
| <img src="docs/screenshots/web/mobile/09-security-guard-management.png" alt="Guard Management Mobile" width="220" /> | <img src="docs/screenshots/web/mobile/10-incident-management.png" alt="Incident Management Mobile" width="220" /> | <img src="docs/screenshots/web/mobile/11-reports-analytics.png" alt="Reports and Analytics Mobile" width="220" /> |

---

### Desktop vs Mobile Web Application Comparison

| Capability | Desktop Web (`1440 × 900`) | Mobile Responsive Web (`390 × 844`) |
| :--- | :--- | :--- |
| **Navigation Chrome** | Fixed left operational sidebar + full top utility bar | Collapsible drawer menu + compact top header |
| **KPI & Overview Cards** | Multi-column 4-up metric grid with inline quick actions | Single-column touch-friendly stacked KPI cards |
| **Visitor & Gate Tables** | Full tabular registries with inline approve/check-in buttons | Responsive cards & horizontally constrained lookup controls |
| **Visitor Form & QR Pass** | Two-column arrival/departure schedule alongside QR preview | Vertical single-column flow optimized for mobile camera/pass viewing |

---

## Android Mobile Application

Genuine screenshots captured from the compiled CSMS Android application (`com.dsvv.campussecurity`) connected to the live production API, with visitor personal identifiers redacted for privacy.

| Guard Portal Launch | Guard Duty Dashboard | Live Camera QR Scanner | Verified Entry Card |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/android/01-guard-portal-login.png" alt="Android Guard Login" width="195" /> | <img src="docs/screenshots/android/02-guard-dashboard.png" alt="Android Guard Dashboard" width="195" /> | <img src="docs/screenshots/android/03-qr-scanner.png" alt="Android QR Scanner" width="195" /> | <img src="docs/screenshots/android/04-visitor-verification.png" alt="Android Visitor Verification" width="195" /> |
| *Branded guard sign-in and self-registration launch.* | *Shift status (`ON DUTY`) and live gate metrics.* | *Camera barcode frame with flashlight and manual ID fallback.* | *Server-verified `APPROVED` pass card with `Mark IN` action.* |

| Gate Check-In Confirmation | Visitor & Gate History | Emergency & SOS Log | Guard Officer Profile |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/android/05-visitor-checkin-confirm.png" alt="Android Check-In Confirm" width="195" /> | <img src="docs/screenshots/android/06-visitor-history.png" alt="Android Visitor History" width="195" /> | <img src="docs/screenshots/android/07-alerts-notifications.png" alt="Android Emergency Alerts" width="195" /> | <img src="docs/screenshots/android/08-guard-profile.png" alt="Android Guard Profile" width="195" /> |
| *Explicit confirmation dialog before recording entry.* | *Searchable registry with status filter chips.* | *Real-time SOS incident feed and emergency dispatch.* | *Active post badge, notification toggles, and security norms.* |

---

## Core Features

* **4-Section Visitor Pre-Booking Wizard:** Structured form capturing visitor identity, additional visitor count, conditional host selection, 24-hour (`00:00 – 23:59 IST`) visit schedule, vehicle declaration, and mandatory facial photograph upload.
* **Signed Opaque QR Passes:** Generates HMAC-SHA256 signed pass tokens (`<nonce>.<sig>`) that carry zero embedded PII and support cross-secret validation while rejecting forged, tampered, past-date, expired, and already-checked-out passes.
* **Two-Way Gate Check-In / Check-Out State Machine:** Separates scan verification (`POST /api/gate/verify`) from state transitions (`POST /api/gate/check-in` and `POST /api/gate/check-out`) so scanning never auto-toggles entry or exit.
* **5-Layer Role-Based Access Control (RBAC):** Dedicated login portals and enforcement across Next.js Edge middleware, server layouts, client access guards, API `requireRole()` checks, and Supabase Row Level Security (`super_admin`, `admin`, `security`, `teacher`, `student`, `visitor`).
* **Guard Shift Sessions, Handover & SOS:** Shift activation/handover logging, equipment checklists, patrol route submissions, guard self-registration approval workflow, and emergency SOS alerts.
* **Persistent Token Refresh for Mobile Shifts:** `/api/auth/refresh` paired with automatic mobile `401` refresh-and-retry prevents active guard shifts from breaking after 1-hour JWT expiration.
* **OTP Password Recovery & Email Notifications:** Cryptographic 6-digit OTP reset and 2-step email update with attempt lockouts, cooldowns, and Resend/EmailJS delivery.
* **CSV Formula-Neutralized Reporting:** Multi-tab reporting across visitors, daily movements, teacher meetings, guard activity, vehicles, incidents, and emergencies.

---

## Technology Stack

### Web Application & API Backend

| Layer | Technologies |
| :--- | :--- |
| **Framework** | Next.js 15.5 (App Router, API Route Dispatcher) |
| **Language & Runtime** | TypeScript 5.7, Node.js 24 |
| **UI & Styling** | React 19, Tailwind CSS 3.4, Radix UI, Lucide React, Sonner |
| **QR & Media** | `qrcode.react`, `jsQR`, server-side photo storage & MIME verification |
| **Validation & Auth** | Zod schemas, scrypt password hashing, `httpOnly` cookies + Bearer JWT |

### Native Android Application (`/mobile`)

| Layer | Technologies |
| :--- | :--- |
| **Framework** | React Native 0.86 / Expo SDK 57 |
| **Routing** | Expo Router (file-based navigation in `mobile/src/app/`) |
| **Device Capabilities** | `expo-camera`, `expo-image-picker`, `lucide-react-native`, offline action outbox |
| **Build System** | Native Android Gradle project (`com.dsvv.campussecurity`, `arm64-v8a`) |

### Database, Storage & Integrations

| Layer | Technologies |
| :--- | :--- |
| **Cloud Database** | Supabase PostgreSQL 15+ with SQL migrations & Row Level Security (RLS) |
| **Local / Offline Database** | Node.js built-in `node:sqlite` (WAL mode + durable `sync_outbox` queue) |
| **Object Storage** | Supabase Storage (`campus-security` private bucket, authenticated proxy delivery) |
| **Notifications & Webhooks** | Meta WhatsApp Cloud Graph API, Resend / EmailJS transactional email |
| **Hosting** | Vercel Production (`https://campus-security-management.vercel.app`) |

---

## System Architecture

```mermaid
flowchart TD
    subgraph Clients["Client Layer"]
        Visitor["Public Visitor Web<br/>(/pre-book-visit, /visitor/pass)"]
        Admin["Admin & Faculty Consoles<br/>(/admin/*, /teacher/*)"]
        Android["Android Guard App<br/>(com.dsvv.campussecurity)"]
    end

    subgraph Server["Next.js 15 Application & API Layer"]
        MW["Edge Middleware (middleware.ts)<br/>Role Route Protection"]
        API["REST API Dispatcher<br/>(app/api/[...route]/route.ts)"]
        Services["Domain Services<br/>(bookings, gate, pass-token, auth, guard-duty)"]
        PhotoStore["Private Photo Proxy<br/>(/api/visitor-photo/[id])"]
    end

    subgraph Persistence["Persistence & Storage"]
        SQLite[("Local SQLite + sync_outbox<br/>(.data/campus-security.db)")]
        SupabaseDB[("Supabase PostgreSQL<br/>(RLS + Migrations)")]
        SupabaseBucket[("Supabase Storage<br/>(campus-security Bucket)")]
    end

    subgraph External["Messaging"]
        WA["Meta WhatsApp Cloud API"]
        Email["Resend / EmailJS"]
    end

    Visitor --> MW
    Admin --> MW
    Android -->|HTTPS + Bearer JWT + Refresh| API
    MW --> API
    API --> Services
    API --> PhotoStore
    Services --> SQLite
    Services -->|Synced Persistence| SupabaseDB
    PhotoStore --> SupabaseBucket
    Services --> WA
    Services --> Email
```

---

## QR-Based Visitor Verification Workflow

1. **Booking & Photo Capture:** Visitor submits personal details, 24-hour (`00:00 – 23:59 IST`) visit slot on a valid date, optional vehicle info, and facial photo.
2. **Pass Token Issuance:** Server stores the photo in private storage, persists the visit record, and signs an opaque pass token via HMAC-SHA256 (`lib/server/services/pass-token.ts`).
3. **Gate Scan (`POST /api/gate/verify`):** Security guard scans the QR pass from the Android app or web console. Server validates token integrity, booking status (`Approved`), visit date (`visitDate === today IST`), and expiration before returning visitor identity and authenticated photo URL.
4. **Explicit Entry (`POST /api/gate/check-in`):** Guard verifies the visitor's face against the loaded photo and confirms Check-In. Status updates atomically to `Checked In`, a `check_logs` entry is recorded, and duplicate Check-Ins return `409 Conflict`.
5. **Explicit Exit (`POST /api/gate/check-out`):** On departure scan (`nextAction: "check-out"`), guard records Check-Out (`Checked Out`), invalidating further reuse of the pass (`used`).

---

## Database and Supabase Integration Overview

* **Relational Migrations:** Located in `supabase/migrations/` (`0001_schema.sql` through `0025_seed_accounts.sql`), covering users/profiles, departments, teachers, visitors, `visit_requests`, `check_logs`, `campus_settings`, guard shifts/handovers, patrol checkpoints, incidents, emergencies, student outpasses, and OTP security audit logs.
* **Row Level Security (RLS):** Hardened policies restrict visitor bookings, guard registrations, and administrative operations; server routes execute privileged mutations via `getSupabaseAdminClient()` only after `requireRole()` verification.
* **Settings & Pass Sync:** Updates to `campus_settings` persist to both local SQLite and Supabase (`id = 1`), and non-retryable `sync_outbox` constraint failures are cleanly pruned while network outages remain durably queued.
* **Private Visitor Photo Storage:** Uploaded photographs are stored inside the private `campus-security` bucket and streamed only through `/api/visitor-photo/[id]` to authenticated gate operators and administrators.

---

## Installation Instructions

### Prerequisites

* Node.js `v20+` (verified on `v24.18.0`) and npm `v10+`
* Git
* For Android builds: Android SDK (`compileSdk 36`, `minSdk 24`) and JDK 17

### 1. Clone and Install Dependencies

```powershell
git clone https://github.com/Nikhil6306/campus-security-Mng-system.git
cd "campus-security-Mng-system"

# Web application dependencies
npm install

# Mobile application dependencies
cd mobile
npm install
cd ..
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env.local` (never commit `.env` or `.env.local`):

```env
NEXT_PUBLIC_APP_URL=http://localhost:3000
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
PASS_TOKEN_SECRET=your_pass_signing_secret
DATABASE_DRIVER=sqlite
DATABASE_FILE=.data/campus-security.db
```

### 3. Run Locally

```powershell
# Start Next.js development server
npm run dev

# Build Android Release APK
cd mobile\android
.\gradlew.bat assembleRelease --no-daemon
```

---

## Project Structure

```text
campus-security-Mng-system/
├── app/                          # Next.js App Router pages, portals, and API dispatcher
│   ├── (public)/                 # Public homepage, pre-booking portal, guides, status lookup
│   ├── admin/                    # Admin console (dashboard, visitors, check-in, guards, incidents, reports)
│   ├── super-admin/              # Super Administrator console
│   ├── security/                 # Web gate operator console and scanner
│   ├── teacher/                  # Faculty host dashboard & availability
│   ├── student/                  # Student hostel outpass portal
│   └── api/                      # Catch-all Next.js API route dispatcher
├── components/                   # Shared UI primitives, visitor wizard, pass view, admin & guard modules
├── docs/
│   ├── screenshots/              # Verified Web Desktop, Web Mobile & Android screenshots
│   └── *.md                      # Architecture, API, database, auth, mobile & testing manuals
├── lib/
│   ├── server/                   # SQLite/Supabase adapters, auth, validation, photo-store, domain services
│   ├── settings.ts               # Campus defaults (24h IST) and pass expiry calculations
│   └── validation.ts             # Shared client/server form and schedule validation
├── mobile/
│   ├── src/                      # Expo Router screens, components, and API client with JWT refresh
│   └── android/                  # Prebuilt native Android Gradle project (com.dsvv.campussecurity)
├── backend/                      # Companion NestJS backend configuration and setup
├── supabase/migrations/          # Ordered PostgreSQL schema & RLS migrations
├── tests/                        # Unit, persistence, workflow, RBAC, and OTP security test suites
├── middleware.ts                 # Edge route and role cookie gatekeeper
└── package.json                  # Scripts and dependency manifest
```

---

## Testing and Validation

Verified automated checks run cleanly from the project root:

| Check / Test Suite | Command | Verified Result |
| :--- | :--- | :--- |
| **Web TypeScript Check** | `npm run typecheck` | `0` errors |
| **Mobile TypeScript Check** | `cd mobile && npx tsc --noEmit` | `0` errors |
| **ESLint Check** | `npm run lint` | `0` errors (`152` pre-existing warnings) |
| **Core Unit & IST Schedule Suite** | `node tests/unit.mjs` | `53 / 53` passed |
| **Offline Persistence & Outbox Suite** | `node tests/offline-persistence.mjs` | `40 / 40` passed |
| **Gate In/Out & QR Workflow Suite** | `node tests/gate-in-out-workflow.mjs` | `6 / 6` passed |
| **Guard Auth & Approval Suite** | `node tests/guard-authentication-and-approval.mjs` | `11 / 11` passed |
| **OTP & Email Workflow Suite** | `node tests/emailjs-otp-workflow.mjs` | `25 / 25` passed |
| **Deployment, Migration & Email Checks** | `npm test` | Passed (HTTP integration checks require local server on `:3000`) |

---

## Future Enhancements

* **Automated Number Plate Recognition (ANPR):** Gate camera OCR integration to match incoming vehicle plates automatically against approved visitor bookings.
* **Edge Facial Similarity Check:** On-device comparison assisting gate officers when matching live visitors against stored pre-booking photos.
* **Native Push Notifications (FCM):** Real-time mobile push dispatch for emergency SOS broadcasts and newly assigned guard duties.

---

## Developer Information

* **Author:** Nikhil Shukla
* **GitHub:** [Nikhil6306/campus-security-Mng-system](https://github.com/Nikhil6306/campus-security-Mng-system.git)
* **Live Production Portal:** [https://campus-security-management.vercel.app](https://campus-security-management.vercel.app)
* **Additional Technical Manuals:** [Database Schema](docs/DATABASE_SCHEMA.md) · [API Reference](docs/API_DOCUMENTATION.md) · [Authentication & RBAC](docs/AUTHENTICATION.md) · [Mobile App Guide](docs/MOBILE_APP.md) · [System Architecture](docs/SYSTEM_ARCHITECTURE.md)
