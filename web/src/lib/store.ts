// Tiny persistent store (localStorage). Everything personal stays in the browser.
import { useEffect, useState } from 'preact/hooks';
import type { CategoryId, NotifyPrefs } from '../../../shared/types';

export interface Settings {
  favorites: string[];
  view: 'list' | 'calendar';
  notify: NotifyPrefs & { enabled: boolean };
  seenIntro: boolean;
}

const DEFAULTS: Settings = {
  favorites: [],
  view: 'list',
  notify: { enabled: false, frequency: 'weekly', categories: [] },
  seenIntro: false,
};

const KEY = 'dzm:settings:v1';
let state: Settings = load();
const listeners = new Set<(s: Settings) => void>();

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw);
      const { kidsAges: _a, includeUnknownAge: _b, ...rest } = s; // dropped settings from older versions
      const { skipIfNothingNew: _c, favoriteChanges: _d, ageGroups: _e, ...notify } = s.notify ?? {};
      return { ...DEFAULTS, ...rest, notify: { ...DEFAULTS.notify, ...notify } };
    }
  } catch {
    /* private mode etc. */
  }
  return structuredClone(DEFAULTS);
}

export function getSettings() {
  return state;
}

export function update(patch: Partial<Settings> | ((s: Settings) => Partial<Settings>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l(state));
}

export function useSettings(): Settings {
  const [s, set] = useState(state);
  useEffect(() => {
    listeners.add(set);
    return () => void listeners.delete(set);
  }, []);
  return s;
}

export const toggleIn = <T,>(arr: T[], v: T): T[] => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

export function toggleFavorite(id: string) {
  update((s) => ({ favorites: toggleIn(s.favorites, id) }));
}

export type { CategoryId };
