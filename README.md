# The Accountant — darmowy program do księgowości JDG z KSeF 2.0, JPK_V7 i ZUS (open source)

**Polish JDG accounting software · KSeF 2.0 e-invoicing · JPK_V7M/K · ZUS · ryczałt · PIT — open source, self-hosted, in Polish and English.**

![The Accountant](frontend/public/og-image.png)

| | | |
|---|---|---|
| ![Strona główna](docs/screenshots/landing.jpg) | ![Podsumowanie miesiąca](docs/screenshots/month-overview.jpg) | ![Kalkulator B2B netto](docs/screenshots/calculator.jpg) |
| Strona główna / Landing page | Miesiąc JDG: przychody, koszty, ZUS, PIT | Kalkulator B2B netto 2026 |

> 🇵🇱 [Po polsku](#-po-polsku) · 🇬🇧 [In English](#-in-english) · [Licencja / License](#licencja--license)

> **▶ Wypróbuj bez instalacji / Try it online: [theaccountant.nzokajohn.com](https://theaccountant.nzokajohn.com)** — wersja hostowana przez autora projektu, bez konfiguracji serwera; przycisk „Wypróbuj demo” otwiera wersję tylko do odczytu z fikcyjną firmą, bez rejestracji / hosted by the project author, no setup needed; “Try the demo” opens a read-only workspace with a fictional business, no sign-up.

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
- **Faktury cykliczne**, rejestr kosztów (ręcznie lub z KSeF), kontrahenci, eksport ZIP dla księgowej.
- **Bezpieczeństwo**: szyfrowanie danych (AES-256-GCM), logowanie 2FA (TOTP) i klucze dostępu (passkeys).
- **Darmowe kalkulatory i poradniki (statyczne strony SEO)** — składka zdrowotna, ryczałt, ZUS, B2B netto; KSeF, terminy JPK_V7, mikrorachunek. Katalogi `frontend/kalkulatory/` i `frontend/poradniki/`.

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

### Darmowe kalkulatory online
Bez instalacji, liczone tym samym silnikiem co aplikacja:
- [Kalkulator składki zdrowotnej 2026](https://theaccountant.nzokajohn.com/kalkulatory/skladka-zdrowotna-2026/)
- [Kalkulator ryczałtu 2026](https://theaccountant.nzokajohn.com/kalkulatory/ryczalt-2026/)
- [Kalkulator ZUS 2026 dla JDG](https://theaccountant.nzokajohn.com/kalkulatory/zus-2026/)
- [Kalkulator B2B netto 2026 (ile na rękę)](https://theaccountant.nzokajohn.com/kalkulatory/b2b-netto-2026/)
- [Ryczałt według zawodu – stawki i kalkulator (programista, grafik, lekarz…)](https://theaccountant.nzokajohn.com/kalkulatory/ryczalt-programista/)
- [KSeF od 1 stycznia 2027 – lista kontrolna dla małej JDG](https://theaccountant.nzokajohn.com/poradniki/ksef-od-1-stycznia-2027/) · [in English](https://theaccountant.nzokajohn.com/en/guides/ksef-january-2027/)
- [Kalendarz terminów JDG 2027 (.ics)](https://theaccountant.nzokajohn.com/kalendarz-jdg-2027.ics) · [in English](https://theaccountant.nzokajohn.com/jdg-calendar-2027.ics)

### FAQ
**Czy program jest darmowy?** Tak. Kod jest otwarty (AGPL-3.0), możesz go uruchomić na własnym serwerze. Wersja hostowana przez autora jest bezpłatna w fazie beta.

**Czy działa z KSeF 2.0?** Tak. Wysyła faktury FA(3) do produkcyjnego API Ministerstwa Finansów, zapisuje numer KSeF i UPO, pobiera faktury kosztowe i sprzedażowe.

**Czy zastąpi księgową?** Dla prostej JDG (ryczałt, liniowy, skala) liczy zaliczki, ZUS i JPK_V7 co miesiąc. Przy nietypowych sprawach skonsultuj się z doradcą. Biura rachunkowe mogą używać go jako portalu dla klientów.

**Gdzie są przechowywane dane?** Na Twoim serwerze, zaszyfrowane AES-256-GCM.

**Czy obcokrajowiec może z niego korzystać?** Tak. Cały interfejs i faktury są dostępne po angielsku.

**Czy mogę go sprzedawać lub wdrożyć u klientów pod własną marką?** Tak, z [licencją komercyjną](./COMMERCIAL-LICENSE.md). Bez niej obowiązuje AGPL-3.0 (udostępnienie zmian).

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
- Recurring invoices, expense register (manual or from KSeF), partners, accountant portal and ZIP export
- Encrypted at rest (AES-256-GCM), 2FA (TOTP) and passkeys

### Tech stack
React 19 + Vite (frontend), Node.js + Express (backend), per-user encrypted JSON storage. Government APIs: MF KSeF 2.0, CEIDG v3, MF White List, GUS BIR 1.1, NBP, VIES.

### Development
```bash
npm --prefix frontend run lint && npm --prefix backend run lint
npm --prefix backend test && npm --prefix frontend test
npm --prefix frontend run build
```
How to contribute: [`CONTRIBUTING.md`](./CONTRIBUTING.md)

### FAQ
**Is it free?** Yes. Open source (AGPL-3.0), self-host it anywhere. The author's hosted version is free during the beta.

**Does it really talk to KSeF 2.0?** Yes. It sends FA(3) invoices to the Ministry of Finance production API, stores the KSeF number and UPO receipt, and downloads incoming invoices.

**Can a foreigner with a Polish JDG use it?** Yes. The whole UI and all invoices are available in English.

**Can my company resell or white-label it?** Yes, with a [commercial license](./COMMERCIAL-LICENSE.md).

> ⚠️ Not tax advice. Always verify figures before filing.

---

## Licencja / License

- **Open source:** [GNU AGPL-3.0](./LICENSE). Free to use, study, modify and share. If you run a modified version for other people (e.g. as a hosted service), you must publish your changes under the same license.
- **Commercial license:** companies and accounting offices that want to use or resell it **without** AGPL obligations (own branding, private changes) can buy a commercial license — see [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md).

Licencja otwarta: AGPL-3.0. Firmy i biura rachunkowe, które chcą korzystać z programu bez obowiązków AGPL (własna marka, zamknięte zmiany, odsprzedaż), mogą kupić licencję komercyjną — szczegóły w [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md).

**Słowa kluczowe / keywords:** program do faktur KSeF, darmowy program do fakturowania, księgowość JDG, ryczałt, JPK_V7M, JPK_V7K, ZUS, składka zdrowotna, mikrorachunek podatkowy, faktura VAT, e-faktura, KSeF 2.0 FA(3), biuro rachunkowe, open source accounting Poland, Polish invoicing software, self-hosted.
