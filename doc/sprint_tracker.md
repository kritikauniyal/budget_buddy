# FinMate — Master Requirement & Sprint Tracker

> **Reference Source**: `D:\budget_buddy\refranse` (`finmate-ui/`, `finmate-spec.md`, `finmate-switch-over-plan.md`, `Student Shared Expense App - Master Project Summary.docx`, `finmate-preview.html`, sample PDF/HTML reports)  
> **Target Codebase**: `d:\budget_buddy\frontend` (React + Vite + Tailwind CSS 4 + TypeScript) & `d:\budget_buddy\backend` (FastAPI + SQLAlchemy + TiDB/MySQL)  
> **Companion Docs**: [master_planning_conclusion.md](./master_planning_conclusion.md) | [IMPLEMENTATION_AND_VERIFICATION_REPORT.md](./IMPLEMENTATION_AND_VERIFICATION_REPORT.md)  
> **Status**: **All Sprints (1–6) Completed & Verified** (`tsc`, `oxlint`, `vitest` 111/111, `@axe-core/playwright`, Phase 3 + Phase 4 + Sprint 4–6 E2E, `vite build` & `static/dist` synced)

---

## 1. Visual & Structural Audit Summary (`finmate-ui` vs Live Codebase)

| Layer / Area | Reference (`refranse/finmate-ui`) | Final Implemented State (`frontend/src`) | Status |
| :--- | :--- | :--- | :--- |
| **Tokens, Styles, UI Primitives (`styles/*`, `ui/*`)** | `tokens.json` -> `styles/tokens.css`, `styles/index.css`, `ui/*` primitives (`Button`, `Charts`, `Choice`, `Field`, `Select`, `Sheet`, `Surface`, `Toast`) | Aligned cleanly with `tokens.css` & `index.css`; unused root `App.css` and `index.css` removed; `modals.css` kept minimal for Alert/Skeleton fallbacks | `Verified` |
| **App Entry & Routing (`App.jsx` + `#/design`)** | Hash routing + `#/design` `Gallery` screen, no `OnboardingModal` blocker | `Gallery.tsx` added on `#/design`; `OnboardingModal.jsx` retired; `syncFromHash()` runs on initial mount and hash change; `/invite/:token` preserved | `Verified` |
| **Shell & Home (`Shell.tsx`, `Home.tsx`)** | 5-tab rail (`Home`, `Money`, `Reports`, `Groups`, `Plan`), greeting header + Moon + Bell + Avatar, `#172554` hero | Aligned on Home & Shell with subtle Welfare Reserve note, Day 0–7 onboarding checklist on empty accounts, and Offline/Sync bar | `Verified` |
| **Auth Screen (`Auth.tsx`)** | Single-column centered (`max-w-md`), `Logo size={56}`, 8-char password rule, Google button, Guest invite-code screen | Matches `finmate-ui/src/screens/Auth.tsx`, `>= 8` char rule on signup/reset (legacy login preserved), UTM/referral capture, Google OAuth & guest restore | `Verified` |
| **Money & Reports (`Money.tsx`, `Reports.tsx`, `DownloadSheet.tsx`, `pdf/ReportPdf.tsx`)** | `PageHeader` `"Money"`, `"Everything"` scope, client `@react-pdf/renderer` `ReportPdf.tsx` + HTML + Excel + CSV + Web Share | `ReportPdf.tsx` bundled with fonts, `DownloadSheet.tsx` supports PDF/HTML/CSV/Excel/Print/Share, `ReceiptPreviewModal.jsx` rebuilt with `Sheet` & `Button` | `Verified` |
| **Groups & Settlements (`Groups.tsx`, `GroupSheets.tsx`, `SettleSheet.tsx`, `InvitePreviewSheet.jsx`)** | `Bills / Who owes / People`, `Pay back` / `Got paid` / `Mark paid`, token-native sheets | `InvitePreviewSheet.jsx` rebuilt with FinMate `Sheet`/`Button`; Peer Validation & Shared Rent Pool integrated cleanly | `Verified` |
| **Plan & Account (`Plan.tsx`, `PlanSheets.tsx`, `Account.tsx`)** | `Budget / Goals / Bills`, clean rows, 3 Alert switches, clean Help/Security | `"Bills"` tab restored, Essentials & grocery reserve in Plan, 3 grouped Alert switches + `<MoreDetails>` individual alerts, 5-hub Help + DPDP/GDPR panel | `Verified` |
| **Tests (`tests/logic.test.ts`, `report.test.ts`, `legacy.test.ts`)** | Vitest unit/contrast/report suites + `@axe-core/playwright` audit across Light/Dark and mobile/desktop widths | `111/111` Vitest tests + Playwright & `@axe-core/playwright` audit passing with `0` critical/serious violations and `0` horizontal overflows | `Verified` |
| **Net-New Product Modules (`Master Project Summary.docx`)** | M1 Peer Validation, M2 Rent Pool, M3 Welfare Guardrail, M4 UTM/Activation, M5 Contextual Support & DPDP, M6 Offline Cache/Outbox | Backend models/endpoints (`pillars.py`) + UI integrated and verified end-to-end against live FastAPI + TiDB | `Verified` |

---

## 2. Requirements Traceability Matrix

| Req ID | Source | Requirement Summary | Target Scope | Status |
| :--- | :--- | :--- | :--- | :--- |
| **REQ-UI-01** | `SPEC.md §1–3` | Exact color tokens (`tokens.json`), Plus Jakarta Sans typography, spacing (`18/20/32px`), radii, motion, Light/Dark (`data-theme="dark"`) | `frontend/src/styles/`, `tokens/` | `Done (Verified)` |
| **REQ-UI-02** | `SPEC.md §4–6`, `App.tsx` | Clean 5-tab navigation (`Home`, `Money`, `Reports`, `Groups`, `Plan`), `Gallery` (`#/design`), retire `OnboardingModal` blocker, initial hash sync | `Shell.tsx`, `Home.tsx`, `App.jsx`, `Gallery.tsx` | `Done (Verified Sprint 1 & 6)` |
| **REQ-UI-03** | `SPEC.md §7–8`, `Auth.tsx` | Pixel-perfect `Auth.tsx` (single-column, 8-char password rule on new/reset with legacy <8 login preserved, Google & guest restore) | `Auth.tsx`, `backend/app/routers/auth.py` | `Done (Verified Sprint 1)` |
| **REQ-UI-04** | `SPEC.md §6–8`, `AddSheet.tsx`, `Money.tsx` | Minimal `AddSheet` (`Personal`/`Group`), `Later` amount toggle, receipt upload & `Sheet`-based preview (`ReceiptPreviewModal` rebuilt with `Sheet`/`Button`), duplicate check inside FinMate UI | `AddSheet.tsx`, `Money.tsx`, `ReceiptPreviewModal.jsx` | `Done (Verified Sprint 2)` |
| **REQ-UI-05** | `SPEC.md §6, §9.7`, `DownloadSheet.tsx`, `ReportPdf.tsx` | Reports/Calendar `"Money"` headers, `"Everything"` scope, client-side `@react-pdf/renderer` A4 PDF + standalone HTML + CSV + server Excel + native Web Share | `Reports.tsx`, `DownloadSheet.tsx`, `pdf/ReportPdf.tsx` | `Done (Verified Sprint 2)` |
| **REQ-UI-06** | `SPEC.md §7–8`, `MIGRATION.md`, `Groups.tsx` | Pixel-perfect `Groups`, `GroupScreen` (`Bills / Who owes / People`), `Pay back` / `Got paid` / `Mark paid`, `InvitePreviewSheet` rebuilt with `Sheet` + `Button` tokens | `Groups.tsx`, `GroupSheets.tsx`, `SettleSheet.tsx`, `InvitePreviewSheet.jsx` | `Done (Verified Sprint 3)` |
| **REQ-UI-07** | `SPEC.md §7–9`, `Plan.tsx`, `Account.tsx` | Pixel-perfect `Plan` (`Budget`, `Goals`, `Bills`) and `Account` (`Your details`, `Alerts`, `Alert settings` 3->7 switch mapping, `Categories`, `Password and devices`, `Help`) | `Plan.tsx`, `PlanSheets.tsx`, `Account.tsx`, `fastapi.ts` | `Done (Verified Sprint 3)` |
| **REQ-MOD-01** | `DOCX §1–2, §8.1` | **Peer Validation & Reactions**: One-tap roommate validate/thumbs-up/flag + emoji reactions on shared bills | Backend (`group_expense_validations`), `Groups.tsx` | `Done (Verified Sprint 6)` |
| **REQ-MOD-02** | `DOCX §1–2, §7–8.1` | **Shared Rent Pool & Countdown**: Group monthly rent pool target, per-member contribution progress, rent-day countdown card | Backend (`group_rent_pools`, `group_rent_contributions`), `Groups.tsx` | `Done (Verified Sprint 6)` |
| **REQ-MOD-03** | `DOCX §1–2, §8.1` | **Financial Welfare Guardrails**: Protected emergency/grocery essential buffer subtracted gently from safe daily spend + calm nudge | Backend (`users.welfare_reserve_*`), `Plan.tsx`, `Home.tsx` | `Done (Verified Sprint 6)` |
| **REQ-MOD-04** | `DOCX §5–6, §8.1` | **Growth Onboarding, UTM & Referral Attribution**: Capture `utm_*` / referral code on signup, track Day 0–7 milestones & subtle activation checklist | Backend (`users.utm_*`, `pillars/activation`), `Auth.tsx`, `Home.tsx` | `Done (Verified Sprint 6)` |
| **REQ-MOD-05** | `DOCX §9 Help & Compliance` | **Contextual Support & DPDP/GDPR Compliance**: "Report issue on entry" deep-link, 5-hub Help Center, Grievance/DPDP panel, support tickets list | Backend (`support_tickets`), `Account.tsx`, `Money.tsx`, `Groups.tsx`, `SupportSheet.tsx` | `Done (Verified Sprint 6)` |
| **REQ-MOD-06** | `DOCX §9.2–9.3` | **Offline Cache & Mutation Outbox**: Local snapshot caching + queued offline expense drafts with Pending-Sync indicator & Idempotency-Key | `lib/offline.ts`, `store.tsx`, `AuthContext.jsx`, `api.js`, `Home.tsx` | `Done (Verified Sprint 6)` |
| **REQ-QA-01** | `finmate-ui/tests/*` | Unit tests (`logic.test.ts`, `report.test.ts`, `legacy.test.ts`), WCAG 2.1 AA contrast suite, `@axe-core` multi-route responsive audit (`320/390/820/1440` Light & Dark) | `frontend/tests/*`, Playwright + Edge CDP | `Done (Verified Sprint 6)` |

---

## 3. Sprint Roadmap & Progress Tracker

| Sprint | Focus & Deliverables | Key Dependencies | Verification Gate | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Sprint 0** | Deep audit of `D:\budget_buddy\refranse`, requirements extraction, Sprint Tracker & Master Conclusion Planning doc | Approval from user on open decisions | Both planning artifacts delivered & approved | `VERIFIED (User Approved)` |
| **Sprint 1** | **Design Foundation, Gallery, & Pixel-Perfect Auth**: Added `#/design` `Gallery.tsx`, installed `@react-pdf/renderer`, `@expo-google-fonts/*`, `vitest`, `@axe-core/playwright`; aligned `Auth.tsx` (`max-w-md`, 8-char password for new/reset); removed `OnboardingModal` popup blocker | Sprint 0 sign-off | `tsc`, `oxlint`, `vitest` contrast & unit checks, Light/Dark `Auth` + `Gallery` visual match | `VERIFIED (111/111 Vitest, 0 TS/Lint errors)` |
| **Sprint 2** | **Money, Calendar, Reports, Client Vector PDF & AddSheet**: Aligned `Reports.tsx` headers/scope wording (`Money` / `Everything`), added `ReportPdf.tsx`, updated `DownloadSheet.tsx` (+ HTML & Web Share), rebuilt `ReceiptPreviewModal.jsx` with FinMate `Sheet` | Sprint 1 complete | Client PDF, CSV/HTML/Excel downloads, Phase 3 regression suite green | `VERIFIED (Phase 3 E2E + Exports)` |
| **Sprint 3** | **Groups, Settlements, Invite Flow, Plan & Account Pixel Parity**: Aligned `Groups.tsx` (`Mark paid`), rebuilt `InvitePreviewSheet` with `Sheet` & `Button` tokens, aligned `Plan.tsx` (`Budget / Goals / Bills`) & `Account.tsx` (3->7 Alert switch mapping, `Password and devices`) | Sprint 2 complete | Full pixel match vs `finmate-preview.html` + Phase 4 guest & settlement regression green | `VERIFIED (Phase 4 Guest + Settlements)` |
| **Sprint 4** | **Net-New Product Pillar Modules (Backend + UI)**: Built Peer Validation & Reactions, Shared Rent Pool & Countdown widget, and Essentials/Grocery Welfare Guardrail in `Plan` & `Home` using `finmate-ui` tokens | Additive TiDB/MySQL tables | Live API + UI E2E tests (validate, pool contribute, welfare reserve), zero impact on `yariyaan` | `VERIFIED (Live TiDB + Edge E2E)` |
| **Sprint 5** | **Growth Attribution, Contextual Help/DPDP & Offline Resilience**: Added UTM/referral signup metadata + Day 0–7 milestones, `SupportSheet`, 5-hub Help + Grievance/DPO Privacy panel, and local cache + offline expense outbox with Idempotency-Key + cached auth persistence | Sprint 4 complete | Offline reload snapshot + draft queued -> synced on reconnect, support ticket creation, UTM attribution verified | `VERIFIED (Live TiDB + Edge E2E)` |
| **Sprint 6** | **Legacy CSS/JSX Retirement, Automated Accessibility & Final Parity Sign-Off**: Removed unused `App.css`, `index.css`, `OnboardingModal.jsx`, fixed `App.jsx` initial hash sync, ran `vitest` (`111/111`) + `@axe-core/playwright` (`Auth` + `12` routes x `2` themes x `4` viewports), `py_compile`, `vite build` & `static/dist` sync, verified baseline DB (`3` users, `1` group) | Sprints 1–5 complete | `0` critical/serious Axe violations, `0` contrast failures, `0` overflows (`320/390/820/1440px`) | `VERIFIED (0 Errors / 0 Axe / 0 Overflows)` |

---

## 4. Tracker Maintenance Protocol
- All future project documentation, architectural notes, sprint updates, and test verification reports must be created and updated inside `d:\budget_buddy\doc\`.
- Production database baseline records (`kittu`, `chhotu`, `S13Guest_26554bd0`, `yariyaan`) remain protected and verified after database migrations or UI test runs.
