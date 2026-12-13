-- Dječji kalendar Dubrovnik schema (Cloudflare D1 / SQLite). Plain SQL so it ports to any SQLite/Postgres.

CREATE TABLE sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  kind TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_run_at TEXT,
  last_success_at TEXT,
  last_error TEXT,
  last_found INTEGER NOT NULL DEFAULT 0,
  last_kids INTEGER NOT NULL DEFAULT 0,
  consecutive_failures INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE scrape_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id TEXT NOT NULL,
  started_at TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  ok INTEGER NOT NULL,
  found INTEGER NOT NULL DEFAULT 0,
  kids INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  log TEXT
);
CREATE INDEX idx_runs_source ON scrape_runs (source_id, started_at DESC);

-- Canonical, deduplicated events. JSON columns hold arrays.
CREATE TABLE events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  start_date TEXT NOT NULL,
  start_time TEXT,
  end_date TEXT,
  end_time TEXT,
  location TEXT,
  organizer TEXT,
  price_text TEXT,
  is_free INTEGER,
  age_min INTEGER,
  age_max INTEGER,
  age_text TEXT,
  age_groups TEXT NOT NULL DEFAULT '["nepoznato"]',
  categories TEXT NOT NULL DEFAULT '["ostalo"]',
  registration_required INTEGER,
  limited_spots INTEGER,
  registration_text TEXT,
  registration_full INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'scheduled',
  unconfirmed TEXT NOT NULL DEFAULT '[]',
  image_url TEXT,
  sources TEXT NOT NULL DEFAULT '[]',
  kids_score REAL NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'public',
  manual INTEGER NOT NULL DEFAULT 0,
  locked TEXT NOT NULL DEFAULT '[]',
  merged_into TEXT,
  first_seen_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_checked_at TEXT NOT NULL,
  rev INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_events_date ON events (start_date, visibility);

-- One row per (source, external id): the raw normalized record we saw, linked to a canonical event.
CREATE TABLE source_items (
  key TEXT PRIMARY KEY,               -- "<source_id>:<external_id>"
  source_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  url TEXT NOT NULL,
  data TEXT NOT NULL,                 -- JSON of the normalized item
  hash TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  missing_since TEXT
);
CREATE INDEX idx_items_event ON source_items (event_id);

-- Change log: drives "Novo", favourite alerts and the admin history.
CREATE TABLE event_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,                 -- created | rescheduled | cancelled | updated | removed
  details TEXT,
  notified INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_changes_at ON event_changes (at);
CREATE INDEX idx_changes_event ON event_changes (event_id);

-- News headlines that may describe an event; admin turns them into events manually.
CREATE TABLE leads (
  url TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  title TEXT NOT NULL,
  published_at TEXT,
  found_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new'  -- new | done | dismissed
);

-- Anonymous Web Push subscriptions. No names, no emails.
CREATE TABLE subscriptions (
  id TEXT PRIMARY KEY,                -- sha-256 of endpoint (hex, 32 chars)
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  prefs TEXT NOT NULL,                -- NotifyPrefs JSON
  favorites TEXT NOT NULL DEFAULT '[]', -- only stored if user opted into change alerts
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_digest_week TEXT,
  last_digest_hash TEXT,
  last_sent_at TEXT,
  fail_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE kv (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);
