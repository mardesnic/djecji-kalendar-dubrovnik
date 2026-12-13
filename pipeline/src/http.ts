// Polite HTTP client: identifies itself, respects robots.txt, rate-limits per host, retries transient errors.

const SITE = process.env.SITE_URL || 'https://djecji-kalendar-dubrovnik (site URL not configured)';
export const USER_AGENT = `DjecjiKalendarDubrovnik/1.0 (+${SITE}; public kids events calendar)`;
const MIN_GAP_MS = Number(process.env.HTTP_MIN_GAP_MS ?? 1200);
const TIMEOUT_MS = 25_000;

const lastHit = new Map<string, number>();
const robotsCache = new Map<string, string[]>();
const crawlDelayMs = new Map<string, number>();

export class HttpError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function throttle(host: string) {
  const last = lastHit.get(host) ?? 0;
  const wait = last + Math.max(MIN_GAP_MS, crawlDelayMs.get(host) ?? 0) - Date.now();
  if (wait > 0) await sleep(wait);
  lastHit.set(host, Date.now());
}

/** Minimal robots.txt support: Disallow rules from groups matching "*" or our bot name. */
async function disallowedPaths(origin: string): Promise<string[]> {
  if (robotsCache.has(origin)) return robotsCache.get(origin)!;
  let rules: string[] = [];
  try {
    const res = await fetch(`${origin}/robots.txt`, {
      headers: { 'user-agent': USER_AGENT },
      signal: AbortSignal.timeout(10_000),
    });
    const ct = res.headers.get('content-type') ?? '';
    if (res.ok && ct.includes('text/plain')) {
      const txt = await res.text();
      rules = parseRobots(txt);
      const cd = /^\s*crawl-delay\s*:\s*(\d+)/im.exec(txt);
      // honour Crawl-delay (counted from the robots.txt request itself), capped at 60 s
      if (cd) {
        crawlDelayMs.set(new URL(origin).host, Math.min(Number(cd[1]), 60) * 1000);
        lastHit.set(new URL(origin).host, Date.now());
      }
    }
  } catch {
    /* unreachable robots.txt → no rules */
  }
  robotsCache.set(origin, rules);
  return rules;
}

export function parseRobots(txt: string, agent = 'djecjikalendardubrovnik'): string[] {
  const groups: { agents: string[]; disallow: string[] }[] = [];
  let cur: { agents: string[]; disallow: string[] } | null = null;
  let lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) groups.push((cur = { agents: [], disallow: [] }));
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (cur && key === 'disallow' && val) cur.disallow.push(val);
    }
  }
  const own = groups.filter((g) => g.agents.some((a) => a !== '*' && agent.includes(a)));
  const chosen = own.length ? own : groups.filter((g) => g.agents.includes('*'));
  return chosen.flatMap((g) => g.disallow);
}

function pathMatches(path: string, rule: string): boolean {
  const re = new RegExp('^' + rule.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*').replace(/\\\$$/, '$'));
  return re.test(path);
}

export async function assertAllowed(url: string) {
  const u = new URL(url);
  const rules = await disallowedPaths(u.origin);
  const path = decodeURI(u.pathname) + u.search;
  const raw = u.pathname + u.search;
  if (rules.some((r) => pathMatches(path, r) || pathMatches(raw, r))) {
    throw new HttpError(`robots.txt zabranjuje ${u.pathname}`);
  }
}

export interface FetchOpts {
  method?: 'GET' | 'POST';
  body?: string;
  headers?: Record<string, string>;
  /** skip robots check (only for endpoints the site's own public pages call) */
  retries?: number;
}

export async function httpText(url: string, opts: FetchOpts = {}): Promise<string> {
  await assertAllowed(url);
  const host = new URL(url).host;
  const retries = opts.retries ?? 2;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    await throttle(host);
    try {
      const res = await fetch(url, {
        method: opts.method ?? 'GET',
        body: opts.body,
        headers: { 'user-agent': USER_AGENT, 'accept-language': 'hr,en;q=0.5', ...opts.headers },
        redirect: 'follow',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) return await res.text();
      // 4xx (except 429) won't fix itself
      if (res.status !== 429 && res.status < 500) throw new HttpError(`HTTP ${res.status} za ${url}`, res.status);
      lastErr = new HttpError(`HTTP ${res.status} za ${url}`, res.status);
    } catch (e) {
      if (e instanceof HttpError && e.status && e.status < 500 && e.status !== 429) throw e;
      lastErr = e;
    }
    await sleep(2000 * 2 ** attempt);
  }
  throw lastErr instanceof Error ? lastErr : new HttpError(String(lastErr));
}

export async function httpJson<T = unknown>(url: string, opts: FetchOpts = {}): Promise<T> {
  const txt = await httpText(url, { ...opts, headers: { accept: 'application/json', ...opts.headers } });
  return JSON.parse(txt) as T;
}
