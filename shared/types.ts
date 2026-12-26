// Shared data model for pipeline, worker API and web app.
// Dates are local Europe/Zagreb wall-clock values ("YYYY-MM-DD", "HH:MM").
// A missing time is null — we never invent one.

export type CategoryId =
  | 'kreativno'
  | 'stem'
  | 'robotika'
  | 'sport'
  | 'kazaliste'
  | 'kino'
  | 'kultura'
  | 'edukacija'
  | 'obitelj'
  | 'sezonsko'
  | 'ostalo';

export type AgeGroupId = '5-8' | '8-10' | '10+' | 'sve' | 'nepoznato';

export type EventStatus = 'scheduled' | 'cancelled' | 'postponed';

/** public = shown; review = uncertain relevance, kept but never shown */
export type Visibility = 'public' | 'review';

/** Fields we could not confirm from an authoritative source. */
export type UnconfirmedField = 'time' | 'price' | 'date' | 'removed' | 'relevance';

/** What an adapter returns: only what the source states. */
export interface RawEvent {
  externalId: string;
  url: string;
  title: string;
  description?: string | null;
  startDate: string;
  startTime?: string | null;
  endDate?: string | null;
  endTime?: string | null;
  location?: string | null;
  organizer?: string | null;
  priceText?: string | null;
  /** only when the source explicitly says so */
  isFree?: boolean | null;
  ageText?: string | null;
  registrationText?: string | null;
  status?: EventStatus;
  sourceCategories?: string[];
  /** set by an adapter whose source is a single kind of event (e.g. a cinema); replaces keyword categorisation */
  categories?: CategoryId[];
  /** e.g. "Radionica zatvorenog tipa" → not open to the public */
  closed?: boolean;
  /** uncertain whether open to the public → kept out of sight, never auto-published */
  needsReview?: boolean;
  /** the organizer states a different start time elsewhere → shown as unconfirmed */
  timeDisputed?: boolean;
  /** externalIds of this source's older items about the same event (e.g. before it was postponed) */
  replaces?: string[];
  /** extra text used only for classification (e.g. production page), not displayed */
  classifyContext?: string | null;
}

export interface SourceRef {
  sourceId: string;
  name: string;
  url: string;
}

/** Canonical (deduplicated) event as served by the public API. */
export interface PublicEvent {
  id: string;
  title: string;
  description: string | null;
  startDate: string;
  startTime: string | null;
  endDate: string | null;
  endTime: string | null;
  location: string | null;
  organizer: string | null;
  priceText: string | null;
  isFree: boolean | null;
  ageMin: number | null;
  ageMax: number | null;
  ageText: string | null;
  ageGroups: AgeGroupId[];
  categories: CategoryId[];
  registrationRequired: boolean | null;
  limitedSpots: boolean | null;
  registrationText: string | null;
  registrationFull: boolean;
  status: EventStatus;
  unconfirmed: UnconfirmedField[];
  sources: SourceRef[];
  firstSeenAt: string;
  updatedAt: string;
  lastCheckedAt: string;
}

/** Event as stored in the database: the public fields plus what the pipeline needs internally. */
export interface StoredEvent extends PublicEvent {
  visibility: Visibility;
  kidsScore: number;
  rev: number;
}

export interface SourceStatus {
  id: string;
  name: string;
  url: string;
  kind: string;
  enabled: boolean;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastFound: number;
  lastKids: number;
  consecutiveFailures: number;
}

/** new: morning, when new events appear · weekend: Friday morning · weekly: Monday morning · reminder: evening before a saved event */
export type NotifyKind = 'new' | 'weekend' | 'weekly' | 'reminder';
export const NOTIFY_KINDS: NotifyKind[] = ['new', 'weekend', 'weekly', 'reminder'];
export const DEFAULT_NOTIFY_KINDS: NotifyKind[] = ['new', 'weekend', 'reminder'];
/** Prefs saved before kinds existed ({ frequency, categories }) meant the Monday overview only. */
export const kindsOrLegacy = (p: { kinds?: unknown } | null | undefined): NotifyKind[] =>
  Array.isArray(p?.kinds) ? NOTIFY_KINDS.filter((k) => (p!.kinds as unknown[]).includes(k)) : p && 'frequency' in p ? ['weekly'] : DEFAULT_NOTIFY_KINDS;

export interface NotifyPrefs {
  kinds: NotifyKind[];
  categories: CategoryId[]; // empty = all
  favorites: string[]; // saved event ids; sent only when 'reminder' is on
}
