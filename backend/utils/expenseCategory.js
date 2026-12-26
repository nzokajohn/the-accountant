/**
 * Sets the category the user chose for a cost document and marks it as a manual choice,
 * so automatic categorisation and KSeF re-sync leave it alone (also when the choice is "Other").
 * Returns true when a document was changed. Sales documents are never touched.
 */
export function setExpenseCategory(docs, filename, category) {
  let changed = false;
  for (const d of Array.isArray(docs) ? docs : []) {
    if (d?.filename !== filename || d.category === 'Buyer Invoice') continue;
    d.expense_category = category;
    d.category = category;
    d.categoryManual = true;
    changed = true;
  }
  return changed;
}
