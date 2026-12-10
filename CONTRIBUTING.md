# Contributing / Jak pomóc

Bug reports, Polish tax-law corrections and pull requests are welcome. Zgłoszenia błędów, poprawki zgodności z przepisami i pull requesty są mile widziane.

1. Every rule must work for **any** Polish JDG — no user-, NIP- or vendor-specific code. Reuse existing components and theme tokens, and check layouts at 375, 768 and 1440 px.
2. Never commit real data: no real NIPs, bank accounts, names, `.env`, or files from `backend/*_*.json` / `invoices/`. Use fictional data and the MF KSeF **test** environment.
3. Before opening a PR run:
   ```bash
   npm --prefix frontend run lint && npm --prefix backend run lint
   npm --prefix backend test && npm --prefix frontend test
   ```
4. For tax changes, cite the legal basis (e.g. art. 19a ustawy o VAT) in the PR description.

## Contributor license

By submitting a contribution you confirm you have the right to do so and agree that it is licensed under AGPL-3.0 **and** may also be distributed by the maintainer under the commercial license described in [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md).
