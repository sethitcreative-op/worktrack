/**
 * Centralized America/New_York (ET) timezone helpers to keep frontend dates
 * consistent with the PHP/MySQL backend regardless of the user's browser timezone.
 */
export const WORKTRACK_TZ = 'America/New_York';

export function getETDateStr(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: WORKTRACK_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

export function getETYearMonth(date = new Date()) {
  return getETDateStr(date).slice(0, 7);
}

export function getETHour(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: WORKTRACK_TZ,
    hour12: false,
    hour: '2-digit',
  }).formatToParts(date);
  const hr = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  return hr === 24 ? 0 : hr;
}

export function parseISODateSafe(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return new Date(year, month - 1, day, 12, 0, 0);
}
