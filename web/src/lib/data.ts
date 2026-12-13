import { useEffect, useState } from 'preact/hooks';
import type { PublicEvent, SourceStatus } from '../../../shared/types';
import { todayZagreb, zagrebParts } from '../../../shared/dates';
import type { Settings } from './store';

export interface EventsPayload {
  events: PublicEvent[];
  lastUpdated: string | null;
  generatedAt?: string;
  offline?: boolean;
}

const CACHE_KEY = 'djk:events:v1';

export function useEvents() {
  const [data, setData] = useState<EventsPayload | null>(() => {
    try {
      const c = localStorage.getItem(CACHE_KEY);
      return c ? { ...JSON.parse(c), offline: false } : null; // shown instantly; flagged offline only if the fetch fails
    } catch {
      return null;
    }
  });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    fetch('/api/events')
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const d = (await r.json()) as EventsPayload;
        if (!alive) return;
        if (r.headers.get('x-djk-offline')) {
          setData({ ...d, offline: true });
          return;
        }
        if (d.offline) {
          // service worker had nothing cached: an error, not an empty calendar
          setData((prev) => (prev ? { ...prev, offline: true } : prev));
          if (!localStorage.getItem(CACHE_KEY)) setError('Niste povezani s internetom.');
          return;
        }
        setData({ ...d, offline: false });
        setError(null);
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify({ events: d.events, lastUpdated: d.lastUpdated, generatedAt: d.generatedAt }));
        } catch {
          /* quota */
        }
      })
      .catch((e) => {
        if (!alive) return;
        setError(navigator.onLine ? `Ne mogu dohvatiti događanja (${e.message}).` : 'Niste povezani s internetom.');
        setData((prev) => (prev ? { ...prev, offline: true } : prev));
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  return { data, error, loading };
}

export function useSources() {
  const [sources, setSources] = useState<SourceStatus[] | null>(null);
  useEffect(() => {
    fetch('/api/sources')
      .then((r) => r.json())
      .then((d) => setSources(d.sources ?? []))
      .catch(() => setSources([]));
  }, []);
  return sources;
}

/** 'sve' is the home list; 'spremljeno' is the saved list behind the heart in the header. */
export type SectionId = 'sve' | 'spremljeno';

export const lastDay = (e: PublicEvent) => e.endDate ?? e.startDate;
export const occursOn = (e: PublicEvent, d: string) => e.startDate <= d && lastDay(e) >= d;

export interface Filters {
  section: SectionId;
  q: string;
  categories: string[];
  day: string | null; // calendar selection
}

export const EMPTY_FILTERS: Filters = { section: 'sve', q: '', categories: [], day: null };

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Already over today: past its end time, or (with no end time) more than 3 h after a same-day start. */
export function endedToday(e: PublicEvent, today: string, nowTime: string): boolean {
  if (lastDay(e) !== today) return false;
  if (e.endTime) return toMin(nowTime) > toMin(e.endTime);
  if (e.startDate === today && e.startTime) return toMin(nowTime) > toMin(e.startTime) + 180;
  return false;
}

export function applyFilters(events: PublicEvent[], f: Filters, s: Settings, today = todayZagreb(), nowTime: string | null = today === todayZagreb() ? zagrebParts().time : null): PublicEvent[] {
  const words = fold(f.q.trim()).split(/\s+/).filter(Boolean);
  return events.filter((e) => {
    if (lastDay(e) < today) return false;
    if (nowTime && f.section !== 'spremljeno' && endedToday(e, today, nowTime)) return false;
    if (f.categories.length && !e.categories.some((c) => f.categories.includes(c))) return false;
    if (f.day && !occursOn(e, f.day)) return false;
    if (words.length) {
      const hay = fold(`${e.title} ${e.description ?? ''} ${e.location ?? ''} ${e.organizer ?? ''}`);
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return f.section !== 'spremljeno' || s.favorites.includes(e.id);
  });
}

/** Group by the day the event is (next) on; long-running ones sit under today. */
export function groupByDay(events: PublicEvent[], today = todayZagreb()): [string, PublicEvent[]][] {
  const m = new Map<string, PublicEvent[]>();
  for (const e of events) {
    const d = e.startDate < today ? today : e.startDate;
    if (!m.has(d)) m.set(d, []);
    m.get(d)!.push(e);
  }
  return [...m.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([d, list]) => [d, list.sort((a, b) => (a.startTime ?? '99').localeCompare(b.startTime ?? '99'))]);
}
