# Project Architecture & External Audit Guide (`v1.0.4-beta`)

> **Starter Prompt (Copy & Paste into External Auditing LLM):**
> *"Read `AGENTS.md` and `PROJECT_AUDIT_GUIDE.md` first. Perform a deep, strictly read-only security, concurrency, bug, and Polish 2026 tax/ZUS/KSeF compliance audit across `backend/`, `frontend/src/`, and `deploy/`. Do NOT modify existing source files and do NOT flag items listed under Section 4 ('Intentional Design Decisions'). Verify every finding against the actual source lines, eliminate false positives, and write a prioritized, actionable report to `AUDIT_REPORT.md` using the exact schema in Section 7."*

---

## 1. Mission & Non-Negotiable Principles

1. **Read-Only Audit**: Inspect code, trace data flows, and write findings only to `AUDIT_REPORT.md`. Do not modify application files.
2. **100% Universal Multi-Tenant Polish Law Compliance**:
   - **Zero** user-specific, NIP-specific, or vendor-specific hardcoding is permitted anywhere in the codebase.
   - Every tax formula, ZUS tier calculation, deadline shift, KSeF XML rule, and invoice settlement behavior must work accurately for **any** Polish sole proprietor (*Jednoosobowa Działalność Gospodarcza — JDG*) regardless of opening date, tax form (*Skala*, *Podatek liniowy*, *Ryczałt*), VAT status (*Czynny* vs *Zwolniony podmiotowo/przedmiotowo*), or accounting period.
3. **High-Signal Findings Only**: Every reported issue must cite exact file paths, line numbers, concrete reproduction scenarios, and the exact Polish statutory rule or technical invariant violated.

---

## 2. System Topology & Runtime Model

- **Production Deployment**: Single-host Linux deployment behind Nginx (`deploy/nginx.conf`) reverse-proxying `/api/*` to Node.js Express (`127.0.0.1:3001`) and serving static Vite build assets from `frontend/dist/`.
- **Persistence Layer**: Per-user encrypted-at-rest JSON files in `backend/` (`ENC:v1:` AES-256-GCM envelope via `backend/utils/cryptoVault.js`), keyed by sanitized lowercase `username`:
  - `users.json` — User accounts, password hashes (`scrypt`), TOTP secrets, WebAuthn passkeys, `createdAt` / `consentedAt` timestamps.
  - `settings_<username>.json` — Tax profile, NIP, REGON, CEIDG metadata, `openingDate`, `openingDateSource`, encrypted KSeF credentials, `prepaidSellers`, bank accounts, ZUS preferences, `wakacjeSkladkoweMonth`.
  - `parsed_data_<username>.json` — Synced KSeF & uploaded sales/purchase invoices (`documents`).
  - `created_invoices_<username>.json` — Locally drafted/issued sales invoices.
  - `payment_status_<username>.json` — Per-invoice & per-tax-obligation settlement map (`paid`, `paidDate`, `autoSettledReason`, `unmarkedAt`).
  - `custom_partners_<username>.json` — Saved B2B/B2C contractors.
  - `ksef_sync_<username>.json` — Last KSeF sync watermarks and history.
  - `system_secrets.json` — Encrypted system-level vault (`getSystemSecret` fallback for server-wide API keys).
  - `feedback_reports.json` — Sanitized beta bug reports & pixel-reencoded PNG screenshots.

---

## 3. Complete Codebase Map

### Backend (`backend/`)
| File | Responsibility |
| :--- | :--- |
| `server.js` | Express API server: session auth, Passkeys (`@simplewebauthn/server`), TOTP 2FA, CSRF/CORS/rate-limit wiring, `/api/lookup-nip` (CEIDG v3 + Biała Lista + GUS BIR 1.1 SOAP 1.2), `/api/ksef/*` XAdES challenge & sync routes, `/api/documents` CRUD, `/api/payment-status`, `/api/settings`, `/api/parse-invoice` (Gemini multimodal OCR), `/api/feedback`. |
| `ksef.js` | Live Ministry of Finance KSeF 2.0 (`https://api.ksef.mf.gov.pl/v2`) client: `/v2/auth/challenge`, `/v2/auth/xades-signature`, RSA-OAEP token encryption, `accessToken`/`refreshToken` rotation, `/v2/invoices/query/metadata`, `FA(2)`/`FA(3)` XML parser, neutral `<Platnosc>` payment state extraction, deterministic vendor regex + cached Gemini `2.5-flash` expense categorization. |
| `pkdHelper.js` | Official Ministry CEIDG Hurtownia Danych API v3 (`/api/ceidg/v3/firmy?nip=`, `/api/ceidg/v3/firma/{uuid}`) + parallel public `aplikacja.ceidg.gov.pl/ceidg/ceidg.public.ui/SearchDetails.aspx?Id={uuid}` HTML parser for *pełnomocnik* (authorized representative), PKD 2025 descriptions, commencement date, citizenship, and e-Doręczenia. |
| `taxScheduler.js` | Background cron/interval scheduler checking upcoming & overdue ZUS (`20th`), PIT (`20th`), and VAT/JPK_V7M (`25th`) obligations per user, respecting holiday/weekend shifts and `taxBaseline.js` pre-signup cutoffs before sending `nodemailer` alerts. |
| `aiClient.js` | Google Gemini REST wrapper (`gemini-2.5-flash`) with timeout, JSON extraction, and structured fallback handling. |
| `totp.js` | RFC 6238 TOTP generation, QR provisioning URI, and window-tolerant verification. |
| `middleware/security.js` | Security headers, origin/CSRF validation, auth/API rate limiters, filename/username path-traversal sanitizers. |
| `utils/cryptoVault.js` | AES-256-GCM encryption/decryption (`ENC:v1:<iv>:<tag>:<ciphertext>`) for JSON files and sensitive fields (`ksefToken`, `ksefRefreshToken`, `totpSecret`), plus `getSystemSecret`. |
| `utils/taxBaseline.js` | Registration-date-aware (`accountCreatedAt` in `Europe/Warsaw`) historical obligation cutoff engine (`20th` ZUS/PIT, `25th` VAT/JPK shifted for Polish holidays/weekends) + manual verification window (`nowM` and `nowM - 1`). |
| `utils/polishBanks.js` | Polish 26-digit NRB / `PL` IBAN formatter, mod-97 check, and NBP 4-digit bank sort-code directory (bank name + BIC/SWIFT). |
| `utils/prepaidSellers.js` | Per-user opt-in `prepaidSellers` matcher (normalized 10-digit NIP or normalized seller name) for recurring auto-charged cost vendors. |
| `utils/eurekaClient.js` | Ministry of Finance Eureka KIS individual tax interpretation search client. |
| `utils/userStore.js` | Encrypted `users.json` reader/writer helper. |
| `tests/*.test.js` | Node `node:test` suites (`security.test.js`, `onboardingBaseline.test.js` — 19 tests). |

### Frontend (`frontend/src/`)
| File | Responsibility |
| :--- | :--- |
| `App.jsx` | Root state orchestrator: auth/Passkey/TOTP login & registration flows, session polling, document/settings/paymentStatus state sync, tab routing, global search, modals. |
| `components/Dashboard.jsx` | Executive KPI cards, net cashflow, tax & ZUS deadline tracker, *Wakacje składkowe* badge, historical vs open obligation status toggles, AI/financial health widgets. |
| `components/TaxFilingsTab.jsx` | Monthly/annual PIT (`PIT-5`/`PIT-36`/`PIT-36L`/`PIT-28`), VAT (`VAT-7` / `JPK_V7M(3)`), ZUS (`ZUS DRA` breakdown across *Ulga na start*, *Preferencyjny*, *Mały ZUS Plus*, *Duży ZUS*), KPiR & *Ewidencja Przychodów* ledgers, XML/CSV/ZIP accountant export, QR transfer slips. |
| `components/InvoiceCreator.jsx` | Sales invoice & correction invoice (`KOR`) builder: live NIP lookup, multi-currency NBP `T-1` FX auto-fetch, VAT exemptions (`zw` legal basis required under `Art. 106e ust. 1 pkt 19`), Split Payment (`MPP` >= 15,000 PLN gross), PDF preview, KSeF `FA(3)` XML export/submission. |
| `components/InvoiceList.jsx` | Issued sales invoices registry, payment status confirmation, PDF/XML download, KSeF status badges. |
| `components/ExpenseTracker.jsx` | Purchase/cost invoices (`KSeF` + manual OCR upload), category/KUP/VAT deductibility editor (100% / 75% / 50% vehicle rules), Confirm Payment modal with per-user **Prepaid / Auto-Charged Seller** opt-in checkbox & retroactive seller settlement. |
| `components/Settings.jsx` | Company profile, CEIDG registry sync & read-only `openingDate` lock, bank accounts, tax form & ZUS tier timeline, *Wakacje składkowe* multi-year picker, KSeF connection status, Passkeys/2FA, data export. |
| `components/KsefConnectModal.jsx` | 3-step live **Profil Zaufany (`podpis.gov.pl`)** XAdES challenge signing wizard (`prod` only). |
| `components/OnboardingModal.jsx` | Guided post-registration wizard: NIP lookup -> CEIDG/Biała Lista auto-fill -> tax scheme & ZUS confirmation -> optional KSeF connect. |
| `components/PartnersTab.jsx` | Contractor CRM with live NIP/VAT White List verification and invoice history per partner. |
| `components/NotificationBell.jsx` & `NotificationsPage.jsx` | Statutory deadline & unpaid invoice alert center synced with `taxBaseline.js`. |
| `components/MonthlyClosingChecklist.jsx` | Interactive month-end closing workflow before accountant handoff or JPK generation. |
| `components/DataSafetyModal.jsx` | Bilingual (`EN/PL`) legal compliance center: Beta Terms (`UŚUDE Art. 8`), RODO & Cookie Policy (`Art. 13 RODO` / `PKE`), Contractor DPA (`Art. 28 RODO`). |
| `components/BetaFeedbackModal.jsx` | Bug reporter with client-side `<canvas>` pixel-reencoded PNG screenshot sanitizer + admin inbox. |
| `utils/taxCalculator.js` | Core Polish 2026 statutory calculation engine: PIT (*Skala* 12%/32% + 30k tax-free, *Liniowy* 19% + health deduction cap, *Ryczałt* rates), NFZ Health Insurance (*składka zdrowotna*), ZUS social bases, vehicle 50% VAT / 75% KUP adjustments. |
| `utils/jpkGenerator.js` & `utils/ksefXml.js` | Ministry of Finance `JPK_V7M(3)` and KSeF `FA(3)` XML builders. |
| `utils/accountantExport.js` & `utils/pdfGenerator.js` | Accountant handoff ZIP/CSV/KPiR package generator & bilingual Polish-diacritic-safe PDF invoice renderer. |
| `utils/polishHolidays.js` | Fixed & Computus movable Polish statutory holidays (*Wielkanoc*, *Boże Ciało*) + `shiftToBusinessDay` (`Art. 12 § 5 Ordynacja podatkowa`). |
| `utils/taxBaseline.js`, `polishBanks.js`, `prepaidSellers.js` | Frontend mirrors of backend shared domain utilities (must stay behaviorally identical). |
| `tests/*.test.js` | Frontend `node:test` suites (`govtCompliance2026.test.js`, `handoffPreflight.test.js`, `polishHolidaysAndBank.test.js`, `validationAndTax.test.js` — 17 tests). |

### Legacy / Standalone Utility Scripts (Low Priority)
- `backend/parse_pdfs.py`, `backend/local_sync.js`, `run.command`, `clean_data.command` — Early local-only helper scripts from pre-KSeF prototyping; **not** invoked by the live Express server (`server.js`). Flag only if they pose an accidental execution hazard.

---

## 4. Intentional Design Decisions (DO NOT Flag as Bugs)

To keep your audit high-signal, note that the following behaviors were **deliberately engineered** to satisfy product and Polish legal requirements:

1. **KSeF Locked Strictly to Production (`api.ksef.mf.gov.pl/v2`) & Profil Zaufany Only**:
   - Manual static KSeF token pasting and Test/Demo sandbox selectors were intentionally removed from `Settings.jsx` and `KsefConnectModal.jsx`. Users authenticate strictly via XAdES-signed challenge XML (`podpis.gov.pl`), after which the backend mints and encrypts a KSeF token + refresh token.
   - `_nip_vault` in `server.js` intentionally shares verified `prod` KSeF credentials across accounts that prove ownership of the same NIP via cryptographic MF XAdES verification (requiring embedded `<ContextIdentifier><Nip>`). **Do** audit `_nip_vault` for any authorization bypass!
2. **Server-Wide `CEIDG_API_TOKEN` & Optional `GUS_API_KEY` in `.env`**:
   - Per-user GUS BIR key inputs were intentionally removed from the UI. Registry lookups use server-level `.env` credentials shared across all tenants.
3. **Immutable CEIDG Opening Date (`openingDateSource === 'ceidg'`)**:
   - Once CEIDG v3 returns `dataRozpoczecia`, `openingDate` is locked read-only in `Settings.jsx` and enforced server-side in `server.js` so users cannot accidentally corrupt their statutory ZUS relief timeline.
4. **Registration-Date-Aware Historical Baseline (`taxBaseline.js`)**:
   - Anchored on `accountCreatedAt` (`Europe/Warsaw` calendar date):
     - Tax periods `< M - 1` (older than the month preceding signup month `M`) auto-resolve as closed/historical (`isAssumedHistorical: true`, `canManualToggle: false`).
     - Period `M - 1` checks whether the user registered **after** that obligation's holiday-shifted deadline in month `M` (`20th` for ZUS/PIT, `25th` for VAT/JPK_V7M): auto-settled if registered after deadline, open if registered on/before deadline.
     - Manual "Mark Paid / Unmark" verification is intentionally restricted to current month (`nowM`) and previous month (`nowM - 1`).
5. **Zero Global Vendor Auto-Paid Guessing (`prepaidSellers.js`)**:
   - Purchase invoices from cloud/SaaS vendors without `<Zaplacono>` in KSeF XML remain **Unpaid** by default until the user either marks them paid or opts that seller into **their own** `settings.prepaidSellers`.
6. **ZUS Contribution Holiday (*Wakacje Składkowe* — `Art. 17a ustawy o sus`)**:
   - Stored as comma-separated `YYYY-MM` values (`wakacjeSkladkoweMonth`, max 1 month per calendar year). Zeroes **Social ZUS** (`0.00 PLN`) for that contribution month (payable by the 20th of `M + 1`) while keeping **NFZ Health Insurance (*składka zdrowotna*)** 100% payable.

---

## 5. High-Priority Audit Checklist (What to Scrutinize Deeply)

### A. Polish 2026 Tax, ZUS, VAT & Accounting Law Compliance
1. **ZUS Relief Timeline Boundaries (`Art. 18 ust. 1 Prawo przedsiębiorców` & `Art. 18a ustawy o sus`)**:
   - If `openingDate` is **1st of the month** (e.g., `2025-12-01`), *Ulga na start* runs for 6 full months starting that month (`Dec 2025 – May 2026`). If `openingDate` is **mid-month** (e.g., `2025-12-16`), the partial opening month does **not** count toward the 6 full calendar months (`Jan 2026 – Jun 2026`, with `Dec 2025` also exempt from social ZUS), followed by 24 full calendar months of *ZUS Preferencyjny*. Check whether `taxCalculator.js`, `Settings.jsx`, `Dashboard.jsx`, `TaxFilingsTab.jsx`, and `taxScheduler.js` all calculate exact month boundaries identically!
2. **2026 Statutory Constants & Rates**:
   - Verify 2026 minimum wage (`4,806 PLN`? Check exact 2026 statutory figures in `taxCalculator.js` & `govtCompliance2026.test.js`), *ZUS Preferencyjny* base (`30%` of min wage), *Duży ZUS* base (`60%` forecasted avg wage), *Skala* health (`9%`), *Liniowy* health (`4.9%`, minimum health contribution floor = `9%` of `75%` or `100%` of min wage in 2026 — verify exact 2026 statutory rule after elimination/expiry of the 75% reduction!), *Liniowy* health deduction cap (`14,100 PLN` vs 2025 `12,900 PLN`), and *Ryczałt* 3-tier health brackets (`60k` / `300k` PLN revenue thresholds + `50%` deduction).
3. **VAT & PIT Timing Differences**:
   - VAT point (`obowiązek podatkowy` — `Art. 19a VAT`: `saleDate` / delivery date vs `issueDate`) vs PIT revenue date (`Art. 14 ust. 1c PIT`: earliest of delivery/service, invoice issue, or payment) vs KUP expense date (`issueDate`). Check if `taxCalculator.js`, `jpkGenerator.js`, `Dashboard.jsx`, and `TaxFilingsTab.jsx` bucket months consistently!
4. **Credit Notes (*Faktury Korygujące* — `KOR`) & Multi-Currency Invoices**:
   - Check how negative/delta `KOR` invoices from KSeF (`RodzajFaktury === 'KOR'`) and locally created corrections affect net/VAT/gross totals, KPiR, and `JPK_V7M(3)`.
   - Check foreign-currency (`EUR`, `USD`, `GBP`) invoices synced from KSeF (`<KodWaluty>`, `<KursWalutyZ>`) vs locally created invoices: are amounts converted to `PLN` before summing PIT/VAT/KPIs everywhere, or could raw `EUR` numbers ever be summed directly into `PLN` totals?
5. **KSeF `FA(3)` & `JPK_V7M(3)` XML Schema Fidelity**:
   - Validate element ordering (`xsd:sequence` in MF XSD schemas is strict!), namespaces, date formats, NIP formatting (stripped of `PL` and hyphens where XSD requires `TNrNIP`), GTU codes (`GTU_01`..`GTU_13`), procedure markers (`B_SPV`, `WSTO_EE`, `TP`, `MPP`), and XML character escaping (`&`, `<`, `>`, `"`, `'`).
6. **Vehicle Expenses, Reverse Charge & Non-VAT-Payer (*Podatnik Zwolniony*) Handling**:
   - Verify 50% nondeductible VAT -> added to net KUP base (before 75% KUP cap for mixed-use passenger cars under `Art. 23 ust. 1 pkt 46a PIT`).
   - Verify `vatPayer === false` (*zwolniony z VAT*): gross purchase price becomes KUP base (`Art. 23 ust. 1 pkt 43 PIT`), and VAT deadlines (`25th` `JPK_V7M`) should not nag VAT-exempt users unless applicable (`VAT-9M` / `VAT-UE`).

### B. Security, Cryptography & Multi-Tenant Isolation
1. **Authentication, Session & `_nip_vault` Security**:
   - Trace session creation, expiration, logout invalidation, Passkey (`WebAuthn`) challenge replay protection, TOTP brute-force rate limiting, and password reset / recovery flows in `server.js`.
   - Scrutinize `_nip_vault` in `server.js`: can User B spoof a `<ContextIdentifier><Nip>` or trigger a race/fallback to read User A's KSeF token without MF `200 OK` XAdES signature verification?
2. **XML / File Upload / Injection Vectors**:
   - Check `fast-xml-parser` configuration on untrusted KSeF XML and uploaded signed XAdES XML (prototype pollution `__proto__`, entity expansion, oversized payloads).
   - Check `multer` upload limits, MIME/path sanitization, and Gemini prompt/JSON handling in `/api/parse-invoice`.
3. **CORS, CSRF & Nginx Hardening**:
   - Inspect `backend/middleware/security.js` and `deploy/nginx.conf` (proxy headers, `X-Forwarded-For` trust boundary for rate limiters, body size limits, TLS/HSTS/CSP headers).

### C. Concurrency, Data Integrity & State Synchronization
1. **JSON File Race Conditions & Atomic Writes**:
   - Express handles async requests concurrently (e.g., `/api/ksef-sync` running while `/api/settings` or `/api/payment-status` saves). Check if writes use atomic temp-file + `fs.rename` and per-user write serialization, or if concurrent writes can truncate/overwrite encrypted JSON files!
2. **Backend <-> Frontend Shared Utility Drift**:
   - Compare `backend/utils/{taxBaseline,polishBanks,prepaidSellers}.js` against `frontend/src/utils/{taxBaseline,polishBanks,prepaidSellers}.js` for any subtle divergence.
3. **React State, Stale Closures & Timezone Bugs**:
   - Check `new Date().toISOString().slice(0, 10)` UTC midnight drift vs `Europe/Warsaw` local date (`00:30 CET` is still the previous day in UTC!).
   - Check `App.jsx` optimistic state updates vs server responses (settings merge, payment status unmark/mark, account switching / logout state cleanup so User A's in-memory React state never flashes after User B logs in on the same browser).

---

## 6. Read-Only Verification Commands

```bash
npm --prefix frontend run lint
npm --prefix backend run lint
npm --prefix backend test
npm --prefix frontend test
npm --prefix frontend run build
```

---

## 7. Required Output Format (`AUDIT_REPORT.md`)

Write all findings to `AUDIT_REPORT.md` in the project root using this exact structure so our engineering team can implement and test fixes rapidly:

```markdown
# Comprehensive Codebase & Polish Tax Compliance Audit Report

- **Audited Version**: `v1.0.4-beta`
- **Audit Date**: YYYY-MM-DD
- **Summary Counts**: P0 Critical: X | P1 High: Y | P2 Medium: Z | P3 Low: W

## Executive Summary
(3–5 bullet overview of system health and highest-risk themes.)

---

## Findings (Ordered Strictly P0 -> P1 -> P2 -> P3)

### [P0-01] <Short Imperative Title>
- **Severity**: P0 Critical | P1 High | P2 Medium | P3 Low
- **Category**: Polish Tax/ZUS Law | KSeF/JPK XML | Security & Auth | Concurrency & Data Integrity | Frontend/State Bug
- **Location**: `path/to/file.js:L123-L145` (list all affected files if shared across backend/frontend)
- **Statutory / Technical Basis**: (e.g., `Art. 18 ust. 1 Prawo przedsiębiorców`, MF `FA(3)` XSD, OWASP, etc.)
- **Root Cause & Reproduction**:
  Clear, step-by-step explanation of what happens today and concrete input values that trigger the bug.
- **Recommended Minimal Fix**:
  Exact, surgical code/logic change required (universal across all users; zero user/vendor hardcoding).
- **Suggested Regression Test**:
  1-2 sentence test case to add to `backend/tests/` or `frontend/tests/`.

---

## Verified Solid Areas
(Brief list of audited subsystems confirmed sound so they are not re-litigated.)
```
