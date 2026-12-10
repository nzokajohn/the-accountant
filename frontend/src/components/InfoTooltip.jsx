import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';

const ABBREVIATIONS_DICTIONARY = {
  pkwiu: {
    title: 'PKWiU (Polska Klasyfikacja Wyrobów i Usług)',
    pl: 'Polska Klasyfikacja Wyrobów i Usług — 7-cyfrowy kod klasyfikacji statystycznej GUS określający rodzaj świadczonych usług lub towarów. Na ryczałcie kod PKWiU jest kluczowy, ponieważ decyduje o stawce podatku (np. 12% dla IT/programowania, 8.5% dla usług ogólnych, 15% dla doradztwa).',
    en: 'Polish Classification of Goods and Services (PKWiU) — 7-digit statistical code determining the exact service category. In the Polish flat-rate regime (Ryczałt), your PKWiU code directly dictates your income tax rate (e.g. 12% for software development, 8.5% for general services, 15% for consulting).'
  },
  jm: {
    title: 'J.m. (Jednostka miary / Unit of Measure)',
    pl: 'Jednostka miary określająca sposób rozliczenia usługi lub towaru na fakturze (np. szt. — sztuki, godz. — godziny, dni — dni robocze, m-c — miesiąc). W systemie KSeF stosowane są ustandaryzowane kody jednostek miar (np. "szt" / "pcs").',
    en: 'Unit of measure for invoicing (e.g., pcs — pieces/units, hrs — hours, days — working days, mo — months). Standardized according to Polish KSeF e-invoicing schema.'
  },
  discount: {
    title: 'Rabat / Upust (Discount)',
    pl: 'Procentowy lub kwotowy upust handlowy udzielany nabywcy. Wartość netto pozycji na fakturze jest automatycznie pomniejszana o wskazany rabat przed naliczeniem podatku VAT.',
    en: 'Commercial percentage or lump-sum discount applied to the line item. Net value is automatically calculated after applying the discount before VAT computation.'
  },
  nip: {
    title: 'NIP (Numer Identyfikacji Podatkowej)',
    pl: '10-cyfrowy unikalny identyfikator podatnika w Polsce. Podstawowy numer identyfikacyjny przedsiębiorcy w urzędzie skarbowym, rejestrze VAT oraz systemie KSeF.',
    en: 'Tax Identification Number (NIP) — 10-digit unique identifier for tax purposes in Poland, used in the VAT register, tax offices, and KSeF.'
  },
  regon: {
    title: 'REGON (Krajowy Rejestr Urzędowy Podmiotów Gospodarki Narodowej)',
    pl: '9-cyfrowy numer w rejestrze statystycznym prowadzonym przez Główny Urząd Statystyczny (GUS), przypisany do każdego podmiotu gospodarczego w Polsce.',
    en: 'National Business Registry Number (REGON) — 9-digit statistical number assigned by Statistics Poland (GUS) to each registered entity.'
  },
  bdo: {
    title: 'BDO (Baza Danych o Odpadach)',
    pl: 'Rejestr podmiotów wprowadzających produkty, produkty w opakowaniach i gospodarujących odpadami. Wymagany na fakturach dla przedsiębiorców podlegających obowiązkowi rejestracji w BDO.',
    en: 'Waste Management Database (BDO) register number. Mandatory on invoices for businesses subject to waste and packaging reporting obligations in Poland.'
  },
  mikrorachunek: {
    title: 'Indywidualny Mikrorachunek Podatkowy',
    pl: 'Indywidualny rachunek bankowy przypisany do Twojego numeru NIP (format: LK 1010 0071 2222 ...), służący do wpłat zaliczek na podatek dochodowy (PIT/Ryczałt) oraz podatku VAT.',
    en: 'Individual Tax Microaccount linked directly to your NIP (Tax ID), used to pay Polish personal income taxes (PIT/Ryczałt) and VAT to the Tax Office.'
  },
  ryczalt: {
    title: 'Ryczałt od przychodów ewidencjonowanych',
    pl: 'Uproszczona forma opodatkowania JDG, w której podatek płaci się bezpośrednio od przychodu bez możliwości odliczania kosztów uzyskania przychodów (np. 12% dla programistów, 8.5% dla usług, 15% dla doradztwa).',
    en: 'Lump-sum tax on registered revenues (Ryczałt) — simplified tax regime in Poland where tax is paid on gross revenue without deducting business expenses (e.g. 12% for IT, 8.5% for general services).'
  },
  uop: {
    title: 'Zbieg tytułów do ubezpieczeń (UoP + JDG)',
    pl: 'Zwolnienie ze składek społecznych ZUS dla przedsiębiorców, którzy są jednocześnie zatrudnieni na Umowę o Pracę (UoP) z wynagrodzeniem co najmniej równym minimalnemu wynagrodzeniu krajowemu. Przedsiębiorca opłaca wówczas wyłącznie składkę zdrowotną.',
    en: 'Concurrent employment status (Employment Contract + JDG) — exemption from social ZUS contributions when employed full-time with at least minimum wage in Poland. Only health insurance remains mandatory.'
  },
  iban: {
    title: 'Rachunek Bankowy (IBAN)',
    pl: 'Numer rachunku bankowego firmy w standardzie IBAN (26 cyfr z prefiksem PL), na który kontrahenci wpłacają należności z wystawionych faktur.',
    en: 'Business bank account in IBAN format (26 digits prefixed with PL) used for client invoice payments.'
  },
  swift: {
    title: 'Kod SWIFT / BIC',
    pl: 'Międzynarodowy kod identyfikacyjny banku (8 lub 11 znaków), niezbędny do prawidłowej realizacji przelewów zagranicznych w walutach obcych (np. EUR, USD, GBP).',
    en: 'SWIFT/BIC code — international bank identifier code used by foreign clients to route international payments in foreign currencies.'
  },
  ksef: {
    title: 'Krajowy System e-Faktur (KSeF)',
    pl: 'Ogólnokrajowa platforma Ministerstwa Finansów służąca do wystawiania, odbierania i walidacji ustrukturyzowanych faktur elektronicznych w formacie XML.',
    en: 'National e-Invoicing System (KSeF) — government platform for issuing, receiving, and validating structured XML B2B electronic invoices in Poland.'
  },
  gus: {
    title: 'GUS BIR1 API',
    pl: 'Baza Internetowa REGON Głównego Urzędu Statystycznego. Pozwala na automatyczne pobieranie aktualnych danych rejestrowych firmy (nazwa, adres, status) po wpisaniu numeru NIP.',
    en: 'Statistics Poland (GUS) BIR1 API — allows automated lookup of legal business entity details (company name, registered address) directly by NIP.'
  },
  jpk: {
    title: 'JPK_V7M (Jednolity Plik Kontrolny VAT)',
    pl: 'Miesięczny plik XML przesyłany do Urzędu Skarbowego, łączący ewidencję VAT sprzedaży i zakupów z deklaracją podatkową VAT-7.',
    en: 'Standard Audit File for Tax (JPK_V7M) — mandatory monthly XML report submitted to the Polish Tax Office combining VAT sales/purchases ledgers and the VAT-7 declaration.'
  },
  dra: {
    title: 'ZUS DRA (Indywidualny Rachunek Składkowy)',
    pl: 'Indywidualny numer rachunku składkowego w ZUS, na który przedsiębiorca wpłaca łączne składki na ubezpieczenia społeczne, zdrowotne oraz Fundusz Pracy.',
    en: 'Individual ZUS contribution account used to pay monthly social, health, and labor fund contributions.'
  },
  zus: {
    title: 'Składki ZUS (Ubezpieczenia Społeczne i Zdrowotne)',
    pl: 'Obowiązkowe składki na ubezpieczenie emerytalne, rentowe, wypadkowe, chorobowe (dobrowolne) oraz składkę zdrowotną rozliczane co miesiąc w deklaracji ZUS DRA.',
    en: 'Mandatory social and health insurance contributions paid monthly by sole proprietors in Poland via the ZUS DRA filing.'
  },
  vat: {
    title: 'Podatek od Towarów i Usług (VAT)',
    pl: 'Podatek od wartości dodanej rozliczany w cyklach miesięcznych (JPK_V7M) lub kwartalnych (JPK_V7K). Standardowa stawka w Polsce wynosi 23%.',
    en: 'Value Added Tax (VAT) in Poland. Standard rate is 23%, reported monthly via JPK_V7M.'
  },
  rws: {
    title: 'Wniosek RWS — Wakacje Składkowe w PUE ZUS (eZUS)',
    pl: 'Wniosek o zwolnienie z opłacenia składek społecznych ZUS za 1 wybrany miesiąc w roku (Art. 17a–17b ustawy o sus).\n• Termin: Wniosek RWS składa się WYŁĄCZNIE w miesiącu poprzedzającym wybrany miesiąc zwolnienia (np. w listopadzie na grudzień; w grudniu na styczeń kolejnego roku).\n• Jak złożyć w eZUS: PUE ZUS → zakładka Płatnik → menu boczne „Kreator wniosku o zwolnienie z obowiązku opłacenia składek (RWS)” → zatwierdź oświadczenie de minimis → podpisz Profilem Zaufanym.\n• Rozliczenie DRA: Za miesiąc wakacji składasz ZUS RCA z kodem wakacyjnym (05 14 00 duży ZUS, 05 74 00 preferencyjny, 05 94 00 Mały ZUS Plus) + ZUS DRA ze składką zdrowotną.',
    en: 'Application for exemption from ZUS social contributions for 1 chosen month per year (Art. 17a–17b of the ZUS Act).\n• Filing Window: RWS must be submitted STRICTLY in the calendar month preceding the chosen holiday month (e.g. file in November for December; file in December for January of next year).\n• How to file in PUE ZUS (eZUS): Log in → switch to Płatnik tab → side menu "Kreator wniosku o zwolnienie z obowiązku opłacenia składek (RWS)" → confirm de minimis aid declaration → sign with Profil Zaufany.\n• ZUS DRA for holiday month: File ZUS RCA with holiday code (05 14 00 standard, 05 74 00 preferential, 05 94 00 Mały ZUS Plus) + ZUS DRA with normal Health Insurance.'
  },
  mpp: {
    title: 'MPP (Mechanizm Podzielonej Płatności / Split Payment)',
    pl: 'Obowiązkowy dla faktur powyżej 15 000 zł brutto obejmujących towary lub usługi z Załącznika nr 15 do ustawy o VAT (np. sprzęt elektroniczny, części samochodowe, roboty budowlane). Kwota VAT trafia na specjalny subrachunek VAT sprzedawcy.',
    en: 'Mandatory Split Payment mechanism in Poland for invoices exceeding 15,000 PLN gross covering goods/services in Annex 15 of the VAT Act (e.g., electronics, auto parts, construction). Routes the VAT amount directly to the seller\'s dedicated VAT sub-account.'
  },
  kup: {
    title: 'KUP (Koszty Uzyskania Przychodu)',
    pl: 'Wydatki firmowe pomniejszające podstawę opodatkowania PIT na Skali Podatkowej (12%/32%) oraz Podatku Liniowym (19%). Standardowo 100%, dla aut osobowych w użytku mieszanym 75% kosztów eksploatacji. Na Ryczałcie KUP nie obniża podatku.',
    en: 'Tax-Deductible Business Expenses reducing taxable income under Progressive Scale (12%/32%) and Flat Tax (19%). Standard deduction is 100%, or 75% for mixed-use passenger car operating costs. Not deductible under Ryczałt.'
  },
  vatdeduction: {
    title: 'Proporcja Odliczenia VAT (100% vs 50%)',
    pl: 'Czynny podatnik VAT odlicza 100% naliczonego VAT z faktur zakupu służących działalności opodatkowanej, lub 50% VAT w przypadku wydatków na samochód osobowy używany w trybie mieszanym (firmowo i prywatnie).',
    en: 'Active VAT payers deduct 100% of input VAT on taxable business purchases, or 50% of input VAT on passenger car fuel, leasing, and maintenance when the car is used for mixed business and personal purposes.'
  },
  wnt: {
    title: 'Odwrotne Obciążenie / Import Usług / WNT',
    pl: 'Mechanizm rozliczenia VAT przy transakcjach zagranicznych B2B (np. subskrypcje zagraniczne, sprzedaż usług do UE). Nabywca rozlicza jednocześnie VAT należny i naliczony w JPK_V7M (zazwyczaj neutralnie podatkowo).',
    en: 'Reverse Charge / Intra-EU Acquisition — cross-border B2B VAT mechanism where the buyer accounts for both output and input VAT in JPK_V7M (typically tax-neutral for active VAT payers).'
  },
  kor: {
    title: 'Faktura Korygująca (KOR)',
    pl: 'Dokument korygujący wcześniej wystawioną fakturę (np. zwrot, rabat, błąd w stawce lub kwocie). W KSeF faktura korygująca musi wskazywać numer pierwotnej faktury oraz jej numer KSeF.',
    en: 'Corrective Invoice (Korekta) — adjusts a previously issued invoice (refund, discount, or error). In KSeF, a corrective invoice links directly to the original invoice number and original KSeF reference ID.'
  },
  whitelist: {
    title: 'Biała Lista Podatników VAT (Wykaz MF)',
    pl: 'Oficjalny rejestr Ministerstwa Finansów potwierdzający status czynnego podatnika VAT oraz zgłoszone firmowe rachunki bankowe. Przelew powyżej 15 000 zł poza Białą Listę grozi utratą KUP i odpowiedzialnością solidarną za VAT.',
    en: 'Official Ministry of Finance VAT White List verifying active VAT status and registered business IBANs. Paying >15,000 PLN to an unlisted account risks losing tax deductibility and joint VAT liability.'
  }
};

/**
 * InfoTooltip Component:
 * Clean, modern hover tooltip without standalone info icons.
 * Triggers directly on text hover with an Apple-style viewport-aware popup card.
 */
export default function InfoTooltip({ 
  children, 
  term, 
  text, 
  title, 
  lang = 'en', 
  style = {}, 
  className = '' 
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 0, placement: 'top', arrowOffset: 0 });
  const wrapperRef = useRef(null);
  const isEn = lang === 'en';

  const cleanTermKey = term ? term.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
  const entry = cleanTermKey ? ABBREVIATIONS_DICTIONARY[cleanTermKey] : null;
  const displayTitle = title || entry?.title || term?.toUpperCase() || (isEn ? 'Information' : 'Informacja');
  const displayText = text || (entry ? (isEn ? entry.en : entry.pl) : '');

  const updatePosition = () => {
    if (!wrapperRef.current) return;
    const rect = wrapperRef.current.getBoundingClientRect();
    const spaceAbove = rect.top;
    const isTop = spaceAbove > 190;

    const centerX = rect.left + rect.width / 2;
    const tooltipWidth = 320;
    const halfWidth = tooltipWidth / 2;
    const clampedX = Math.max(halfWidth + 16, Math.min(window.innerWidth - halfWidth - 16, centerX));

    setCoords({
      top: isTop ? rect.top - 8 : rect.bottom + 8,
      left: clampedX,
      arrowOffset: centerX - clampedX,
      placement: isTop ? 'top' : 'bottom'
    });
  };

  const handleMouseEnter = () => {
    if (typeof document !== 'undefined' && document.body.classList.contains('hide-hover-hints')) return;
    updatePosition();
    setIsOpen(true);
  };

  const handleMouseLeave = () => {
    setIsOpen(false);
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleScrollOrResize = () => setIsOpen(false);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [isOpen]);

  if (!displayText) return children || null;

  return (
    <>
      <span
        ref={wrapperRef}
        className={`info-tooltip-term ${className}`}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          cursor: 'help',
          borderBottom: children ? '1px dashed hsl(var(--border-color) / 0.8)' : 'none',
          textDecoration: 'none',
          transition: 'border-color 0.15s ease, color 0.15s ease',
          ...style
        }}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onClick={(e) => {
          if (typeof document !== 'undefined' && document.body.classList.contains('hide-hover-hints')) return;
          e.stopPropagation();
          if (!isOpen) updatePosition();
          setIsOpen(prev => !prev);
        }}
      >
        {children}
      </span>

      {isOpen && typeof document !== 'undefined' && createPortal(
        <div
          style={{
            position: 'fixed',
            top: `${coords.top}px`,
            left: `${coords.left}px`,
            transform: coords.placement === 'top' ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
            minWidth: '240px',
            maxWidth: '340px',
            padding: '0.85rem 1.05rem',
            backgroundColor: '#0f172a',
            color: '#f8fafc',
            borderRadius: '8px',
            boxShadow: '0 20px 40px -4px rgba(0, 0, 0, 0.75), 0 0 1px 1px rgba(255, 255, 255, 0.2)',
            fontSize: '0.78rem',
            lineHeight: 1.45,
            fontWeight: 400,
            textAlign: 'left',
            zIndex: 2147483647,
            pointerEvents: 'none',
            whiteSpace: 'normal',
            animation: 'fadeIn 0.15s ease-out'
          }}
        >
          {/* Arrow */}
          <div
            style={{
              position: 'absolute',
              [coords.placement === 'top' ? 'bottom' : 'top']: '-5px',
              left: `calc(50% + ${coords.arrowOffset}px)`,
              transform: 'translateX(-50%) rotate(45deg)',
              width: '10px',
              height: '10px',
              backgroundColor: '#0f172a',
              borderRight: coords.placement === 'top' ? '1px solid rgba(255, 255, 255, 0.2)' : 'none',
              borderBottom: coords.placement === 'top' ? '1px solid rgba(255, 255, 255, 0.2)' : 'none',
              borderLeft: coords.placement === 'bottom' ? '1px solid rgba(255, 255, 255, 0.2)' : 'none',
              borderTop: coords.placement === 'bottom' ? '1px solid rgba(255, 255, 255, 0.2)' : 'none'
            }}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.35rem', color: 'hsl(var(--accent-info))', fontWeight: 700, fontSize: '0.82rem', letterSpacing: '0.02em' }}>
            <span>{displayTitle}</span>
          </div>
          <div style={{ color: '#cbd5e1', fontSize: '0.76rem', whiteSpace: 'pre-line' }}>
            {displayText}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
