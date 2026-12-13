import type { PublicEvent } from '../../../shared/types';
import { addDays, formatDayHr, MONTHS_HR, todayZagreb, weekdayIndex, WEEKDAYS_HR } from '../../../shared/dates';

export function dayLabel(date: string, today = todayZagreb()): string {
  if (date === today) return `Danas · ${formatDayHr(date)}`;
  if (date === addDays(today, 1)) return `Sutra · ${formatDayHr(date)}`;
  return capitalize(formatDayHr(date));
}

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function shortDate(date: string): string {
  const [, m, d] = date.split('-').map(Number);
  return `${d}. ${MONTHS_HR[m - 1]}`;
}

export function dateRange(e: PublicEvent): string {
  const start = `${capitalize(WEEKDAYS_HR[weekdayIndex(e.startDate)])}, ${shortDate(e.startDate)}`;
  if (e.endDate && e.endDate !== e.startDate) return `${shortDate(e.startDate)} – ${shortDate(e.endDate)}`;
  return start;
}

export function timeRange(e: PublicEvent): string | null {
  if (!e.startTime) return null;
  return e.endTime ? `${e.startTime}–${e.endTime}` : e.startTime;
}

export function priceLabel(e: PublicEvent): string {
  if (e.isFree === true) return 'Besplatno';
  if (e.priceText) return e.priceText;
  return 'Cijena nije navedena';
}

export function ageLabelFor(e: PublicEvent): string {
  if (e.ageText) return e.ageText;
  if (e.ageGroups.includes('sve')) return 'Sve dobi';
  return 'Dob nije navedena';
}

export function relativeTime(iso: string | null): string {
  if (!iso) return 'nepoznato';
  const diff = (Date.now() - Date.parse(iso)) / 60000;
  if (diff < 2) return 'upravo';
  if (diff < 60) return `prije ${Math.round(diff)} min`;
  if (diff < 60 * 24) return `prije ${Math.round(diff / 60)} h`;
  const days = Math.round(diff / 1440);
  return days === 1 ? 'jučer' : `prije ${days} dana`;
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
