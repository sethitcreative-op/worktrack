/**
 * Safe CSV cell formatter that prevents formula injection (OWASP CSV Injection)
 * and properly escapes quotes, commas, newlines, and null/undefined values.
 */
const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function csvCell(value) {
  if (value === null || value === undefined) return '""';
  let str = String(value);
  if (FORMULA_PREFIX_RE.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function toCsvRow(values) {
  return values.map(csvCell).join(',');
}
