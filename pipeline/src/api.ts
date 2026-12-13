// Client for the Worker's token-protected API (used by the GitHub Actions jobs and local runs).
const BASE = (process.env.API_BASE ?? 'http://localhost:8787').replace(/\/$/, '');
const TOKEN = process.env.ADMIN_TOKEN ?? '';

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  if (!TOKEN) throw new Error('ADMIN_TOKEN nije postavljen');
  const res = await fetch(`${BASE}/api/admin/${path}`, {
    method: init.method ?? 'GET',
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const txt = await res.text();
  if (!res.ok) throw new Error(`API ${path} → ${res.status}: ${txt.slice(0, 300)}`);
  return JSON.parse(txt) as T;
}

import { kindsOrLegacy } from '../../shared/types';
import { normalizeCategories } from '../../shared/taxonomy';
import type { Sub } from './push';
import type { State } from './merge';


export async function fetchState(): Promise<State> {
  const s = await api<{ events: State['events']; items: (Omit<State['items'][number], 'data'> & { data: string })[] }>('state');
  return { events: s.events, items: s.items.map((i) => ({ ...i, data: JSON.parse(i.data) })) };
}

/** All subscriptions, paged so the Worker never handles thousands of rows in one request. */
export async function fetchSubscriptions(): Promise<Sub[]> {
  const out: Sub[] = [];
  let after = '';
  for (let i = 0; i < 1000; i++) {
    const page = await api<{ next: string | null; subscriptions: (Omit<Sub, 'prefs'> & { prefs: string })[] }>(
      `subscriptions?limit=500&after=${encodeURIComponent(after)}`,
    );
    out.push(
      ...page.subscriptions.map((s) => {
        const p = JSON.parse(s.prefs);
        return { ...s, prefs: { categories: normalizeCategories(p.categories), favorites: p.favorites ?? [], kinds: kindsOrLegacy(p) } };
      }),
    );
    if (!page.next) break;
    after = page.next;
  }
  return out;
}
