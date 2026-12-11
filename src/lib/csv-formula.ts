/**
 * Defense in depth for CSV intended to be opened as spreadsheet data.
 * CSV has no cell types: even an apostrophe is not a universal safety boundary,
 * and spreadsheet save/reopen or locale-specific behavior can remove it.
 * Consumers should treat exports from untrusted sources with caution.
 */
export function needsCsvFormulaPrefix(value: string): boolean {
  // Leading controls can themselves be interpreted by spreadsheet software.
  if (/^[^\S\t\r\n]*[\t\r\n]/u.test(value)) return true;
  // Do not exempt signed numbers: some consumers can interpret a minus or
  // plus as a formula, and names/phone numbers are untrusted text too.
  return /^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(value);
}
