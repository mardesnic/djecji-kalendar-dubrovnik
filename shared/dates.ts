// Date helpers that work identically in Node, Workers and browsers.
// All "local" values are Europe/Zagreb.

export const TZ = 'Europe/Zagreb';

/** Local parts of an instant in Europe/Zagreb. */
export function zagrebParts(d: Date = new Date()) {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    time: `${p.hour}:${p.minute}`,
    hour: Number(p.hour),
    weekday: p.weekday as string, // Mon, Tue, ...
  };
}

export const todayZagreb = () => zagrebParts().date;

/** Convert an ISO string with offset (e.g. 2026-12-14T16:00:00+00:00) to local date/time. */
export function isoToLocal(iso: string): { date: string; time: string | null } | null {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.exec(iso);
  if (dateOnly) return { date: iso, time: null };
  // No offset → already local wall-clock time.
  const naive = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2})?$/.exec(iso);
  if (naive) return { date: naive[1], time: naive[2] };
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const p = zagrebParts(d);
  return { date: p.date, time: p.time };
}

/** Add days to a YYYY-MM-DD date (calendar arithmetic, TZ-independent). */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

/** 0 = Monday ... 6 = Sunday */
export function weekdayIndex(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

export function isValidDate(s: string | null | undefined): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export function isValidTime(s: string | null | undefined): s is string {
  if (!s) return false;
  const m = /^(\d{2}):(\d{2})$/.exec(s);
  return !!m && Number(m[1]) < 24 && Number(m[2]) < 60;
}

/** ISO week key, e.g. "2026-W51" (for weekly digest dedupe). */
export function isoWeekKey(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  const day = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((t.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export const MONTHS_HR = [
  'siječnja', 'veljače', 'ožujka', 'travnja', 'svibnja', 'lipnja',
  'srpnja', 'kolovoza', 'rujna', 'listopada', 'studenoga', 'prosinca',
];
export const MONTHS_HR_NOM = [
  'siječanj', 'veljača', 'ožujak', 'travanj', 'svibanj', 'lipanj',
  'srpanj', 'kolovoz', 'rujan', 'listopad', 'studeni', 'prosinac',
];
export const WEEKDAYS_HR = ['ponedjeljak', 'utorak', 'srijeda', 'četvrtak', 'petak', 'subota', 'nedjelja'];
export const WEEKDAYS_HR_SHORT = ['pon', 'uto', 'sri', 'čet', 'pet', 'sub', 'ned'];

/** "subota, 19. prosinca" */
export function formatDayHr(date: string): string {
  const [, m, d] = date.split('-').map(Number);
  return `${WEEKDAYS_HR[weekdayIndex(date)]}, ${d}. ${MONTHS_HR[m - 1]}`;
}
