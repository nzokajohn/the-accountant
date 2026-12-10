import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateJpkV7mXml, generateJpkIncomeLedgerXml, generateVatUeXml, generateZusKeduXml } from '../src/utils/jpkGenerator.js';
import { generateJpkV7mPdf, generateZusDraPdf } from '../src/utils/officialFormsPdf.js';
import { generateKsefXml } from '../src/utils/ksefXml.js';
import { formatKsefReferenceNumber, buildKsefQrUrl, sanitizeXmlText } from '../src/utils/ksefUtils.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
function assertValidXsd(xml, schemaName) {
  const schemaPath = path.join(__dirname, 'schemas', schemaName);
  execFileSync('/usr/bin/xmllint', ['--noout', '--schema', schemaPath, '-'], {
    input: xml,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe']
  });
}
import { buildFiscalTransferDetails, buildPolishBankQrPayload } from '../src/utils/polishTransferQr.js';
import { parseBankStatement, reconcileBankTransactions } from '../src/utils/bankStatementParser.js';
import {
  MINIMUM_WAGE_2026,
  AVERAGE_WAGE_2026,
  ZUS_STANDARD_BASE,
  ZUS_PREFERENTIAL_BASE,
  VAT_EXEMPTION_LIMIT_2026,
  KASOWY_PIT_LIMIT_2026,
  FLAT_TAX_HEALTH_CAP_2026,
  calculateHealthInsurance,
  calculatePitAdvance,
  getZusScheme,
  calculateZusSocial,
  getMonthSuspensionInfo,
  projectRetirementWealth,
} from '../src/utils/taxCalculator.js';

const baseSettings = {
  nip: '525-000-10-09',
  companyName: 'Test Firma Sp. z o.o.',
  email: 'biuro@testfirma.pl',
  taxOfficeCode: '1471',
  vatFilingPeriod: 'monthly',
  street: 'ul. Marszalkowska 1',
  postalCode: '00-001',
  city: 'Warszawa',
};

test('JPK_V7M (3) schema header, NrKSeF/OFF/BFK/DI flags, and KodKrajuNadaniaTIN', () => {
  const invoices = [
    {
      invoiceNumber: 'FV/2026/03/01',
      issueDate: '2026-03-10',
      saleDate: '2026-03-10',
      ksefNumber: '5250001009-20260310-ABCDEF123456-1A',
      buyer: { nip: '9523456786', name: 'Klient KSeF' },
      items: [{ name: 'Usluga IT', qty: 1, unitPrice: 1000, vatRate: '23%' }],
    },
    {
      invoiceNumber: 'FV/2026/03/02',
      issueDate: '2026-03-11',
      saleDate: '2026-03-11',
      ksefOffline: true,
      buyer: { nip: '9523456786', name: 'Klient Offline' },
      items: [{ name: 'Konsultacja', qty: 1, unitPrice: 500, vatRate: '23%' }],
    },
    {
      invoiceNumber: 'RO/2026/03/01',
      issueDate: '2026-03-12',
      saleDate: '2026-03-12',
      documentType: 'RO',
      buyer: { nip: '', name: 'Raport kasowy' },
      items: [{ name: 'Sprzedaz detaliczna', qty: 1, unitPrice: 200, vatRate: '23%' }],
    },
  ];
  const expenses = [
    {
      invoiceNumber: 'FZ/2026/03/01',
      issueDate: '2026-03-15',
      sellerNip: 'DE123456789',
      sellerName: 'EU SaaS GmbH',
      currency: 'EUR',
      netAmount: 100,
      vatAmount: 0,
      reverseCharge: true,
    },
  ];

  const res = generateJpkV7mXml({ monthStr: '2026-03', invoices, expenses, settings: baseSettings });

  assert.equal(res.formCode, 'JPK_V7M (3)');
  assert.match(res.xml, /xmlns="http:\/\/crd\.gov\.pl\/wzor\/2025\/12\/19\/14090\/"/);
  assert.match(res.xml, /kodSystemowy="JPK_V7M \(3\)" wersjaSchemy="1-0E"/);
  assert.match(res.xml, /<WariantFormularza>3<\/WariantFormularza>/);
  assert.match(res.xml, /kodSystemowy="VAT-7 \(23\)"/);
  assert.match(res.xml, /<WariantFormularzaDekl>23<\/WariantFormularzaDekl>/);
  assert.match(res.xml, /<KodKrajuNadaniaTIN>PL<\/KodKrajuNadaniaTIN>/);
  assert.match(res.xml, /<NrKSeF>5250001009-20260310-ABCDEF123456-1A<\/NrKSeF>/);
  assert.match(res.xml, /<OFF>1<\/OFF>/);
  assert.match(res.xml, /<DI>1<\/DI>/);
  assert.match(res.xml, /<BFK>1<\/BFK>/);
  assert.doesNotMatch(res.xml, /<KodKontrahenta>/);
  assert.doesNotMatch(res.xml, /<KodDostawcy>/);
  assertValidXsd(res.xml, 'jpk_v7m3.xsd');
});

test('JPK_V7K (3) quarterly schema uses 2025/12/19/14089 and VAT-7K (17)', () => {
  const res = generateJpkV7mXml({
    monthStr: '2026-03',
    invoices: [],
    expenses: [],
    settings: { ...baseSettings, vatFilingPeriod: 'quarterly' },
  });

  assert.equal(res.formCode, 'JPK_V7K (3)');
  assert.match(res.xml, /xmlns="http:\/\/crd\.gov\.pl\/wzor\/2025\/12\/19\/14089\/"/);
  assert.match(res.xml, /kodSystemowy="JPK_V7K \(3\)" wersjaSchemy="1-0E"/);
  assert.match(res.xml, /kodSystemowy="VAT-7K \(17\)"/);
  assert.match(res.xml, /<WariantFormularzaDekl>17<\/WariantFormularzaDekl>/);
  assertValidXsd(res.xml, 'jpk_v7k3.xsd');

  // Non-quarter-end month (e.g., Jan) omits Deklaracja and still passes jpk_v7k3.xsd
  const janRes = generateJpkV7mXml({
    monthStr: '2026-01',
    invoices: [],
    expenses: [],
    settings: { ...baseSettings, vatFilingPeriod: 'quarterly' },
  });
  assert.doesNotMatch(janRes.xml, /<Deklaracja>/);
  assertValidXsd(janRes.xml, 'jpk_v7k3.xsd');
});

test('Official XSD validation: FA(3) and JPK_V7M(3) across OsobaFizyczna, multi-rate, FX, EU/non-EU, MPP, and KOR', () => {
  const jdgSettings = {
    nip: '525-000-10-09',
    companyName: 'Jan Kowalski IT Consulting',
    firstName: 'Jan',
    lastName: 'Kowalski',
    birthDate: '1990-05-14',
    email: 'jan@kowalski.pl',
    taxOfficeCode: '1471',
    vatFilingPeriod: 'monthly',
    street: 'ul. Prosta 10',
    postalCode: '00-850',
    city: 'Warszawa',
    bankAccount: 'DE89370400440532013000',
    swift: 'COBADEFFXXX',
  };

  // 1. Multi-rate + Zw + P_19A + MPP (>= 15k PLN + GTU/Zal15)
  const mppInv = {
    invoiceNumber: 'FV/2026/03/MPP',
    issueDate: '2026-03-20',
    saleDate: '2026-03-20',
    dueDate: '2026-04-03',
    currency: 'PLN',
    vatExemptionBasis: 'Art. 43 ust. 1 pkt 28 ustawy o VAT',
    buyer: { nip: '9523456786', name: 'Kontrahent Sp. z o.o.\x07', address: 'ul. Zlota 44, 00-120 Warszawa' },
    items: [
      { name: 'Sprzet IT', qty: 1, netPrice: 15000, vatRate: '23%', gtu: 'GTU_06', procedure: 'MPP' },
      { name: 'Szkolenie', qty: 1, netPrice: 1000, vatRate: 'zw' },
      { name: 'Ksiazka', qty: 2, netPrice: 100, vatRate: '5%' },
      { name: 'Usluga UE art. 28b', qty: 1, netPrice: 500, vatRate: 'np II' },
    ],
  };
  const mppXml = generateKsefXml(mppInv, jdgSettings);
  assert.match(mppXml, /<P_18A>1<\/P_18A>/);
  assert.match(mppXml, /<P_12_Zal_15>1<\/P_12_Zal_15>/);
  assert.match(mppXml, /<P_19>1<\/P_19><P_19A>/);
  assertValidXsd(mppXml, 'fa3.xsd');

  // 2. Foreign EUR invoice with EU buyer (KodUE + NrVatUE), KursWaluty, P_14_1W
  const eurXml = generateKsefXml({
    invoiceNumber: 'FV/2026/03/EUR',
    issueDate: '2026-03-21',
    saleDate: '2026-03-21',
    dueDate: '2026-04-04',
    currency: 'EUR',
    exchangeRate: 4.2875,
    buyer: { nip: 'DE123456789', name: 'Berlin Tech GmbH', country: 'Germany', address: 'Friedrichstr. 10, 10117 Berlin' },
    items: [{ name: 'Consulting', qty: 10, netPrice: 100, vatRate: '23%' }],
  }, jdgSettings);
  assert.match(eurXml, /<KodUE>DE<\/KodUE><NrVatUE>123456789<\/NrVatUE>/);
  assert.match(eurXml, /<KursWaluty>4\.2875<\/KursWaluty>/);
  assert.match(eurXml, /<P_14_1W>986\.13<\/P_14_1W>/);
  assertValidXsd(eurXml, 'fa3.xsd');

  // 3. Missing FX rate throws instead of silently emitting 1.0
  assert.throws(() => generateKsefXml({
    invoiceNumber: 'FV/2026/03/NOFX',
    issueDate: '2026-03-21',
    currency: 'USD',
    exchangeRate: 0,
    buyer: { nip: 'US-998877', name: 'Acme Inc.', country: 'USA', address: '1 Market St, SF' },
    items: [{ name: 'SaaS', qty: 1, netPrice: 500, vatRate: 'np I' }],
  }, jdgSettings), /kurs|exchange rate/i);

  // 4. Non-EU buyer + B2C BrakID + Gross calculation mode (P_9B / P_11A + P_10) + KOR (NrKSeF & NrKSeFN + StanPrzed)
  const korXml = generateKsefXml({
    invoiceNumber: 'FV/2026/03/01/KOR',
    issueDate: '2026-03-25',
    saleDate: '2026-03-10',
    dueDate: '2026-04-08',
    currency: 'PLN',
    calculationMode: 'gross',
    isCorrection: true,
    correctionReason: 'Rabat potransakcyjny 20%',
    correctedInvoiceNumber: 'FV/2026/03/01',
    correctedIssueDate: '2026-03-10',
    correctedKsefId: '5250001009-20260310-ABCDEF123456-1A',
    buyer: { nip: '', isB2C: true, name: 'Anna Nowak', address: 'ul. Polna 3, 00-001 Warszawa' },
    beforeItems: [{ name: 'Usluga', qty: 1, netPrice: 1230, vatRate: '23%' }],
    items: [{ name: 'Usluga', qty: 1, netPrice: 1230, discount: 20, vatRate: '23%' }],
  }, jdgSettings);
  assert.match(korXml, /<RodzajFaktury>KOR<\/RodzajFaktury>/);
  assert.match(korXml, /<StanPrzed>1<\/StanPrzed>/);
  assert.match(korXml, /<P_9B>/);
  assert.match(korXml, /<NrKSeF>1<\/NrKSeF><NrKSeFFaKorygowanej>5250001009-20260310-ABCDEF123456-1A<\/NrKSeFFaKorygowanej>/);
  assertValidXsd(korXml, 'fa3.xsd');

  // 5. JPK_V7M(3) for OsobaFizyczna with FP excluded from PodatekNalezny, US import K_27/K_28 vs EU K_29/K_30, and negative KOR
  const jpkJdg = generateJpkV7mXml({
    monthStr: '2026-03',
    settings: jdgSettings,
    invoices: [
      mppInv,
      {
        invoiceNumber: 'FP/2026/03/01',
        issueDate: '2026-03-12',
        saleDate: '2026-03-12',
        documentType: 'FP',
        buyer: { nip: '9523456786', name: 'Klient FP' },
        items: [{ name: 'Detal z kasy', qty: 1, netPrice: 1000, vatRate: '23%' }],
      },
      {
        invoiceNumber: 'FV/2026/03/01/KOR',
        issueDate: '2026-03-25',
        saleDate: '2026-03-25',
        isCorrection: true,
        buyer: { nip: '9523456786', name: 'Klient KOR' },
        summary: { net: -200, vat: -46, gross: -246 },
        items: [{ name: 'Korekta', qty: 1, netPrice: -200, vatRate: '23%' }],
      },
    ],
    expenses: [
      {
        invoiceNumber: 'INV-US-1',
        issueDate: '2026-03-15',
        sellerNip: 'US99887766',
        sellerCountry: 'US',
        sellerName: 'OpenAI OpCo LLC',
        currency: 'USD',
        netAmount: 400,
        vatAmount: 92,
        reverseCharge: true,
      },
      {
        invoiceNumber: 'INV-GR-1',
        issueDate: '2026-03-16',
        sellerNip: 'EL123456789',
        sellerCountry: 'GR',
        sellerName: 'Athens Cloud SA',
        currency: 'EUR',
        netAmount: 300,
        vatAmount: 69,
        reverseCharge: true,
      },
    ],
  });
  assert.match(jpkJdg.xml, /<OsobaFizyczna>/);
  assert.doesNotMatch(jpkJdg.xml, /<MPP>/);
  assert.match(jpkJdg.xml, /<TypDokumentu>FP<\/TypDokumentu>/);
  assert.match(jpkJdg.xml, /<KodKrajuNadaniaTIN>US<\/KodKrajuNadaniaTIN>/);
  assert.match(jpkJdg.xml, /<KodKrajuNadaniaTIN>EL<\/KodKrajuNadaniaTIN>/);
  assert.match(jpkJdg.xml, /<K_27>400\.00<\/K_27>\s*<K_28>92\.00<\/K_28>/);
  assert.match(jpkJdg.xml, /<K_29>300\.00<\/K_29>\s*<K_30>69\.00<\/K_30>/);
  assertValidXsd(jpkJdg.xml, 'jpk_v7m3.xsd');

  // 6. KSeF reference & QR guards reject mock IDs and sanitize XML control chars
  assert.equal(formatKsefReferenceNumber({ ksefNumber: '5250001009-20260320-77A5E60000B0-5A' }), '');
  assert.equal(formatKsefReferenceNumber({ ksefNumber: 'KSEF-MOCK-ID-1' }), '');
  assert.equal(buildKsefQrUrl({ sellerNip: '5250001009', issueDate: '2026-03-20', invoice: { ksefNumber: '' } }), '');
  assert.equal(sanitizeXmlText('Clean\x00\x07\x1FText\nOK'), 'CleanText\nOK');
});

test('JPK_EWP (4) and JPK_PKPIR (3) 2026 income tax structures', () => {
  const ewp = generateJpkIncomeLedgerXml({
    year: 2026,
    invoices: [],
    expenses: [],
    settings: { ...baseSettings, taxScheme: 'ryczalt' },
  });
  assert.match(ewp.xml, /kodSystemowy="JPK_EWP \(4\)"/);
  assert.match(ewp.xml, /<WariantFormularza>4<\/WariantFormularza>/);

  const pkpir = generateJpkIncomeLedgerXml({
    year: 2026,
    invoices: [],
    expenses: [],
    settings: { ...baseSettings, taxScheme: 'flat_19' },
  });
  assert.match(pkpir.xml, /kodSystemowy="JPK_PKPIR \(3\)"/);
  assert.match(pkpir.xml, /<WariantFormularza>3<\/WariantFormularza>/);
});

test('KSeF FA (3) XML generator conforms to 2025/06/25/13775 schema', () => {
  const xml = generateKsefXml({
    invoiceNumber: 'FV/2026/03/99',
    issueDate: '2026-03-20',
    saleDate: '2026-03-20',
    dueDate: '2026-04-03',
    currency: 'PLN',
    buyer: { nip: '9523456786', name: 'Nabywca Sp. z o.o.', address: 'ul. Prosta 2, 00-850 Warszawa' },
    items: [{ name: 'Wdrozenie', unit: 'szt.', qty: 1, unitPrice: 1000, vatRate: '23%', values: { net: 1000, vat: 230, gross: 1230 } }],
    summary: { net: 1000, vat: 230, gross: 1230 },
  }, baseSettings);

  assert.match(xml, /xmlns="http:\/\/crd\.gov\.pl\/wzor\/2025\/06\/25\/13775\/"/);
  assert.match(xml, /<KodFormularza kodSystemowy="FA \(3\)" wersjaSchemy="1-0E">FA<\/KodFormularza>/);
  assert.match(xml, /<WariantFormularza>3<\/WariantFormularza>/);
  assert.match(xml, /<JST>2<\/JST><GV>2<\/GV>/);
  assert.match(xml, /<AdresL1>.*<\/AdresL1>/);
});

test('2026 Polish statutory limits match current law', () => {
  assert.equal(MINIMUM_WAGE_2026, 4806);
  assert.equal(AVERAGE_WAGE_2026, 9420);
  assert.equal(ZUS_STANDARD_BASE, 5652);
  assert.equal(ZUS_PREFERENTIAL_BASE, 1441.8);
  assert.equal(VAT_EXEMPTION_LIMIT_2026, 240000);
  assert.equal(KASOWY_PIT_LIMIT_2026, 2000000);
  assert.equal(FLAT_TAX_HEALTH_CAP_2026, 14100);
});

test('All three Polish tax regimes (scale, flat, ryczalt) calculate PIT and health insurance accurately', () => {
  const minHealth = Math.round(MINIMUM_WAGE_2026 * 0.09 * 100) / 100; // 432.54 PLN

  // 1. Scale (12% up to 120k minus 3600 allowance, 32% above 120k)
  assert.equal(calculateHealthInsurance('scale', 0), minHealth);
  assert.equal(calculateHealthInsurance('scale', 10000), 900);
  const scaleUnder = calculatePitAdvance({ taxScheme: 'scale', revenueYtd: 40000, expensesYtd: 10000, socialPaidYtd: 0 });
  assert.equal(scaleUnder.taxYtd, 0); // 30,000 * 12% - 3600 = 0
  const scaleOver = calculatePitAdvance({ taxScheme: 'scale', revenueYtd: 160000, expensesYtd: 10000, socialPaidYtd: 0 });
  assert.equal(scaleOver.taxYtd, 20400); // 10,800 + (150,000 - 120,000) * 32% = 20,400

  // 2. Flat 19% (health deduction capped at 14,100 PLN in 2026)
  assert.equal(calculateHealthInsurance('flat', 0), minHealth);
  assert.equal(calculateHealthInsurance('flat', 20000), 980);
  const flatRes = calculatePitAdvance({ taxScheme: 'flat', revenueYtd: 120000, expensesYtd: 20000, socialPaidYtd: 0, healthPaidYtd: 20000 });
  assert.equal(flatRes.deductibleHealth, 14100);
  assert.equal(flatRes.base, 85900); // 120,000 - 20,000 - 14,100
  assert.equal(flatRes.taxYtd, Math.round(85900 * 0.19));

  // 3. Ryczałt (3 health tiers + 50% health deduction)
  assert.equal(calculateHealthInsurance('ryczalt', 0, 50000, 0), 498.35);
  assert.equal(calculateHealthInsurance('ryczalt', 0, 150000, 0), 830.58);
  assert.equal(calculateHealthInsurance('ryczalt', 0, 350000, 0), 1495.04);
  const ryczaltRes = calculatePitAdvance({ taxScheme: 'ryczalt', revenueYtd: 100000, socialPaidYtd: 10000, healthPaidYtd: 2000, ryczaltRate: 0.12 });
  assert.equal(ryczaltRes.deductibleHealth, 1000);
  assert.equal(ryczaltRes.base, 89000); // 100,000 - 10,000 - 1,000
  assert.equal(ryczaltRes.taxYtd, Math.round(89000 * 0.12));

  // 4. ZUS schemes & full-month suspension
  assert.equal(getZusScheme('2026-01-01', '2026-03-01'), 'start');
  assert.equal(calculateZusSocial('start').total, 0);
  assert.equal(getZusScheme('2025-01-01', '2026-03-01'), 'preferential');
  assert.equal(getZusScheme('2020-01-01', '2026-03-01'), 'standard');
  const susp = getMonthSuspensionInfo({ suspensionDate: '2026-03-01', resumptionDate: '2026-04-01' }, 2026, 3);
  assert.equal(susp.isFullySuspended, true);
});

test('Polish Bank QR transfer slips, VAT-UE (5), ZUS KEDU XML, and Bank CSV/MT940 reconciliation work end-to-end', () => {
  const vatSlip = buildFiscalTransferDetails({ type: 'vat', amountPln: 1234.4, monthStr: '2026-03', settings: baseSettings });
  assert.equal(vatSlip.amountPln, 1234);
  assert.equal(vatSlip.symbol, 'VAT-7');
  assert.match(vatSlip.qrPayload, /^\|PL\|\d{26}\|\d{6}\|Urzad Skarbowy\|NIP 5250001009 VAT-7 26M03\|\|\|$/);

  const customQr = buildPolishBankQrPayload({ nrb26: 'PL12114020040000300201355387', amountPln: 498.35, recipientName: 'ZUS', title: 'Skladki ZUS 2026-03' });
  assert.equal(customQr, '|PL|12114020040000300201355387|049835|ZUS|Skladki ZUS 2026-03|||');

  const vatUe = generateVatUeXml({
    monthStr: '2026-03',
    invoices: [{ issueDate: '2026-03-10', buyer: { nip: 'IE1234567X' }, summaryPln: { net: 5000 } }],
    expenses: [{ issueDate: '2026-03-12', sellerNip: 'DE987654321', netAmount: 1000 }],
    settings: baseSettings,
  });
  assert.equal(vatUe.hasEuTransactions, true);
  assert.match(vatUe.xml, /kodSystemowy="VAT-UE \(5\)"/);
  assert.match(vatUe.xml, /<P_Ua>IE<\/P_Ua>/);
  assert.match(vatUe.xml, /<P_Na>DE<\/P_Na>/);

  const kedu = generateZusKeduXml({
    monthStr: '2026-03',
    settings: baseSettings,
    socialComps: { base: 5652, pension: 1103.27, disability: 452.16, sickness: 138.47, accident: 94.39, fp_fs: 138.47, total: 1926.76 },
    healthAmount: 830.58,
    activeScheme: 'standard',
  });
  assert.equal(kedu.insuranceCode, '051000');
  assert.match(kedu.xml, /<ZUSDRA>/);
  assert.match(kedu.xml, /<p2>2757\.34<\/p2>/);

  const csv = 'Data operacji;Kontrahent;Tytul;Kwota\n2026-03-15;Klient Sp. z o.o.;Zapłata za FV/2026/03/01;1230,00\n2026-03-18;AWS EMEA;Faktura FZ/2026/03/01;-246,00';
  const txs = parseBankStatement(csv);
  assert.equal(txs.length, 2);
  const rec = reconcileBankTransactions(
    txs,
    [{ invoiceNumber: 'FV/2026/03/01', isPaid: false, buyer: { name: 'Klient Sp. z o.o.' }, summaryPln: { gross: 1230 } }],
    [{ invoiceNumber: 'FZ/2026/03/01', isPaid: false, sellerName: 'AWS EMEA', grossAmount: 246 }]
  );
  assert.equal(rec.matchedSales.length, 1);
  assert.equal(rec.matchedExpenses.length, 1);
});

test('projectRetirementWealth models 30-year IKE & IKZE compounding, PIT refunds, and Belka tax advantage', () => {
  const proj = projectRetirementWealth({
    annualIkze: 20000, // capped at 16,956 JDG 2026
    annualIke: 28260,
    years: 30,
    annualReturnRate: 0.07,
    taxScheme: 'ryczalt',
    ryczaltRate: 0.085,
    reinvestIkzeRefund: true,
  });

  assert.equal(proj.annualIkze, 16956);
  assert.equal(proj.annualIke, 28260);
  assert.equal(proj.annualIkzeTaxRefund, Math.round(16956 * 0.085 * 100) / 100);
  assert.equal(proj.timeline.length, 30);
  assert.ok(proj.combinedRetirementNet > proj.standardTaxableNet);
  assert.ok(proj.totalTaxAdvantage > 0);
});

test('JDG OsobaFizyczna enforcement, PESEL birth-date decode, auto P_39 carryover, non-EU import of services XSD, and official JPK/ZUS DRA PDFs', async () => {
  // 1. JDG missing personal identity fields MUST block XML download (no silent OsobaNiefizyczna fallback)
  const incompleteJdg = {
    nip: '5250001009',
    companyName: 'Jan Kowalski Consulting',
    email: 'jan@kowalski.pl',
    taxOfficeCode: '1434'
  };
  assert.throws(
    () => generateJpkV7mXml({ monthStr: '2026-10', invoices: [], expenses: [], settings: incompleteJdg, strict: true }),
    /MISSING_FIRST_NAME/
  );
  const previewBlocked = generateJpkV7mXml({ monthStr: '2026-10', invoices: [], expenses: [], settings: incompleteJdg, strict: false });
  assert.equal(previewBlocked.isBlocked, true);
  assert.equal(previewBlocked.xml, '');
  assert.ok(previewBlocked.preflightWarnings.includes('MISSING_BIRTH_DATE_OR_PESEL'));

  // 2. Complete JDG with PESEL (auto-decoded DOB), automatic P_39 carryover from Sep expenses, and non-EU (AE) import of services
  const completeJdg = {
    nip: '5250001009',
    regon: '543059748',
    companyName: 'Jan Kowalski Consulting',
    shortName: 'JK CONSULT',
    firstName: 'Jan',
    lastName: 'Kowalski',
    pesel: '90010112345', // decodes to 1990-01-01
    email: 'jan@kowalski.pl',
    taxOffice: 'Urząd Skarbowy Warszawa-Praga',
    taxOfficeCode: '1434',
    taxScheme: 'scale',
    vatFilingPeriod: 'monthly'
  };
  const sales = [{
    invoiceNumber: '1/10/2026',
    issueDate: '2026-10-06',
    saleDate: '2026-10-06',
    ksefNumber: '5250001009-20261006-45BA59800004-74',
    buyer: { nip: '9523456786', name: 'Klient Krajowy Sp. k.' },
    items: [{ name: 'Usługa projektowa', qty: 1, unitPrice: 784.39, vatRate: '23%' }]
  }];
  const expenses = [
    // Prior month (Sep 2026) expense creating automatic 900 PLN VAT surplus -> auto P_39=900 in Oct
    {
      invoiceNumber: 'FZ/09/2026',
      issueDate: '2026-09-15',
      saleDate: '2026-09-15',
      sellerName: 'Sprzęt Biurowy Sp. z o.o.',
      sellerNip: '9523456786',
      netAmount: 3913.04,
      vatAmount: 900.00,
      grossAmount: 4813.04
    },
    // Oct 2026 non-EU (AE) import of services
    {
      invoiceNumber: '98/10/2026',
      issueDate: '2026-10-05',
      saleDate: '2026-10-05',
      sellerName: 'Advisory F.Z.C.',
      sellerAddress: 'Dubai Silicon Oasis, UAE',
      sellerNip: '',
      netAmount: 367.46,
      vatAmount: 0,
      grossAmount: 367.46
    }
  ];

  const res = generateJpkV7mXml({ monthStr: '2026-10', invoices: sales, expenses, settings: completeJdg, strict: true });
  assert.equal(res.isBlocked, false);
  assert.match(res.xml, /<OsobaFizyczna>/);
  assert.match(res.xml, /<etd:DataUrodzenia>1990-01-01<\/etd:DataUrodzenia>/);
  assert.match(res.xml, /<KodKrajuNadaniaTIN>AE<\/KodKrajuNadaniaTIN>/);
  assert.match(res.xml, /<NrKontrahenta>BRAK<\/NrKontrahenta>/);
  assert.match(res.xml, /<K_27>367\.46<\/K_27>/);
  assert.match(res.xml, /<K_28>84\.52<\/K_28>/);
  assert.match(res.xml, /<K_42>367\.46<\/K_42>/);
  assert.match(res.xml, /<K_43>84\.52<\/K_43>/);
  assert.match(res.xml, /<P_39>900<\/P_39>/);
  assert.match(res.xml, /<P_48>985<\/P_48>/);
  assert.match(res.xml, /<P_51>0<\/P_51>/);
  assert.match(res.xml, /<P_53>720<\/P_53>/);
  assert.match(res.xml, /<P_62>720<\/P_62>/);
  assertValidXsd(res.xml, 'jpk_v7m3.xsd');

  // 3. Official 2-page JPK_V7M(3) PDF generation
  const jpkPdf = await generateJpkV7mPdf({ jpkResult: res, settings: completeJdg, generatedAt: '2026-11-26' });
  assert.equal(jpkPdf.doc.getNumberOfPages(), 2);
  assert.equal(jpkPdf.filename, 'JPK_V7M_2026_10_5250001009.pdf');
  const jpkBytes = new Uint8Array(jpkPdf.arrayBuffer());
  assert.equal(new TextDecoder('ascii').decode(jpkBytes.subarray(0, 5)), '%PDF-');
  assert.ok(jpkBytes.length > 10000);

  // 4. Official 4-page ZUS DRA PDF generation
  const zusPdf = await generateZusDraPdf({
    year: 2026,
    month: 10,
    settings: completeJdg,
    zusBreakdown: {
      scheme: 'preferential',
      social: { base: 1441.80, pension: 281.44, disability: 115.34, sickness: 0, accident: 24.08, fp_fs: 0, total: 420.86 },
      health: 432.54,
      total: 853.40
    },
    prevMonthIncome: 0,
    ytdRevenue: 0,
    filledDate: '2026-11-12'
  });
  assert.equal(zusPdf.doc.getNumberOfPages(), 4);
  assert.equal(zusPdf.filename, 'ZUS_DRA_10_2026_5250001009.pdf');
  const zusBytes = new Uint8Array(zusPdf.arrayBuffer());
  assert.equal(new TextDecoder('ascii').decode(zusBytes.subarray(0, 5)), '%PDF-');
  assert.ok(zusBytes.length > 15000);
});
