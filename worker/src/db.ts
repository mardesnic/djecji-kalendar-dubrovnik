import type { StoredEvent, PublicEvent } from '../../shared/types';
import { excerpt } from '../../shared/excerpt';

export type Row = Record<string, unknown>;

const j = <T>(v: unknown, d: T): T => {
  if (typeof v !== 'string') return d;
  try {
    return JSON.parse(v) as T;
  } catch {
    return d;
  }
};
const b = (v: unknown) => (v == null ? null : Boolean(v));

export function rowToEvent(r: Row): StoredEvent {
  return {
    id: r.id as string,
    title: r.title as string,
    description: (r.description as string) ?? null,
    startDate: r.start_date as string,
    startTime: (r.start_time as string) ?? null,
    endDate: (r.end_date as string) ?? null,
    endTime: (r.end_time as string) ?? null,
    location: (r.location as string) ?? null,
    organizer: (r.organizer as string) ?? null,
    priceText: (r.price_text as string) ?? null,
    isFree: b(r.is_free),
    ageMin: (r.age_min as number) ?? null,
    ageMax: (r.age_max as number) ?? null,
    ageText: (r.age_text as string) ?? null,
    ageGroups: j(r.age_groups, ['nepoznato']),
    categories: j(r.categories, ['ostalo']),
    registrationRequired: b(r.registration_required),
    limitedSpots: b(r.limited_spots),
    registrationText: (r.registration_text as string) ?? null,
    registrationFull: Boolean(r.registration_full),
    status: (r.status as StoredEvent['status']) ?? 'scheduled',
    unconfirmed: j(r.unconfirmed, []),
    sources: j(r.sources, []),
    firstSeenAt: r.first_seen_at as string,
    updatedAt: r.updated_at as string,
    lastCheckedAt: r.last_checked_at as string,
    visibility: (r.visibility as StoredEvent['visibility']) ?? 'public',
    kidsScore: Number(r.kids_score ?? 0),
    rev: Number(r.rev ?? 1),
  };
}

/**
 * Public view of an event: only a short excerpt of the organiser's text (their copyrighted work;
 * the source link carries the rest). Posters are never collected for the same reason.
 */
export function toPublic(e: StoredEvent): PublicEvent {
  const { visibility: _v, kidsScore: _k, rev: _r, ...pub } = e;
  return { ...pub, description: excerpt(e.description) };
}

const n = (v: boolean | null | undefined) => (v == null ? null : v ? 1 : 0);

export const EVENT_COLUMNS = [
  'id', 'title', 'description', 'start_date', 'start_time', 'end_date', 'end_time', 'location', 'organizer',
  'price_text', 'is_free', 'age_min', 'age_max', 'age_text', 'age_groups', 'categories', 'registration_required',
  'limited_spots', 'registration_text', 'registration_full', 'status', 'unconfirmed', 'sources',
  'kids_score', 'visibility', 'first_seen_at', 'updated_at', 'last_checked_at', 'rev',
] as const;

export function eventToValues(e: StoredEvent): unknown[] {
  return [
    e.id, e.title, e.description, e.startDate, e.startTime, e.endDate, e.endTime, e.location, e.organizer,
    e.priceText, n(e.isFree), e.ageMin, e.ageMax, e.ageText, JSON.stringify(e.ageGroups), JSON.stringify(e.categories),
    n(e.registrationRequired), n(e.limitedSpots), e.registrationText, e.registrationFull ? 1 : 0, e.status,
    JSON.stringify(e.unconfirmed), JSON.stringify(e.sources), e.kidsScore, e.visibility, e.firstSeenAt, e.updatedAt, e.lastCheckedAt, e.rev,
  ];
}

const placeholders = EVENT_COLUMNS.map(() => '?').join(',');
const updates = EVENT_COLUMNS.filter((c) => c !== 'id' && c !== 'first_seen_at').map((c) => `${c}=excluded.${c}`).join(',');

/** Upsert; with expectedRev it only overwrites if no other run changed the row meanwhile (two overlapping scrapes). */
export function upsertEvent(db: D1Database, e: StoredEvent, expectedRev: number | null): D1PreparedStatement {
  const guard = expectedRev == null ? '' : ` WHERE events.rev = ${Number(expectedRev)}`;
  return db
    .prepare(`INSERT INTO events (${EVENT_COLUMNS.join(',')}) VALUES (${placeholders}) ON CONFLICT(id) DO UPDATE SET ${updates}${guard}`)
    .bind(...eventToValues(e));
}
