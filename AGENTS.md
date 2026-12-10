# Project Engineering & Security Rules (`AGENTS.md`)

Core engineering invariants for **The Accountant** — Polish JDG (*Jednoosobowa Działalność Gospodarcza*) accounting, tax, ZUS, and Ministry of Finance KSeF 2.0 platform.

1. **100% Universal Multi-Tenant Polish Law Compliance**:
   - Every rule, calculation, and default MUST apply universally to **any** Polish JDG taxpayer under Polish statutory law.
   - **NEVER** hardcode logic for a single user, specific NIP, specific tax office code, or specific vendor's payment status.
2. **Secret & PII Protection**:
   - **NEVER** commit, echo, or expose `backend/.env`, `system_secrets.json`, `users.json`, `invoices/`, `backend/data/`, or per-user runtime JSON files (`settings_*.json`, `parsed_data*.json`, `payment_status_*.json`, `custom_partners_*.json`, `created_invoices_*.json`, `ksef_sync_*.json`).
   - Never copy local runtime `.json` user databases to production AWS.
3. **Storage & Security Invariants**:
   - Fail closed (`500`) on decrypt/JSON parse errors in every read-modify-write path (`readEncryptedJsonForUpdate` / `patchEncryptedJsonFile`); never overwrite corrupt files with `{}` or `[]`.
   - Always contain file paths with `path.basename` + `resolveSafePath`.
   - Never fabricate KSeF reference numbers (`NrKSeF`) when live Ministry of Finance transmission fails.
4. **Architecture Reference**:
   - Consult `PROJECT_AUDIT_GUIDE.md` for architecture, intentional design choices, and verification commands.
5. **UI Consistency**:
   - Any frontend/UI change MUST follow `UI_GUIDELINES.md`: reuse the listed components (period pill, ⋮ menu, `DocumentViewer`, badges, tables), theme tokens only, and check layouts at 375px, 768px and 1440px.
