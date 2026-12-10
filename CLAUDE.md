# Contributor & Agent Instructions (`CLAUDE.md`)

Read `AGENTS.md` and `PROJECT_AUDIT_GUIDE.md` before modifying code.

- **Universal Polish Law**: Zero user-specific, NIP-specific, or vendor-hardcoded workarounds.
- **Secret Safety**: Never read, echo, or commit `.env`, `system_secrets.json`, `users.json`, or per-user `backend/*_*.json` / `invoices/` files.
- **Verification**: Run `npm --prefix frontend run lint && npm --prefix backend run lint && npm --prefix backend test && npm --prefix frontend test` before finishing changes.
- **UI Consistency**: Follow `UI_GUIDELINES.md` for every UI change (reuse existing components, theme tokens, check 375/768/1440px).
