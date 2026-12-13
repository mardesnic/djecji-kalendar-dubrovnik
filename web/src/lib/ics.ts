import type { PublicEvent } from '../../../shared/types';
import { addDays } from '../../../shared/dates';

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (m) => `\\${m}`);
const d8 = (d: string) => d.replace(/-/g, '');
const t6 = (t: string) => `${t.replace(':', '')}00`;

/** Build a single-event .ics (floating local time in Europe/Zagreb). */
export function toIcs(e: PublicEvent): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dječji kalendar Dubrovnik//HR', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT'];
  lines.push(`UID:${e.id}@djecji-kalendar-dubrovnik`);
  lines.push(`DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`);
  if (e.startTime) {
    lines.push(`DTSTART;TZID=Europe/Zagreb:${d8(e.startDate)}T${t6(e.startTime)}`);
    if (e.endTime) lines.push(`DTEND;TZID=Europe/Zagreb:${d8(e.endDate ?? e.startDate)}T${t6(e.endTime)}`);
  } else {
    lines.push(`DTSTART;VALUE=DATE:${d8(e.startDate)}`);
    lines.push(`DTEND;VALUE=DATE:${d8(addDays(e.endDate ?? e.startDate, 1))}`);
  }
  lines.push(`SUMMARY:${esc(e.title)}`);
  if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
  const src = e.sources[0]?.url;
  lines.push(`DESCRIPTION:${esc([e.description ?? '', src ? `Izvor: ${src}` : ''].filter(Boolean).join('\n\n'))}`);
  if (src) lines.push(`URL:${src}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n');
}

export function downloadIcs(e: PublicEvent) {
  const blob = new Blob([toIcs(e)], { type: 'text/calendar;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${e.title.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40)}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
