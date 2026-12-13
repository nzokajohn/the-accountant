// Shared money format (UI_GUIDELINES §3): 1 234,56 zł; non-numbers show as 0,00 zł.
const PLN = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' });

export const formatPLN = (val) => {
  const num = Number(val);
  return PLN.format(Number.isFinite(num) ? num : 0);
};
