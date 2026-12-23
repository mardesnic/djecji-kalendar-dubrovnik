// Dječji kalendar Dubrovnik API worker. Deliberately thin (free plan = 10 ms CPU per request):
// heavy lifting (scraping, merging, push encryption) runs in GitHub Actions.
import { kindsOrLegacy, type StoredEvent, type NotifyPrefs, type SourceStatus } from '../../shared/types';
import { addDays, todayZagreb } from '../../shared/dates';
import { normalizeCategories } from '../../shared/taxonomy';
import { rowToEvent, toPublic, upsertEvent, type Row } from './db';
import { startJob } from './timer';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  ADMIN_TOKEN: string;
  VAPID_PUBLIC_KEY: string;
  GITHUB_TOKEN?: string; // only for the cron in timer.ts
}

const json = (data: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(data), {
    ...init,
    headers: { 'content-type': 'application/json; charset=utf-8', ...(init.headers ?? {}) },
  });
const err = (status: number, message: string) => json({ error: message }, { status });

// Only real browser push services — prevents using our sender against arbitrary URLs.
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/, /(^|\.)push\.microsoft\.com$/,
];
export function isPushEndpoint(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

function timingSafeEqual(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const isAdmin = (req: Request, env: Env) =>
  timingSafeEqual(req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '', env.ADMIN_TOKEN ?? '');

async function readJson<T>(req: Request, maxBytes = 64_000): Promise<T> {
  const txt = await req.text();
  if (txt.length > maxBytes) throw new Error('Zahtjev je prevelik');
  return JSON.parse(txt) as T;
}

function sanitizePrefs(p: Partial<NotifyPrefs> | undefined): NotifyPrefs {
  const arr = (v: unknown, max: number) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, max) : []);
  const kinds = kindsOrLegacy(p);
  return {
    kinds,
    categories: normalizeCategories(p?.categories),
    // Saved event ids are kept only for the reminder, and only while it is on.
    favorites: kinds.includes('reminder') ? arr(p?.favorites, 300).filter((x) => /^[\w-]{1,80}$/.test(x)) : [],
  };
}

// ---------- public ----------

async function publicEvents(env: Env) {
  const today = todayZagreb();
  const { results } = await env.DB.prepare(
    `SELECT * FROM events WHERE visibility = 'public'
       AND COALESCE(end_date, start_date) >= ? ORDER BY start_date, COALESCE(start_time, '99:99') LIMIT 1000`,
  )
    .bind(today)
    .all<Row>();
  const lastRun = await env.DB.prepare(`SELECT MAX(last_success_at) AS t FROM sources`).first<{ t: string | null }>();
  return { generatedAt: new Date().toISOString(), lastUpdated: lastRun?.t ?? null, today, events: results.map((r) => toPublic(rowToEvent(r))) };
}

async function sourceStatuses(env: Env): Promise<SourceStatus[]> {
  const { results } = await env.DB.prepare(`SELECT * FROM sources ORDER BY name`).all<Row>();
  return results.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    url: r.url as string,
    kind: r.kind as string,
    enabled: Boolean(r.enabled),
    lastRunAt: (r.last_run_at as string) ?? null,
    lastSuccessAt: (r.last_success_at as string) ?? null,
    lastError: (r.last_error as string) ?? null,
    lastFound: Number(r.last_found),
    lastKids: Number(r.last_kids),
    consecutiveFailures: Number(r.consecutive_failures),
  }));
}

// Two cache layers keep D1 reads low: 1) per-isolate memory for 60 s, 2) the Cloudflare edge cache
// (verified working behind *.pages.dev: cf-cache-status HIT). Neither saves Worker requests: each
// /api call still invokes the Pages Function and this Worker; only the D1 query is skipped.
// Keyed on the path only, so ?anything cannot bypass the cache and force a D1 read.
const memCache = new Map<string, { at: number; body: string }>();
const MEM_TTL_MS = 60_000;

async function cached(req: Request, ctx: ExecutionContext, ttl: number, make: () => Promise<unknown>) {
  const u = new URL(req.url);
  const url = `${u.origin}${u.pathname}`;
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${ttl}` };
  const mem = memCache.get(url);
  if (mem && Date.now() - mem.at < MEM_TTL_MS) return new Response(mem.body, { headers });
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(url, { method: 'GET' });
  const hit = await cache.match(key).catch(() => undefined);
  if (hit) return hit;
  const body = JSON.stringify(await make());
  memCache.set(url, { at: Date.now(), body });
  const res = new Response(body, { headers });
  ctx.waitUntil(cache.put(key, res.clone()).catch(() => {}));
  return res;
}

async function upsertSubscription(req: Request, env: Env) {
  const body = await readJson<{
    subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    prefs?: Partial<NotifyPrefs>;
  }>(req);
  const sub = body.subscription;
  if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) return err(400, 'Neispravna pretplata');
  if (!isPushEndpoint(sub.endpoint) || sub.endpoint.length > 1000) return err(400, 'Nepoznata push usluga');
  const prefs = sanitizePrefs(body.prefs);
  const id = await sha256Hex(sub.endpoint);
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO subscriptions (id, endpoint, p256dh, auth, prefs, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh, auth=excluded.auth, prefs=excluded.prefs,
       updated_at=excluded.updated_at, fail_count=0`,
  )
    .bind(id, sub.endpoint, sub.keys.p256dh, sub.keys.auth, JSON.stringify(prefs), now, now)
    .run();
  return json({ ok: true, prefs });
}

async function deleteSubscription(req: Request, env: Env) {
  const body = await readJson<{ endpoint?: string }>(req);
  if (!body.endpoint) return err(400, 'Nedostaje endpoint');
  await env.DB.prepare(`DELETE FROM subscriptions WHERE endpoint = ?`).bind(body.endpoint).run();
  return json({ ok: true });
}

// ---------- token-protected API for the GitHub Actions jobs ----------

async function adminState(env: Env) {
  // Only what the merge needs: events still upcoming (yesterday onwards) and their source items.
  const since = addDays(todayZagreb(), -1);
  const ev = await env.DB.prepare(`SELECT * FROM events WHERE COALESCE(end_date, start_date) >= ?`).bind(since).all<Row>();
  const ids = new Set(ev.results.map((r) => r.id as string));
  const it = await env.DB.prepare(
    `SELECT * FROM source_items WHERE event_id IN (SELECT id FROM events WHERE COALESCE(end_date, start_date) >= ?)`,
  )
    .bind(since)
    .all<Row>();
  return {
    events: ev.results.map(rowToEvent),
    items: it.results
      .filter((r) => ids.has(r.event_id as string))
      .map((r) => ({
        key: r.key,
        sourceId: r.source_id,
        eventId: r.event_id,
        url: r.url,
        data: r.data as string, // passed through as a string; parsed by the pipeline (saves Worker CPU)
        hash: r.hash,
        firstSeenAt: r.first_seen_at,
        lastSeenAt: r.last_seen_at,
        missingSince: r.missing_since ?? null,
      })),
  };
}

interface ApplyBody {
  events: (StoredEvent & { expectedRev: number | null })[];
  items: { key: string; sourceId: string; eventId: string; url: string; data: unknown; hash: string; firstSeenAt: string; lastSeenAt: string; missingSince: string | null }[];
  checked: string[];
  sources: { id: string; name: string; url: string; kind: string; ok: boolean; startedAt: string; found: number; kids: number; error: string | null }[];
}

async function adminApply(req: Request, env: Env) {
  const body = await readJson<ApplyBody>(req, 8_000_000);
  memCache.clear();
  const now = new Date().toISOString();
  const db = env.DB;
  const stmts: D1PreparedStatement[] = [];
  for (const e of body.events) stmts.push(upsertEvent(db, e, e.expectedRev));
  for (const i of body.items) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO source_items (key, source_id, event_id, url, data, hash, first_seen_at, last_seen_at, missing_since)
           VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET event_id=excluded.event_id, url=excluded.url,
           data=excluded.data, hash=excluded.hash, last_seen_at=excluded.last_seen_at, missing_since=excluded.missing_since`,
        )
        .bind(i.key, i.sourceId, i.eventId, i.url, JSON.stringify(i.data), i.hash, i.firstSeenAt, i.lastSeenAt, i.missingSince),
    );
  }
  for (let k = 0; k < body.checked.length; k += 80) {
    const chunk = body.checked.slice(k, k + 80);
    stmts.push(db.prepare(`UPDATE events SET last_checked_at = ? WHERE id IN (${chunk.map(() => '?').join(',')})`).bind(now, ...chunk));
  }
  for (const s of body.sources) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO sources (id, name, url, kind, last_run_at, last_success_at, last_error, last_found, last_kids, consecutive_failures)
           VALUES (?1,?2,?3,?4,?5, CASE WHEN ?6 THEN ?5 END, ?7, ?8, ?9, CASE WHEN ?6 THEN 0 ELSE 1 END)
           ON CONFLICT(id) DO UPDATE SET name=?2, url=?3, kind=?4, last_run_at=?5,
             last_success_at = CASE WHEN ?6 THEN ?5 ELSE sources.last_success_at END,
             last_error = ?7,
             last_found = CASE WHEN ?6 THEN ?8 ELSE sources.last_found END,
             last_kids = CASE WHEN ?6 THEN ?9 ELSE sources.last_kids END,
             consecutive_failures = CASE WHEN ?6 THEN 0 ELSE sources.consecutive_failures + 1 END`,
        )
        .bind(s.id, s.name, s.url, s.kind, s.startedAt, s.ok ? 1 : 0, s.error, s.found, s.kids),
    );
  }
  // D1 batches are transactional; chunk to stay within limits.
  const results: D1Result[] = [];
  for (let k = 0; k < stmts.length; k += 200) results.push(...(await db.batch(stmts.slice(k, k + 200))));
  const skipped = body.events.filter((_, idx) => (results[idx]?.meta?.changes ?? 1) === 0).map((e) => e.id);
  // Fresh data sooner: clears this datacenter's copy; elsewhere the 5-minute cache TTL bounds staleness.
  const origin = new URL(req.url).origin;
  await Promise.all(['/api/events', '/api/sources'].map((p) => (caches as unknown as { default: Cache }).default.delete(new Request(origin + p)).catch(() => false)));
  // The job fails (and GitHub e-mails the owner) when a source keeps failing; it reads the counts from here.
  const failing = await db.prepare(`SELECT id, name, consecutive_failures AS n FROM sources WHERE consecutive_failures > 0`).all<{ id: string; name: string; n: number }>();
  return json({ ok: true, statements: stmts.length, skippedConflicts: skipped, failing: failing.results });
}

async function adminSubscriptions(url: URL, env: Env) {
  const limit = Math.min(Number(url.searchParams.get('limit') ?? 500), 1000);
  const after = url.searchParams.get('after') ?? '';
  const { results } = await env.DB.prepare(`SELECT * FROM subscriptions WHERE id > ? ORDER BY id LIMIT ?`).bind(after, limit).all<Row>();
  return {
    next: results.length === limit ? (results[results.length - 1].id as string) : null,
    subscriptions: results.map((r) => ({
      id: r.id, endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth },
      prefs: r.prefs as string, // parsed by the pipeline
      lastMorningDate: r.last_morning_date ?? null, lastReminderDate: r.last_reminder_date ?? null, lastSentAt: r.last_sent_at ?? null, createdAt: r.created_at, failCount: r.fail_count,
    })),
  };
}

async function adminPushReport(req: Request, env: Env) {
  const body = await readJson<{
    slot: 'morning' | 'evening';
    date: string;
    sent: string[];
    gone: string[];
    failed: string[];
  }>(req, 2_000_000);
  const now = new Date().toISOString();
  const s: D1PreparedStatement[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date ?? '')) return err(400, 'Neispravan datum');
  for (const id of body.sent) {
    s.push(
      body.slot === 'evening'
        ? env.DB.prepare(`UPDATE subscriptions SET last_reminder_date = ?, fail_count = 0 WHERE id = ?`).bind(body.date, id)
        // last_sent_at marks what "new" means for the next morning message
        : env.DB.prepare(`UPDATE subscriptions SET last_morning_date = ?, last_sent_at = ?, fail_count = 0 WHERE id = ?`).bind(body.date, now, id),
    );
  }
  for (const id of body.gone) s.push(env.DB.prepare(`DELETE FROM subscriptions WHERE id = ?`).bind(id));
  for (const id of body.failed) s.push(env.DB.prepare(`UPDATE subscriptions SET fail_count = fail_count + 1 WHERE id = ?`).bind(id));
  s.push(env.DB.prepare(`DELETE FROM subscriptions WHERE fail_count >= 5`));
  for (let k = 0; k < s.length; k += 200) await env.DB.batch(s.slice(k, k + 200));
  return json({ ok: true });
}

async function route(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const p = url.pathname;
  const m = req.method;

  if (p === '/api/events' && m === 'GET') return cached(req, ctx, 300, () => publicEvents(env));
  if (p === '/api/sources' && m === 'GET') return cached(req, ctx, 600, async () => ({ sources: await sourceStatuses(env) }));
  if (p === '/api/meta' && m === 'GET') return json({ vapidPublicKey: env.VAPID_PUBLIC_KEY ?? null });
  if (p === '/api/subscriptions' && m === 'POST') return upsertSubscription(req, env);
  if (p === '/api/subscriptions' && m === 'DELETE') return deleteSubscription(req, env);

  // Token-protected API used only by the GitHub Actions jobs (scrape, notify); there is no admin UI.
  if (p.startsWith('/api/admin/')) {
    if (!isAdmin(req, env)) return err(401, 'Neovlašteno');
    const sub = p.slice('/api/admin/'.length);
    if (sub === 'state' && m === 'GET') return json(await adminState(env));
    if (sub === 'apply' && m === 'POST') return adminApply(req, env);
    if (sub === 'subscriptions' && m === 'GET') return json(await adminSubscriptions(url, env));
    if (sub === 'push-report' && m === 'POST') return adminPushReport(req, env);
    return err(404, 'Nepoznata admin ruta');
  }
  if (p.startsWith('/api/')) return err(404, 'Nepoznata ruta');
  return env.ASSETS.fetch(req);
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      return await route(req, env, ctx);
    } catch (e) {
      console.error(e);
      return err(500, (e as Error).message || 'Greška');
    }
  },
  async scheduled(event: ScheduledController, env: Env): Promise<void> {
    await startJob(event.cron, env.GITHUB_TOKEN);
  },
} satisfies ExportedHandler<Env>;
