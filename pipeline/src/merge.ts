// Pure merge step: (current DB state + this run's adapter results) → changeset.
// - links each source item to a canonical event (existing link, else duplicate match, else new)
// - resolves fields by source priority (organizer's own site wins), never across a time mismatch
// - detects reschedules / cancellations / items removed from their source
import { createHash } from 'node:crypto';
import type { StoredEvent, EventStatus, RawEvent, SourceRef, UnconfirmedField } from '../../shared/types';
import { classify, isKolenda, PUBLISH_THRESHOLD, REVIEW_THRESHOLD, type Classified } from './classify';
import { fold, truncate } from './text';
import type { Adapter, AdapterResult } from './adapters/types';

export interface NormalizedItem {
  raw: Omit<RawEvent, 'classifyContext'>;
  cls: Classified;
  priority: number;
  aggregator: boolean;
  sourceName: string;
}

export interface ItemRecord {
  key: string;
  sourceId: string;
  eventId: string;
  url: string;
  data: NormalizedItem;
  hash: string;
  firstSeenAt: string;
  lastSeenAt: string;
  missingSince: string | null;
}

export interface ChangeRecord {
  eventId: string;
  kind: 'created' | 'rescheduled' | 'cancelled' | 'removed' | 'updated';
  details: Record<string, unknown>;
}

export interface State {
  events: StoredEvent[];
  items: ItemRecord[];
}

export interface AdapterOutcome {
  adapter: Pick<Adapter, 'id' | 'name' | 'priority' | 'kidsPrior' | 'aggregator'>;
  ok: boolean;
  result?: AdapterResult;
}

export interface Changeset {
  events: (StoredEvent & { expectedRev: number | null })[];
  items: ItemRecord[];
  changes: ChangeRecord[];
  stats: Record<string, { found: number; kept: number; review: number; dropped: number; closed: number }>;
  /** events confirmed present at a source in this run (bulk-update last_checked_at) */
  checked: string[];
}

const ACRONYMS = new Set(['ZTK', 'OŠ', 'STEM', 'TUP', 'DJ', 'AI', 'HNK', 'KMD', 'DKD', 'CDMO', 'UNESCO', 'LEGO', 'DIY', 'IT', 'PS']);
/** "BLAGDANSKE PRIČAONICE" → "Blagdanske pričaonice"; short all-caps words (ZTK, OŠ, STEM) are kept. */
export function tidyTitle(t: string): string {
  const letters = t.replace(/[^A-Za-zČĆŽŠĐčćžšđ]/g, '');
  const upper = letters.replace(/[^A-ZČĆŽŠĐ]/g, '').length;
  if (letters.length < 6 || upper / letters.length < 0.7) return t;
  const words = t.split(/(\s+)/).map((w, i) => {
    const core = w.replace(/[^A-Za-zČĆŽŠĐčćžšđ]/g, '');
    if (ACRONYMS.has(core) && i > 0) return w;
    return w.toLowerCase();
  });
  const out = words.join('');
  return out.replace(/^([^A-Za-zČĆŽŠĐčćžšđ]*)(.)/, (_, p, c) => p + c.toUpperCase()).replace(/([:.!?]\s+["“„]?)(\p{Ll})/gu, (_, p, c) => p + c.toUpperCase());
}

const dayDiff = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 86_400_000;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

const STOP = new Set(
  'i u na za od do s sa se je su a o te ili the and of in radionica radionice radionicu prigodna prigodne bozicna bozicne bozicni blagdanska kreativna advent adventska adventski program dubrovnik dubrovniku dubrovnika grada ciklus ztk tup tip top'.split(' '),
);
/** Crude Croatian stemming: ijekavian variants (svijetleće/svjetleće) and inflection endings. */
const stem = (w: string) => w.replace(/ije/g, 'je').slice(0, 5);
export function titleTokens(s: string): Set<string> {
  return new Set(fold(s).split(' ').filter((w) => w.length > 1 && !STOP.has(w)).map(stem));
}

/** Overlap coefficient — robust when one source prefixes the organiser name to the title. */
export function titleSimilarity(a: string, b: string): number {
  if (fold(a) === fold(b)) return 1;
  const A = titleTokens(a);
  const B = titleTokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  if (inter < Math.min(2, A.size, B.size)) return 0;
  return inter / Math.min(A.size, B.size);
}

const VENUE_ALIASES: [RegExp, string][] = [
  [/cent[a-z]* za djecu|cdmo|\btup\b|tip top tup/, 'cdmo'],
  [/uvala lapad|esperanza|pozornica pored fontane/, 'uvala-lapad'],
  [/mokosic|presvetog spasitelja/, 'mokosica'],
  [/kino sloboda|dvorana sloboda/, 'kino-sloboda'],
  [/lapad/, 'lapad'],
  [/gruz/, 'gruz'],
  [/mokosic/, 'mokosica'],
  [/lovrjenac/, 'lovrjenac'],
  [/kazaliste marina drzica|kmd/, 'kmd'],
];
export function venueKey(loc: string | null | undefined): string | null {
  if (!loc) return null;
  const f = fold(loc);
  return VENUE_ALIASES.find(([re]) => re.test(f))?.[1] ?? f;
}

type Candidate = { id: string; title: string; description?: string | null; startDate: string; startTime: string | null; location: string | null };

/** Share of `a`'s title tokens found anywhere in `b`'s title + description. */
function containment(a: string, bText: string): number {
  const A = titleTokens(a);
  const B = titleTokens(bText);
  if (A.size < 2) return 0;
  let n = 0;
  for (const w of A) if (B.has(w)) n++;
  return n / A.size;
}

/** 0 = not a duplicate; higher = better match (used to pick the best candidate, not the first). */
function matchScore(a: NormalizedItem['raw'], b: Candidate): number {
  if (!isDuplicate(a, b)) return 0;
  const sameVenue = !!venueKey(a.location) && venueKey(a.location) === venueKey(b.location);
  const sameTime = !!a.startTime && a.startTime === b.startTime;
  return titleSimilarity(a.title, b.title) * 2 + (sameVenue ? 0.5 : 0) + (sameTime ? 0.5 : 0) +
    0.25 * Math.max(containment(a.title, `${b.title} ${b.description ?? ''}`), containment(b.title, `${a.title} ${a.description ?? ''}`));
}

function isDuplicate(a: NormalizedItem['raw'], b: Candidate): boolean {
  if (a.startDate !== b.startDate) return false;
  // Never merge across a time mismatch; one missing time is OK.
  if (a.startTime && b.startTime && a.startTime !== b.startTime) return false;
  const sim = titleSimilarity(a.title, b.title);
  const va = venueKey(a.location);
  const vb = venueKey(b.location);
  const sameVenue = !!va && va === vb;
  if (sim >= 0.75 || (sim >= 0.5 && sameVenue)) return true;
  // Same slot and venue, one source names the workshop leader, the other the workshop.
  if (sameVenue && a.startTime && b.startTime) {
    // a purely generic title ("Prigodna kreativna radionica") in the exact same slot and venue
    if (!titleTokens(a.title).size || !titleTokens(b.title).size) return true;
    return containment(a.title, `${b.title} ${b.description ?? ''}`) >= 0.6 || containment(b.title, `${a.title} ${a.description ?? ''}`) >= 0.6;
  }
  return false;
}

const FIELDS = [
  'title', 'description', 'startDate', 'startTime', 'endDate', 'endTime', 'location', 'organizer',
  'priceText', 'isFree', 'ageText', 'registrationText',
] as const;

export function merge(state: State, outcomes: AdapterOutcome[], now: string, today: string): Changeset {
  const events = new Map(state.events.map((e) => [e.id, structuredClone(e)]));
  const before = new Map(state.events.map((e) => [e.id, e]));
  const items = new Map(state.items.map((i) => [i.key, structuredClone(i)]));
  const touchedEvents = new Set<string>();
  const newStubs = new Map<string, Candidate>();
  const touchedItems = new Set<string>();
  const changes: ChangeRecord[] = [];
  const stats: Changeset['stats'] = {};


  // Organizers' own sources first, aggregators last (conflict detection depends on it).
  const ordered = [...outcomes].sort((a, b) => b.adapter.priority - a.adapter.priority);
  for (const o of ordered) {
    if (!o.ok || !o.result) continue;
    const st = (stats[o.adapter.id] = { found: o.result.events.length, kept: 0, review: 0, dropped: 0, closed: 0 });
    const seen = new Set<string>();

    for (const raw of o.result.events) {
      const key = `${o.adapter.id}:${raw.externalId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (raw.closed) {
        st.closed++;
        continue;
      }
      const cls = classify(raw, { kidsPrior: o.adapter.kidsPrior, aggregator: o.adapter.aggregator });
      const existing = items.get(key);
      const { classifyContext: _c, ...rawClean } = raw;
      // The older items may have left the listing since, so what was replaced is remembered.
      const replaces = [...new Set([...(existing?.data.raw.replaces ?? []), ...(raw.replaces ?? [])])];
      if (replaces.length) rawClean.replaces = replaces;
      const replaced = replaces.map((id) => items.get(`${o.adapter.id}:${id}`)).filter((i): i is ItemRecord => !!i);
      for (const old of replaced) {
        if (old.missingSince) continue;
        old.missingSince = now;
        touchedItems.add(old.key);
        touchedEvents.add(old.eventId);
      }
      // Implausible start time (e.g. 05:00) but the source's own text states the hours → use the text, keep it flagged.
      if (cls.unconfirmed.includes('time') && rawClean.description) {
        const tm = /od\s*(\d{1,2})(?:[:.](\d{2}))?\s*(?:h|sati)?\s*do\s*(\d{1,2})(?:[:.](\d{2}))?\s*(?:h|sati)/i.exec(rawClean.description);
        if (tm && Number(tm[1]) >= 7 && Number(tm[1]) <= 22 && Number(tm[3]) > Number(tm[1])) {
          rawClean.startTime = `${tm[1].padStart(2, '0')}:${tm[2] ?? '00'}`;
          rawClean.endTime = `${tm[3].padStart(2, '0')}:${tm[4] ?? '00'}`;
        }
      }
      const data: NormalizedItem = {
        raw: { ...rawClean, title: tidyTitle(rawClean.title), description: rawClean.description ? truncate(rawClean.description, 1500) : null },
        cls,
        priority: o.adapter.priority,
        aggregator: !!o.adapter.aggregator,
        sourceName: o.adapter.name,
      };

      let eventId: string | undefined;
      if (existing) {
        eventId = existing.eventId;
      } else {
        const candidates = [
          ...events.values(),
          ...newStubs.values(),
        ];
        let best: { id: string; score: number } | undefined;
        for (const e of candidates) {
          // don't merge two different items from the same source
          if ([...items.values()].some((i) => i.eventId === e.id && i.sourceId === o.adapter.id && !i.missingSince)) continue;
          const sc = matchScore(data.raw, e);
          if (sc > 0 && (!best || sc > best.score)) best = { id: e.id, score: sc };
        }
        // A moved event keeps its identity (and the users who saved it), unless another source still lists the old date.
        eventId = best?.id ?? replaced.find((old) => [...items.values()].every((i) => i.eventId !== old.eventId || i.missingSince))?.eventId;
      }
      // Weak items are kept only as corroboration of an event we already track.
      if (cls.kidsScore < REVIEW_THRESHOLD && !eventId) {
        st.dropped++;
        continue;
      }
      cls.kidsScore >= PUBLISH_THRESHOLD ? st.kept++ : st.review++;
      // An aggregator item that looks like a higher-priority source's event but on another date/time
      // is a conflict: don't publish it as a separate event.
      if (raw.needsReview) data.cls.kidsScore = Math.min(data.cls.kidsScore, PUBLISH_THRESHOLD - 0.1);
      const ownEvent = eventId;
      const aggregatorOnly =
        !ownEvent || [...items.values()].every((i) => i.eventId !== ownEvent || i.data.aggregator);
      if (o.adapter.aggregator && aggregatorOnly) {
        const titlesOf = (id: string, fallback: string) => [
          fallback,
          ...[...items.values()].filter((i) => i.eventId === id).map((i) => i.data.raw.title),
        ];
        const conflict = [...events.values(), ...newStubs.values()].some(
          (e) =>
            e.id !== ownEvent &&
            // Several places hold their own kolenda on the same days, under near-identical titles.
            !(isKolenda(data.raw.title) && isKolenda(e.title) && data.raw.location && e.location && venueKey(data.raw.location) !== venueKey(e.location)) &&
            titlesOf(e.id, e.title).some((t) => titleSimilarity(data.raw.title, t) >= 0.75) &&
            Math.abs(dayDiff(e.startDate, data.raw.startDate)) <= 3 &&
            // only a non-aggregator source can contradict an aggregator
            [...items.values()].some((i) => i.eventId === e.id && !i.data.aggregator),
        );
        if (conflict) {
          data.cls.unconfirmed = [...new Set([...data.cls.unconfirmed, 'date' as const])];
          data.cls.kidsScore = Math.min(data.cls.kidsScore, PUBLISH_THRESHOLD - 0.1);
        }
      }
      if (!eventId) {
        eventId = `e_${sha(key).slice(0, 12)}`;
        newStubs.set(eventId, { id: eventId, title: data.raw.title, description: data.raw.description, startDate: data.raw.startDate, startTime: data.raw.startTime ?? null, location: data.raw.location ?? null });
      }
      const hash = sha(stableStringify(data)).slice(0, 16);

      items.set(key, {
        key,
        sourceId: o.adapter.id,
        eventId,
        url: raw.url,
        data,
        hash,
        firstSeenAt: existing?.firstSeenAt ?? now,
        lastSeenAt: now,
        missingSince: null,
      });
      touchedItems.add(key);
      touchedEvents.add(eventId);
    }

    // Items inside the covered window that the source no longer lists. An empty result is more
    // likely a blocked or broken response than a source that cancelled everything, so it removes nothing.
    const cov = o.result.coverage;
    if (cov && o.result.events.length) {
      for (const it of items.values()) {
        if (it.sourceId !== o.adapter.id || seen.has(it.key) || it.missingSince) continue;
        const d = it.data.raw.startDate;
        if (d >= today && d >= cov.from && d <= cov.to) {
          it.missingSince = now;
          touchedItems.add(it.key);
          touchedEvents.add(it.eventId);
        }
      }
    }
  }

  // Resolve every touched event from all its linked items.
  for (const eventId of touchedEvents) {
    const linked = [...items.values()].filter((i) => i.eventId === eventId);
    const prev = events.get(eventId);
    if (!linked.length && prev) continue;
    const next = resolveEvent(eventId, prev, linked, now);
    events.set(eventId, next);

    // change log
    const old = before.get(eventId);
    if (!old) {
      changes.push({ eventId, kind: 'created', details: { sources: next.sources.map((s) => s.sourceId) } });
    } else {
      if (old.startDate !== next.startDate || (old.startTime && next.startTime && old.startTime !== next.startTime)) {
        changes.push({
          eventId,
          kind: 'rescheduled',
          details: { from: { date: old.startDate, time: old.startTime }, to: { date: next.startDate, time: next.startTime } },
        });
      }
      if (old.status !== 'cancelled' && next.status === 'cancelled') changes.push({ eventId, kind: 'cancelled', details: {} });
      if (!old.unconfirmed.includes('removed') && next.unconfirmed.includes('removed')) {
        changes.push({ eventId, kind: 'removed', details: {} });
      }
    }
  }

  const changedEvents = [...touchedEvents]
    .map((id) => events.get(id)!)
    .filter(Boolean)
    .filter((e) => {
      const old = before.get(e.id);
      return !old || eventHash(old) !== eventHash(e);
    })
    .map((e) => {
      const old = before.get(e.id);
      return { ...e, rev: old ? old.rev + 1 : 1, expectedRev: old ? old.rev : null };
    });

  // Items: write changed ones (lastSeenAt is only refreshed when content changes or daily, to save D1 writes)
  const changedItems = [...touchedItems]
    .map((k) => items.get(k)!)
    .filter((it) => {
      const old = state.items.find((x) => x.key === it.key);
      return !old || old.hash !== it.hash || old.eventId !== it.eventId || old.missingSince !== it.missingSince || old.lastSeenAt.slice(0, 10) !== it.lastSeenAt.slice(0, 10);
    });

  const checked = [...touchedEvents].filter((id) =>
    [...items.values()].some((i) => i.eventId === id && i.lastSeenAt === now),
  );
  return { events: changedEvents, items: changedItems, changes, stats, checked };
}

export function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v as object)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

function eventHash(e: StoredEvent): string {
  const { updatedAt: _u, lastCheckedAt: _l, rev: _r, ...rest } = e as StoredEvent & { expectedRev?: unknown };
  delete (rest as { expectedRev?: unknown }).expectedRev;
  return sha(stableStringify(rest));
}

export function resolveEvent(id: string, prev: StoredEvent | undefined, allLinked: ItemRecord[], now: string): StoredEvent {
  const replaced = new Set(allLinked.flatMap((i) => (i.data.raw.replaces ?? []).map((r) => `${i.sourceId}:${r}`)));
  const linked = allLinked.filter((i) => !replaced.has(i.key));
  // present items first, then by priority; aggregators last
  const ranked = [...linked].sort(
    (a, b) => Number(!!a.missingSince) - Number(!!b.missingSince) || b.data.priority - a.data.priority,
  );
  const top = ranked[0];
  const pick = <K extends (typeof FIELDS)[number]>(k: K) => {
    for (const it of ranked) {
      const v = (it.data.raw as Record<string, unknown>)[k];
      if (v != null && v !== '') return { v, it };
    }
    return { v: null, it: null };
  };

  const unconfirmed = new Set<UnconfirmedField>();
  if (ranked.every((i) => i.data.cls.unconfirmed.includes('date'))) unconfirmed.add('date');
  const time = pick('startTime');
  if (time.it?.data.cls.unconfirmed.includes('time')) unconfirmed.add('time');

  // Price: prefer explicit classification of the highest-priority item that says anything.
  const priceItem = ranked.find((i) => i.data.cls.isFree != null || i.data.cls.priceText);
  if (priceItem?.data.cls.unconfirmed.includes('price')) unconfirmed.add('price');
  const ageItem = ranked.find((i) => i.data.cls.ageMin != null || i.data.cls.ageMax != null || i.data.cls.ageGroups.includes('sve'));
  const regItem = ranked.find((i) => i.data.cls.registrationRequired != null);

  const present = ranked.filter((i) => !i.missingSince);
  if (!present.length) unconfirmed.add('removed');

  const statusItem = present[0] ?? top;
  const status: EventStatus = ranked.some((i) => !i.data.aggregator && i.data.raw.status === 'cancelled')
    ? 'cancelled'
    : (statusItem.data.raw.status ?? 'scheduled');

  const kidsScore = Math.max(...linked.map((i) => i.data.cls.kidsScore));
  const categories = [...new Set(linked.flatMap((i) => i.data.cls.categories))];
  const catsClean = categories.length > 1 ? categories.filter((c) => c !== 'ostalo') : categories;

  const sources: SourceRef[] = ranked
    .filter((i, idx, arr) => arr.findIndex((x) => x.sourceId === i.sourceId) === idx)
    .map((i) => ({ sourceId: i.sourceId, name: i.data.sourceName, url: i.url }));

  const visibility = kidsScore >= PUBLISH_THRESHOLD ? 'public' : 'review';

  const description = pick('description').v as string | null;

  const next: StoredEvent = {
    id,
    title: pick('title').v as string,
    description,
    startDate: pick('startDate').v as string,
    startTime: pick('startTime').v as string | null,
    endDate: pick('endDate').v as string | null,
    endTime: pick('endTime').v as string | null,
    location: pick('location').v as string | null,
    organizer: pick('organizer').v as string | null,
    priceText: priceItem?.data.cls.priceText ?? null,
    isFree: priceItem?.data.cls.isFree ?? null,
    ageMin: ageItem?.data.cls.ageMin ?? null,
    ageMax: ageItem?.data.cls.ageMax ?? null,
    ageText: ageItem?.data.cls.ageText ?? (pick('ageText').v as string | null),
    ageGroups: ageItem?.data.cls.ageGroups ?? ['nepoznato'],
    categories: catsClean,
    registrationRequired: regItem?.data.cls.registrationRequired ?? null,
    limitedSpots: linked.some((i) => i.data.cls.limitedSpots) ? true : null,
    registrationText: pick('registrationText').v as string | null,
    registrationFull: present.some((i) => i.data.cls.registrationFull),
    status,
    unconfirmed: [...unconfirmed],
    sources,
    firstSeenAt: prev?.firstSeenAt ?? now,
    updatedAt: now,
    lastCheckedAt: now,
    visibility,
    kidsScore,
    rev: prev?.rev ?? 0,
  };
  // keep updatedAt stable when nothing but timestamps changed
  if (prev && eventHash({ ...next, updatedAt: prev.updatedAt, lastCheckedAt: prev.lastCheckedAt, rev: prev.rev }) === eventHash(prev)) {
    next.updatedAt = prev.updatedAt;
  }
  return next;
}
