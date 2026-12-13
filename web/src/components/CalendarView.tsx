import { useMemo, useState } from 'preact/hooks';
import type { PublicEvent } from '../../../shared/types';
import { addDays, MONTHS_HR_NOM, todayZagreb, weekdayIndex, WEEKDAYS_HR_SHORT } from '../../../shared/dates';
import { lastDay } from '../lib/data';
import { capitalize } from '../lib/format';
import { ChevronLeft, ChevronRight } from './icons';

/** Month grid; dots show how many events fall on a day. Tapping a day filters the list below. */
export function CalendarView({ events, day, onDay }: { events: PublicEvent[]; day: string | null; onDay: (d: string | null) => void }) {
  const today = todayZagreb();
  const [month, setMonth] = useState((day ?? today).slice(0, 7));
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of events) {
      // spread short multi-day events (≤ 14 days) over their days
      const end = lastDay(e);
      let d = e.startDate < today ? today : e.startDate;
      for (let i = 0; d <= end && i < 14; i++, d = addDays(d, 1)) m.set(d, (m.get(d) ?? 0) + 1);
    }
    return m;
  }, [events]);

  const first = `${month}-01`;
  const lead = weekdayIndex(first);
  const [y, mo] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => addDays(first, i))];
  while (cells.length % 7) cells.push(null);
  const shift = (n: number) => {
    const d = new Date(Date.UTC(y, mo - 1 + n, 1));
    setMonth(d.toISOString().slice(0, 7));
  };

  return (
    <section class="calendar" aria-label="Kalendar">
      <div class="cal-head">
        <button class="icon-btn" onClick={() => shift(-1)} aria-label="Prethodni mjesec" disabled={month <= today.slice(0, 7)}>
          <ChevronLeft />
        </button>
        <strong>
          {capitalize(MONTHS_HR_NOM[mo - 1])} {y}
        </strong>
        <button class="icon-btn" onClick={() => shift(1)} aria-label="Sljedeći mjesec">
          <ChevronRight />
        </button>
      </div>
      <div class="cal-grid">
        {WEEKDAYS_HR_SHORT.map((w) => (
          <span class="cal-wd">{w}</span>
        ))}
        {cells.map((d) => {
          if (!d) return <span class="cal-cell empty" />;
          const n = counts.get(d) ?? 0;
          const past = d < today;
          return (
            <button
              class={`cal-cell ${d === today ? 'today' : ''} ${d === day ? 'sel' : ''} ${n ? 'has' : ''} ${past ? 'past' : ''}`}
              disabled={past || !n}
              onClick={() => onDay(d === day ? null : d)}
              aria-label={`${Number(d.slice(8))}. – ${n} događanja`}
            >
              <span class="cal-num">{Number(d.slice(8))}</span>
              {n > 0 && <span class="cal-dots">{n > 3 ? <b>{n}</b> : '•'.repeat(n)}</span>}
            </button>
          );
        })}
      </div>
      {day && (
        <button class="link-btn" onClick={() => onDay(null)}>
          Prikaži sve dane
        </button>
      )}
    </section>
  );
}
