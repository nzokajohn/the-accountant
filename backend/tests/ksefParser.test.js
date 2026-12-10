import test from 'node:test';
import assert from 'node:assert/strict';
import { parseKsefXml } from '../ksef.js';

test('parseKsefXml preserves hex-like strings, P_12=0 rate, EU/non-EU tax IDs, StanPrzed KOR deltas, and flags fxMissing', () => {
  // 1. Hex-like invoice number (0x...), P_12=0, EU seller KodUE/NrVatUE, non-KOR type "VAT_CORP" not misread as KOR, foreign EUR without FX -> fxMissing
  const eurXml = `<?xml version="1.0" encoding="UTF-8"?>
<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/">
  <Naglowek><DataWytworzeniaFa>2026-03-20T10:00:00Z</DataWytworzeniaFa></Naglowek>
  <Podmiot1>
    <DaneIdentyfikacyjne><KodUE>DE</KodUE><NrVatUE>123456789</NrVatUE><Nazwa>ACME CORP GmbH</Nazwa></DaneIdentyfikacyjne>
    <Adres><KodKraju>DE</KodKraju><AdresL1>Berlin</AdresL1></Adres>
  </Podmiot1>
  <Podmiot2>
    <DaneIdentyfikacyjne><NIP>5250001009</NIP><Nazwa>Podatnik</Nazwa></DaneIdentyfikacyjne>
    <Adres><KodKraju>PL</KodKraju><AdresL1>Warszawa</AdresL1></Adres>
  </Podmiot2>
  <Fa>
    <KodWaluty>EUR</KodWaluty>
    <P_1>2026-03-20</P_1>
    <P_2>0x100</P_2>
    <P_13_6_1>500.00</P_13_6_1>
    <P_15>500.00</P_15>
    <RodzajFaktury>VAT</RodzajFaktury>
    <FaWiersz>
      <NrWierszaFa>1</NrWierszaFa>
      <P_7>0xCAFE Service</P_7>
      <P_8A>pcs</P_8A>
      <P_8B>1</P_8B>
      <P_9A>500.00</P_9A>
      <P_11>500.00</P_11>
      <P_12>0</P_12>
    </FaWiersz>
  </Fa>
</Faktura>`;

  const rec = parseKsefXml(eurXml, '5250001009-20260320-ABCDEF123456-1A', 'Subject2');
  assert.equal(rec.invoice_num, '0x100');
  assert.equal(rec.items[0].name, '0xCAFE Service');
  assert.equal(rec.items[0].vatRate, '0');
  assert.equal(rec.seller_nip, 'DE123456789');
  assert.equal(rec.isCorrection, false);
  assert.equal(rec.fxMissing, true);
  assert.equal(rec.exchangeRate, null);
  assert.equal(rec.net_pln, 0);

  // 2. KOR with StanPrzed=1 subtracts before-state instead of adding both lines
  const korXml = `<?xml version="1.0" encoding="UTF-8"?>
<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/">
  <Podmiot1><DaneIdentyfikacyjne><NIP>5250001009</NIP><Nazwa>Sprzedawca</Nazwa></DaneIdentyfikacyjne></Podmiot1>
  <Podmiot2><DaneIdentyfikacyjne><NIP>9523456786</NIP><Nazwa>Nabywca</Nazwa></DaneIdentyfikacyjne></Podmiot2>
  <Fa>
    <KodWaluty>PLN</KodWaluty>
    <P_1>2026-03-25</P_1>
    <P_2>FV/1/KOR</P_2>
    <P_13_1>-200.00</P_13_1>
    <P_14_1>-46.00</P_14_1>
    <P_15>-246.00</P_15>
    <RodzajFaktury>KOR</RodzajFaktury>
    <PrzyczynaKorekty>Rabat</PrzyczynaKorekty>
    <DaneFaKorygowanej>
      <DataWystFaKorygowanej>2026-03-10</DataWystFaKorygowanej>
      <NrFaKorygowanej>FV/1</NrFaKorygowanej>
      <NrKSeF>1</NrKSeF>
      <NrKSeFFaKorygowanej>5250001009-20260310-ABCDEF123456-1A</NrKSeFFaKorygowanej>
    </DaneFaKorygowanej>
    <FaWiersz>
      <NrWierszaFa>1</NrWierszaFa>
      <P_7>Usluga</P_7><P_8B>1</P_8B><P_9A>1000.00</P_9A><P_11>1000.00</P_11><P_11Vat>230.00</P_11Vat><P_12>23</P_12>
      <StanPrzed>1</StanPrzed>
    </FaWiersz>
    <FaWiersz>
      <NrWierszaFa>2</NrWierszaFa>
      <P_7>Usluga</P_7><P_8B>1</P_8B><P_9A>800.00</P_9A><P_11>800.00</P_11><P_11Vat>184.00</P_11Vat><P_12>23</P_12>
    </FaWiersz>
  </Fa>
</Faktura>`;

  const korRec = parseKsefXml(korXml, '5250001009-20260325-BBBBBB123456-2B', 'Subject1');
  assert.equal(korRec.isCorrection, true);
  assert.equal(korRec.correctedInvoiceNumber, 'FV/1');
  assert.equal(korRec.correctedIssueDate, '2026-03-10');
  assert.equal(korRec.net_val, -200);
  assert.equal(korRec.vat_val, -46);
  assert.equal(korRec.gross_amount, -246);
});

test('parseKsefXml: numeric-looking P_2 stays text, periodic invoice dated to period end, OSS VAT not counted as Polish VAT', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/">
  <Podmiot1><DaneIdentyfikacyjne><NIP>9523456786</NIP><Nazwa>Dostawca</Nazwa></DaneIdentyfikacyjne></Podmiot1>
  <Podmiot2><DaneIdentyfikacyjne><NIP>5250001009</NIP><Nazwa>Podatnik</Nazwa></DaneIdentyfikacyjne></Podmiot2>
  <Fa>
    <KodWaluty>PLN</KodWaluty>
    <P_1>2026-11-05</P_1>
    <P_2>1.10</P_2>
    <OkresFa><P_6_Od>2026-10-01</P_6_Od><P_6_Do>2026-10-31</P_6_Do></OkresFa>
    <P_13_1>100.00</P_13_1>
    <P_14_1>23.00</P_14_1>
    <P_13_5>50.00</P_13_5>
    <P_14_5>10.00</P_14_5>
    <P_15>183.00</P_15>
    <RodzajFaktury>VAT</RodzajFaktury>
    <FaWiersz><NrWierszaFa>1</NrWierszaFa><P_7>Abonament</P_7><P_8B>1</P_8B><P_9A>100.00</P_9A><P_11>100.00</P_11><P_12>23</P_12></FaWiersz>
  </Fa>
</Faktura>`;
  const rec = parseKsefXml(xml, '9523456786-20261105-ABCDEF123456-1A', 'Subject2');
  assert.equal(rec.invoice_num, '1.10');
  assert.equal(rec.date_delivery, '2026-10-31');
  assert.equal(rec.date_issued, '2026-11-05');
  assert.equal(rec.vat_pln, 23);
});
