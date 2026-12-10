import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X, FileText, Download, RotateCcw, ExternalLink, FileDown } from 'lucide-react';
import { toast } from 'sonner';
import { generateBusinessDocumentPdf } from '../utils/pdfGenerator';
import { useEscapeKey } from '../utils/useEscapeKey';
import { getWarsawDateParts } from '../utils/taxBaseline';

const OFFICIAL_FORMS = [
  { code: 'PIT-28 / PIT-36 / PIT-36L', labelPl: 'Zeznania roczne PIT (e-PIT / MF)', labelEn: 'Annual PIT Returns (MF)', url: 'https://www.podatki.gov.pl/pit/twoj-e-pit/' },
  { code: 'JPK_V7M / VAT-R', labelPl: 'Formularze VAT i JPK (podatki.gov.pl)', labelEn: 'VAT & JPK Forms (MF)', url: 'https://www.podatki.gov.pl/vat/' },
  { code: 'KSeF 2.0', labelPl: 'Krajowy System e-Faktur (MF)', labelEn: 'National e-Invoice System (KSeF)', url: 'https://ksef.podatki.gov.pl/' },
  { code: 'ZUS DRA / RWS', labelPl: 'PUE / eZUS — Składki i Wakacje Składkowe', labelEn: 'PUE / eZUS — ZUS DRA & RWS', url: 'https://www.zus.pl/pue' },
  { code: 'CEIDG-1 / NIP-8', labelPl: 'Zmiana wpisu CEIDG / Zgłoszenie NIP', labelEn: 'CEIDG Update / NIP Registration', url: 'https://www.biznes.gov.pl/' },
  { code: 'ORD-IN', labelPl: 'Wniosek o interpretację indywidualną KIS', labelEn: 'Individual Tax Ruling Request (ORD-IN)', url: 'https://www.podatki.gov.pl/interpretacje-podatkowe/' }
];

const buildDefaultTemplates = (settings = {}) => {
  const company = settings?.companyName || '[Nazwa Firmy]';
  const nip = settings?.nip || '[NIP]';
  const addr = [settings?.street, settings?.postalCode, settings?.city].filter(Boolean).join(', ') || '[Adres]';
  const iban = settings?.bankAccount || '[Numer rachunku NRB]';
  const today = getWarsawDateParts(new Date()).ymd;

  return [
    {
      id: 'b2b_service',
      titlePl: 'Umowa B2B o świadczenie usług',
      titleEn: 'B2B Service Agreement',
      body: `UMOWA O ŚWIADCZENIE USŁUG B2B

zawarta w dniu ${today} w ${settings?.city || '[Miejscowość]'} pomiędzy:
1. Wykonawcą: ${company}, NIP: ${nip}, adres: ${addr}, rachunek bankowy: ${iban}
a
2. Zamawiającym: [Nazwa Zamawiającego], NIP: [NIP Zamawiającego], adres: [Adres Zamawiającego].

§ 1. Przedmiot umowy
Wykonawca zobowiązuje się do samodzielnego świadczenia na rzecz Zamawiającego usług w zakresie: [Opisz zakres usług zgodny z PKD], bez pozostawania w stosunku pracy (Art. 22 § 1 KP nie ma zastosowania).

§ 2. Wynagrodzenie i fakturowanie (KSeF)
1. Strony ustalają wynagrodzenie w wysokości [Kwota netto] PLN netto (+ należny podatek VAT, jeśli dotyczy).
2. Płatność nastąpi w terminie 14 dni od wystawienia prawidłowej faktury ustrukturyzowanej (KSeF) przelewem na rachunek Wykonawcy: ${iban}.

§ 3. Prawa autorskie (Art. 41 i 50 PrAut)
Z chwilą zapłaty pełnego wynagrodzenia Wykonawca przenosi na Zamawiającego autorskie prawa majątkowe do utworów powstałych w ramach wykonania niniejszej umowy na polach eksploatacji niezbędnych do prowadzenia działalności Zamawiającego.

§ 4. Poufność i RODO
Strony zobowiązują się do zachowania poufności informacji handlowych i technicznych oraz przetwarzania danych osobowych zgodnie z RODO wyłącznie w celu realizacji umowy.

§ 5. Odpowiedzialność i wypowiedzenie
1. Odpowiedzialność Wykonawcy ograniczona jest do wysokości rzeczywiście otrzymanego wynagrodzenia za ostatnie 3 miesiące (z wyłączeniem szkody umyślnej).
2. Każda ze Stron może wypowiedzieć umowę z zachowaniem [1-miesięcznego] okresu wypowiedzenia ze skutkiem na koniec miesiąca kalendarzowego.

§ 6. Postanowienia końcowe
W sprawach nieuregulowanych stosuje się przepisy Kodeksu cywilnego. Sądem właściwym jest sąd właściwy dla siedziby [Wykonawcy / Zamawiającego].`
    },
    {
      id: 'nda',
      titlePl: 'Umowa o zachowaniu poufności (NDA)',
      titleEn: 'Non-Disclosure Agreement (NDA)',
      body: `UMOWA O ZACHOWANIU POUFNOŚCI (NDA)

zawarta w dniu ${today} pomiędzy:
Stroną Ujawniającą / Stroną 1: ${company}, NIP: ${nip}, ${addr}
a
Stroną Odbierającą / Stroną 2: [Nazwa Kontrahenta], NIP: [NIP Kontrahenta], [Adres Kontrahenta].

§ 1. Informacje Poufne (Art. 11 ust. 2 UZNK)
Za Informacje Poufne uznaje się wszelkie nieujawnione do wiadomości publicznej informacje techniczne, technologiczne, organizacyjne przedsiębiorstwa (tajemnica przedsiębiorstwa w rozumieniu Art. 11 ust. 2 ustawy o zwalczaniu nieuczciwej konkurencji), kod źródłowy, dane klientów, stawki oraz dokumentację finansową przekazane w związku ze współpracą.

§ 2. Wyłączenia ustawowe
Obowiązek poufności nie dotyczy informacji, które:
a) stały się publicznie dostępne bez naruszenia niniejszej Umowy,
b) były znane Stronie Odbierającej przed ich ujawnieniem, co potwierdzają dokumenty,
c) muszą zostać ujawnione na żądanie uprawnionego sądu lub organu państwowego (np. KAS, ZUS) na podstawie przepisów prawa.

§ 3. Czas trwania i zwrot materiałów
Zobowiązanie do zachowania poufności obowiązuje przez okres trwania współpracy oraz przez [3] lata po jej zakończeniu. Po zakończeniu współpracy Strona Odbierająca niezwłocznie zwróci lub trwale usunie wszelkie nośniki z Informacjami Poufnymi.

§ 4. Kara umowna (Art. 483 KC)
Za każde zawinione naruszenie poufności Strona naruszająca zapłaci karę umowną w wysokości [10 000] PLN, z zastrzeżeniem prawa do dochodzenia odszkodowania uzupełniającego przewyższającego wysokość kary.`
    },
    {
      id: 'payment_demand',
      titlePl: 'Wezwanie do zapłaty (B2B + 40/70/100 EUR)',
      titleEn: 'Formal B2B Payment Demand',
      body: `PRZEDSĄDOWE WEZWANIE DO ZAPŁATY

Data: ${today}
Wierzyciel: ${company}, NIP: ${nip}, ${addr}
Dłużnik: [Nazwa Dłużnika], NIP: [NIP Dłużnika], [Adres Dłużnika]

Na podstawie Art. 476 Kodeksu cywilnego oraz ustawy z dnia 8 marca 2013 r. o przeciwdziałaniu nadmiernym opóźnieniom w transakcjach handlowych wzywamy do niezwłocznej zapłaty wymagalnej należności wynikającej z:

1. Faktury VAT / KSeF nr: [NR FAKTURY], data wystawienia: [DATA], termin płatności: [TERMIN].
2. Kwota główna brutto: [KWOTA] PLN.
3. Odsetki ustawowe za opóźnienie w transakcjach handlowych (Art. 7 ust. 1 ustawy): naliczane od dnia następującego po terminie płatności do dnia zapłaty.
4. Zryczałtowana rekompensata za koszty odzyskiwania należności (Art. 10 ust. 1 ustawy):
   - 40 EUR (dla należności <= 5 000 PLN),
   - 70 EUR (dla należności > 5 000 PLN i < 50 000 PLN),
   - 100 EUR (dla należności >= 50 000 PLN)
   (przeliczone wg średniego kursu EUR NBP z ostatniego dnia roboczego miesiąca poprzedzającego miesiąc wymagalności).

Wpłaty prosimy dokonać w terminie 7 dni od otrzymania niniejszego wezwania na rachunek:
${iban}
Tytuł przelewu: Zapłata za fakturę [NR FAKTURY]

Brak wpłaty w wyznaczonym terminie spowoduje skierowanie sprawy na drogę postępowania sądowego (EPU) oraz wpis do rejestru dłużników (BIG / KRD), co narazi Państwa na dodatkowe koszty sądowe i egzekucyjne.`
    },
    {
      id: 'zus_wakacje',
      titlePl: 'Wniosek ZUS Wakacje Składkowe (RWS — Art. 17a)',
      titleEn: 'ZUS Contribution Holiday (RWS) Guide',
      body: `WNIOSEK O ZWOLNIENIE Z OPŁACANIA SKŁADEK (WAKACJE SKŁADKOWE — RWS)
Podstawa prawna: Art. 17a ustawy o systemie ubezpieczeń społecznych

Płatnik: ${company} | NIP: ${nip}
Planowany miesiąc zwolnienia: [YYYY-MM]
Termin złożenia wniosku RWS na PUE/eZUS: WYŁĄCZNIE w miesiącu poprzedzającym miesiąc zwolnienia (np. wniosek w listopadzie = zwolnienie za grudzień).

CHECKLISTA WARUNKÓW USTAWOWYCH (2026):
[ ] Liczba ubezpieczonych: w miesiącu przed złożeniem wniosku zgłoszono <= 10 ubezpieczonych (wliczając przedsiębiorcę, czyli max. 9 pracowników/zleceniobiorców).
[ ] Limit przychodu: roczny przychód w co najmniej jednym z 2 poprzednich lat <= 2 000 000 EUR (wg kursu NBP z ostatniego dnia roboczego roku poprzedniego).
[ ] Brak usług dla byłego pracodawcy: w roku bieżącym i poprzednim nie świadczono tożsamych usług dla byłego pracodawcy z etatu.
[ ] Pomoc de minimis: suma uzyskanej pomocy de minimis w ostatnich 3 latach nie przekracza 300 000 EUR (należy wpisać łączną kwotę w RWS + załączyć zaświadczenia/oświadczenie).

CO PODLEGA ZWOLNIENIU, A CO TRZEBA ZAPŁACIĆ:
+ Zwolnione: własne składki społeczne (emerytalna, rentowa, wypadkowa, dobrowolna chorobowa) oraz FP/FS (finansuje budżet państwa).
! OBOWIĄZKOWE: Składka zdrowotna NIE jest objęta zwolnieniem — należy ją opłacić w pełnej wysokości do 20. dnia następnego miesiąca.`
    },
    {
      id: 'handover_protocol',
      titlePl: 'Protokół zdawczo-odbiorczy',
      titleEn: 'Handover Protocol (Services/Goods)',
      body: `PROTOKÓŁ ZDAWCZO-ODBIORCZY

Data i miejsce: ${today}, ${settings?.city || '[Miejscowość]'}
Wykonawca (Przekazujący): ${company}, NIP: ${nip}, ${addr}
Zamawiający (Odbierający): [Nazwa Zamawiającego], NIP: [NIP Zamawiającego], [Adres Zamawiającego]

Dotyczy umowy / zlecenia z dnia: [DATA UMOWY] / Faktury nr: [NR FAKTURY]

1. Przedmiot przekazania / wykonania:
   - [Opis wykonanych usług, prac programistycznych lub dostarczonego sprzętu]

2. Oświadczenie Stron:
   Zamawiający potwierdza należyte wykonanie oraz odbiór przedmiotu prac bez zastrzeżeń / z następującymi uwagami: [Brak uwag].

3. Niniejszy protokół stanowi podstawę do wystawienia faktury VAT / KSeF oraz przeniesienia praw majątkowych (jeśli dotyczy).

..................................................          ..................................................
Podpis Wykonawcy                                            Podpis Zamawiającego`
    },
    {
      id: 'payment_receipt_kp',
      titlePl: 'Dowód wpłaty (KP)',
      titleEn: 'Payment Receipt (KP)',
      body: `DOWÓD WPŁATY (KP) NR [NR/ROK]

Data wystawienia: ${today}
Wystawca (Odbiorca środków): ${company}, NIP: ${nip}, ${addr}
Wpłacający: [Nazwa Płatnika], NIP: [NIP Płatnika]

Potwierdzam otrzymanie kwoty: [KWOTA] PLN (słownie: [KWOTA SŁOWNIE])
Forma płatności: [Przelew / Gotówka]
Tytułem: Zapłata za fakturę nr [NR FAKTURY] (kwota pozostała do zapłaty: 0,00 PLN).

..................................................          ..................................................
Podpis Wpłacającego                                         Podpis Wystawcy`
    }
  ];
};

export default function TemplatesVaultModal({ isOpen, onClose, settings = {}, lang = 'en' }) {
  useEscapeKey(isOpen, onClose);
  const isEn = lang === 'en';
  const defaults = buildDefaultTemplates(settings);
  const storageKey = `templates_vault_${settings?.nip || 'default'}`;

  const [savedBodies, setSavedBodies] = useState(() => {
    try { return JSON.parse(localStorage.getItem(storageKey) || '{}'); } catch { return {}; }
  });
  const [selectedId, setSelectedId] = useState(defaults[0].id);

  if (!isOpen) return null;

  const activeTmpl = defaults.find(t => t.id === selectedId) || defaults[0];
  const currentText = savedBodies[activeTmpl.id] ?? activeTmpl.body;

  const handleChange = (val) => {
    const next = { ...savedBodies, [activeTmpl.id]: val };
    setSavedBodies(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch {}
  };

  const handleReset = () => {
    const next = { ...savedBodies };
    delete next[activeTmpl.id];
    setSavedBodies(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch {}
    toast.info(isEn ? 'Template reset to default' : 'Przywrócono domyślny szablon');
  };

  const handleDownload = () => {
    const blob = new Blob([currentText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeTmpl.id}_${settings?.nip || 'template'}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 99999, backgroundColor: 'rgba(9, 11, 17, 0.82)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }} onClick={onClose}>
      <div className="modal-card" style={{ width: '100%', maxWidth: '720px', maxHeight: '88vh', overflowY: 'auto', padding: '1.5rem', borderRadius: '16px', backgroundColor: 'hsl(var(--bg-surface))', color: 'hsl(var(--text-primary))', border: '1px solid hsla(var(--text-primary) / 0.12)', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.65)' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <FileText size={18} color="#8b5cf6" />
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
              {isEn ? 'Editable Contracts & Official Requests Vault' : 'Wzory umów i wniosków (przechowywanie i edycja)'}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="modal-close-btn" aria-label={isEn ? 'Close' : 'Zamknij'}><X size={18} /></button>
        </div>

        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
          {defaults.map(tmpl => (
            <button
              key={tmpl.id}
              type="button"
              onClick={() => setSelectedId(tmpl.id)}
              className={selectedId === tmpl.id ? 'btn btn-primary' : 'btn btn-secondary'}
              style={{ fontSize: '0.78rem', padding: '0.4rem 0.75rem' }}
            >
              {isEn ? tmpl.titleEn : tmpl.titlePl}
            </button>
          ))}
        </div>

        <textarea
          value={currentText}
          onChange={e => handleChange(e.target.value)}
          rows={12}
          style={{ width: '100%', padding: '0.85rem', borderRadius: '10px', border: '1px solid hsl(var(--border-color))', background: 'hsla(var(--text-primary) / 0.03)', color: 'hsl(var(--text-primary))', fontFamily: 'monospace', fontSize: '0.82rem', lineHeight: 1.5, marginBottom: '0.85rem' }}
        />

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <span style={{ fontSize: '0.73rem', color: 'hsl(var(--text-muted))' }}>
            {isEn ? 'Edits save automatically in your browser.' : 'Zmiany zapisują się automatycznie w przeglądarce.'}
          </span>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" onClick={handleReset} className="btn btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.82rem' }}>
              <RotateCcw size={14} /> {isEn ? 'Reset' : 'Przywróć'}
            </button>
            <button type="button" onClick={handleDownload} className="btn btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.82rem' }}>
              <Download size={14} /> TXT
            </button>
            <button
              type="button"
              onClick={() => generateBusinessDocumentPdf(isEn ? activeTmpl.titleEn : activeTmpl.titlePl, currentText, settings, `${activeTmpl.id}_${settings?.nip || 'doc'}.pdf`)}
              className="btn btn-primary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.82rem' }}
            >
              <FileDown size={14} /> {isEn ? 'Download PDF' : 'Pobierz PDF'}
            </button>
          </div>
        </div>

        <div style={{ marginTop: '1.15rem', paddingTop: '0.9rem', borderTop: '1px solid hsl(var(--border-color))' }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'hsl(var(--text-secondary))', marginBottom: '0.5rem' }}>
            {isEn ? 'Official Polish Tax & ZUS Forms Directory (MF / PUE)' : 'Katalog Oficjalnych Formularzy Urzędowych (MF / ZUS / CEIDG)'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.45rem' }}>
            {OFFICIAL_FORMS.map((f) => (
              <a
                key={f.code}
                href={f.url}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '0.45rem 0.65rem',
                  borderRadius: '8px',
                  border: '1px solid hsl(var(--border-color))',
                  backgroundColor: 'hsla(var(--text-primary) / 0.02)',
                  textDecoration: 'none',
                  color: 'hsl(var(--text-primary))',
                  fontSize: '0.75rem'
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, color: 'hsl(var(--accent-primary))' }}>{f.code}</div>
                  <div style={{ fontSize: '0.7rem', color: 'hsl(var(--text-muted))' }}>{isEn ? f.labelEn : f.labelPl}</div>
                </div>
                <ExternalLink size={12} style={{ color: 'hsl(var(--text-muted))', flexShrink: 0 }} />
              </a>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
