// Polish statutory public holidays & business-day deadline shifting (Ordynacja podatkowa Art. 12 § 5)
// When a tax deadline (20th ZUS/PIT, 25th VAT) falls on a Saturday, Sunday, or public holiday,
// it shifts to the next working business day.

function getEasterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3=March, 4=April
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

function addDaysUtc(date, days) {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function toYmdUtc(date) {
  return date.toISOString().slice(0, 10);
}

export function getPolishHolidays(year) {
  const y = Number(year);
  const fixed = [
    `${y}-01-01`, // Nowy Rok
    `${y}-01-06`, // Trzech Króli
    `${y}-05-01`, // Święto Pracy
    `${y}-05-03`, // Konstytucji 3 Maja
    `${y}-08-15`, // Wniebowzięcie NMP
    `${y}-11-01`, // Wszystkich Świętych
    `${y}-11-11`, // Święto Niepodległości
    `${y}-12-25`, // Boże Narodzenie 1
    `${y}-12-26`  // Boże Narodzenie 2
  ];
  if (y >= 2025) {
    fixed.push(`${y}-12-24`); // Wigilia Bożego Narodzenia (ustawowo wolna od 2025 r.)
  }
  const easter = getEasterSunday(y);
  const easterMonday = toYmdUtc(addDaysUtc(easter, 1));
  const pentecost = toYmdUtc(addDaysUtc(easter, 49));
  const corpusChristi = toYmdUtc(addDaysUtc(easter, 60));
  return new Set([...fixed, toYmdUtc(easter), easterMonday, pentecost, corpusChristi]);
}

export function isPolishBusinessDay(ymd) {
  const [y, m, d] = String(ymd).split('-').map(Number);
  if (!y || !m || !d) return true;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !getPolishHolidays(y).has(toYmdUtc(dt));
}

export function shiftPolishDeadlineToBusinessDay(ymd) {
  const [y, m, d] = String(ymd).split('-').map(Number);
  if (!y || !m || !d) return ymd;
  let dt = new Date(Date.UTC(y, m - 1, d));
  for (let i = 0; i < 10; i++) {
    const cur = toYmdUtc(dt);
    if (isPolishBusinessDay(cur)) return cur;
    dt = addDaysUtc(dt, 1);
  }
  return toYmdUtc(dt);
}
