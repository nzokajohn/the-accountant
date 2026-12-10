# The Accountant — darmowy program do księgowości JDG z KSeF 2.0, JPK_V7 i ZUS (open source)

**Polish JDG accounting software · KSeF 2.0 e-invoicing · JPK_V7M/K · ZUS · ryczałt · PIT — open source, self-hosted, in Polish and English.**

![The Accountant](frontend/public/og-image.png)

> 🇵🇱 [Po polsku](#-po-polsku) · 🇬🇧 [In English](#-in-english) · [Licencja / License](#licencja--license)

> **▶ Wypróbuj bez instalacji / Try it online: [theaccountant.nzokajohn.com](https://theaccountant.nzokajohn.com)** — wersja hostowana przez autora projektu, bez konfiguracji serwera / hosted by the project author, no setup needed.

---

## 🇵🇱 Po polsku

**The Accountant** to otwartoźródłowa aplikacja internetowa do prowadzenia księgowości jednoosobowej działalności gospodarczej (JDG) w Polsce. Wystawiasz faktury i wysyłasz je do **Krajowego Systemu e-Faktur (KSeF 2.0)**, pobierasz faktury kosztowe z KSeF, a program sam liczy **VAT, ryczałt / PIT, składki ZUS i zdrowotną**, przygotowuje **JPK_V7M / JPK_V7K** i przypomina o terminach płatności (20. i 25. dzień miesiąca).

Dla kogo:
- **przedsiębiorcy na JDG** — ryczałt od przychodów ewidencjonowanych, skala podatkowa, podatek liniowy;
- **biura rachunkowe i księgowe** — portal księgowej z dostępem do klientów i miesięczną paczką dokumentów;
- **obcokrajowcy prowadzący firmę w Polsce** — pełny interfejs i faktury dwujęzyczne (PL / EN).

### Najważniejsze funkcje
- **Faktury VAT w KSeF 2.0 (schemat FA(3))** — wysyłka do Ministerstwa Finansów, numer KSeF, UPO, kod QR (KOD I) na wydruku PDF.
- **Pobieranie faktur z KSeF** — sprzedaż i koszty, bez duplikatów, z kursem NBP dla walut obcych.
- **JPK_V7M i JPK_V7K** — plik XML zgodny ze schematem, kontrola kompletności miesiąca przed wysłaniem do księgowej.
- **Ryczałt, PIT-36, PIT-36L** — zaliczki miesięczne, limity, składka zdrowotna według progów przychodu.
- **ZUS** — ulga na start, preferencyjny ZUS, Mały ZUS Plus, pełny ZUS, wakacje składkowe; rachunek składkowy generowany z NIP.
- **Mikrorachunek podatkowy** i **przelew QR** dla VAT, PIT i ZUS — skanujesz kod w aplikacji banku.
- **Kursy NBP (tabela A, dzień roboczy poprzedzający)** dla faktur w EUR, USD, GBP.
- **Integracje z rejestrami**: CEIDG, Biała Lista VAT, GUS REGON, VIES.
- **Płatności i windykacja**: wpłaty częściowe, przypomnienia, wezwanie do zapłaty, podziękowanie za wpłatę — z podglądem e-maili.
- **Faktury cykliczne**, skanowanie kosztów (OCR), kontrahenci, eksport ZIP dla księgowej.
- **Bezpieczeństwo**: szyfrowanie danych (AES-256-GCM), logowanie 2FA (TOTP) i klucze dostępu (passkeys).

### Szybki start
```bash
git clone <adres-tego-repozytorium>
cd the-accountant
npm --prefix backend ci && npm --prefix frontend ci
cp backend/.env.example backend/.env   # uzupełnij klucze
npm --prefix backend run dev           # API: http://localhost:3001
npm --prefix frontend run dev          # aplikacja: http://localhost:5173
```
Do testów KSeF używaj **środowiska testowego Ministerstwa Finansów** (`api-test.ksef.mf.gov.pl`) i fikcyjnych danych. Własny, bezpłatny klucz do API CEIDG uzyskasz na [dane.biznes.gov.pl](https://dane.biznes.gov.pl).

> ⚠️ Program nie zastępuje doradcy podatkowego. Sprawdzaj wyliczenia przed złożeniem deklaracji.

---

## 🇬🇧 In English

**The Accountant** is an open-source web app for running a Polish sole proprietorship (*JDG — jednoosobowa działalność gospodarcza*). Issue invoices and send them to the Ministry of Finance **KSeF 2.0** e-invoicing system, pull cost invoices from KSeF, and let the app calculate **VAT, lump-sum tax (ryczałt) / PIT, ZUS social and health contributions**, build the **JPK_V7M / JPK_V7K** VAT file and remind you of every 20th / 25th deadline.

Built for Polish sole traders, accounting offices and foreigners running a business in Poland — the whole UI and every invoice are bilingual (Polish / English).

### Features
- KSeF 2.0 FA(3) invoice sending, KSeF number, UPO receipt, QR code (KOD I) on the PDF
- KSeF invoice sync (sales + costs) with NBP exchange rates for foreign currencies
- JPK_V7M / JPK_V7K XML, month completeness check before handing off to an accountant
- Ryczałt, scale PIT and flat PIT advances; health contribution tiers
- All ZUS schemes (start relief, preferential, Mały ZUS Plus, full) incl. contribution holidays
- Tax micro-account and bank-transfer QR codes for VAT / PIT / ZUS
- CEIDG, VAT White List, GUS REGON and VIES lookups
- Partial payments, reminders, payment demands, thank-you emails with previews
- Recurring invoices, expense OCR, partners, accountant portal and ZIP export
- Encrypted at rest (AES-256-GCM), 2FA (TOTP) and passkeys

### Tech stack
React 19 + Vite (frontend), Node.js + Express (backend), per-user encrypted JSON storage. Government APIs: MF KSeF 2.0, CEIDG v3, MF White List, GUS BIR 1.1, NBP, VIES.

### Development
```bash
npm --prefix frontend run lint && npm --prefix backend run lint
npm --prefix backend test && npm --prefix frontend test
npm --prefix frontend run build
```
Architecture: [`PROJECT_AUDIT_GUIDE.md`](./PROJECT_AUDIT_GUIDE.md) · UI rules: [`UI_GUIDELINES.md`](./UI_GUIDELINES.md) · Contributor rules: [`AGENTS.md`](./AGENTS.md) · [`CONTRIBUTING.md`](./CONTRIBUTING.md)

> ⚠️ Not tax advice. Always verify figures before filing.

---

## Licencja / License

- **Open source:** [GNU AGPL-3.0](./LICENSE). Free to use, study, modify and share. If you run a modified version for other people (e.g. as a hosted service), you must publish your changes under the same license.
- **Commercial license:** companies and accounting offices that want to use or resell it **without** AGPL obligations (own branding, private changes) can buy a commercial license — see [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md).

Licencja otwarta: AGPL-3.0. Firmy i biura rachunkowe, które chcą korzystać z programu bez obowiązków AGPL (własna marka, zamknięte zmiany, odsprzedaż), mogą kupić licencję komercyjną — szczegóły w [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md).

**Słowa kluczowe / keywords:** program do faktur KSeF, darmowy program do fakturowania, księgowość JDG, ryczałt, JPK_V7M, JPK_V7K, ZUS, składka zdrowotna, mikrorachunek podatkowy, faktura VAT, e-faktura, KSeF 2.0 FA(3), biuro rachunkowe, open source accounting Poland, Polish invoicing software, self-hosted.
