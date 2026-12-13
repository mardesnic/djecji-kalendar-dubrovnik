// Daily collection job: run every adapter in isolation, merge, push the changeset to the API.
//   npm run scrape            → fetch + merge + apply (API_BASE, ADMIN_TOKEN)
//   npm run scrape -- --dry   → fetch + classify only, print a report (no API needed)
//   --only=cdmo,dkd           → run selected adapters
import { todayZagreb } from '../../shared/dates';
import { ADAPTERS } from './adapters';
import type { Adapter, AdapterContext, AdapterResult } from './adapters/types';
import { api, fetchState } from './api';
import { classify, PUBLISH_THRESHOLD, REVIEW_THRESHOLD } from './classify';
import { httpJson, httpText } from './http';
import { merge, type AdapterOutcome, type State } from './merge';

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const only = args.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const ADAPTER_TIMEOUT_MS = 5 * 60_000;

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const t = new Promise<T>((_, rej) => {
    timer = setTimeout(() => rej(new Error(`${label}: isteklo vrijeme (${ms / 1000}s)`)), ms);
  });
  return Promise.race([p, t]).finally(() => clearTimeout(timer));
}

async function main() {
  const today = todayZagreb();
  const now = new Date().toISOString();
  const adapters = ADAPTERS.filter((a) => !only || only.includes(a.id));
  const outcomes: (AdapterOutcome & { adapter: Adapter; startedAt: string; durationMs: number; error: string | null; log: string[] })[] = [];

  // Sources are different hosts, so run them concurrently; each host is still rate-limited.
  await Promise.all(
    adapters.map(async (adapter) => {
      const log: string[] = [];
      const ctx: AdapterContext = {
        text: httpText,
        json: httpJson,
        today,
        log: (m) => log.push(m),
      };
      const t0 = Date.now();
      const startedAt = new Date().toISOString();
      try {
        const result: AdapterResult = await withTimeout(adapter.run(ctx), ADAPTER_TIMEOUT_MS, adapter.id);
        // An adapter that suddenly finds nothing is suspicious (markup change?) unless it's seasonal.
        if (!result.events.length && !adapter.seasonal) {
          log.push('UPOZORENJE: izvor nije vratio nijedno događanje – moguća promjena strukture stranice');
        }
        outcomes.push({ adapter, ok: true, result, startedAt, durationMs: Date.now() - t0, error: null, log });
      } catch (e) {
        const msg = (e as Error).message ?? String(e);
        outcomes.push({ adapter, ok: false, startedAt, durationMs: Date.now() - t0, error: msg.slice(0, 500), log });
      }
    }),
  );

  for (const o of outcomes) {
    const n = o.result?.events.length ?? 0;
    console.log(`${o.ok ? '✓' : '✗'} ${o.adapter.id.padEnd(13)} ${String(n).padStart(4)} događanja  ${o.durationMs} ms  ${o.error ?? ''}`);
    for (const l of o.log) console.log(`    · ${l}`);
  }

  if (dry) {
    for (const o of outcomes) {
      if (!o.result) continue;
      console.log(`\n=== ${o.adapter.name} ===`);
      for (const ev of o.result.events) {
        const c = classify(ev, { kidsPrior: o.adapter.kidsPrior, aggregator: o.adapter.aggregator });
        const tag = ev.closed ? 'ZATV' : c.kidsScore >= PUBLISH_THRESHOLD ? 'JAVNO' : c.kidsScore >= REVIEW_THRESHOLD ? 'PREGL' : '  -  ';
        console.log(
          `${tag} ${String(c.kidsScore).padStart(5)} ${ev.startDate} ${ev.startTime ?? '--:--'} ${ev.title.slice(0, 70)}` +
            ` | ${c.categories.join(',')} | ${c.ageGroups.join(',')} | free=${c.isFree} reg=${c.registrationRequired}${c.warnings.length ? ' ⚠ ' + c.warnings.join('; ') : ''}`,
        );
      }
    }
    return;
  }

  const state: State = await fetchState();
  const cs = merge(state, outcomes, now, today);
  const sources = outcomes.map((o) => ({
    id: o.adapter.id,
    name: o.adapter.name,
    url: o.adapter.homepage,
    kind: o.adapter.kind,
    ok: o.ok,
    startedAt: o.startedAt,
    found: o.result?.events.length ?? 0,
    kids: cs.stats[o.adapter.id]?.kept ?? 0, // only what is actually shown; uncertain ones stay hidden
    error: o.error,
  }));

  const res = await api<{ ok: boolean; statements: number; skippedConflicts: string[]; failing: { id: string; name: string; n: number }[] }>('apply', {
    method: 'POST',
    body: { events: cs.events, items: cs.items, checked: cs.checked, sources },
  });
  console.log(
    `\nPrimijenjeno: ${cs.events.length} događanja, ${cs.items.length} zapisa izvora, ${cs.changes.length} promjena (${res.statements} SQL naredbi).`,
  );
  if (res.skippedConflicts.length) console.log(`Preskočeno jer je drugo pokretanje istodobno mijenjalo isti zapis: ${res.skippedConflicts.join(', ')}`);
  for (const [id, s] of Object.entries(cs.stats)) console.log(`  ${id}: ${JSON.stringify(s)}`);

  const failed = outcomes.filter((o) => !o.ok);
  // Partial failure is normal operation; only fail the job if *every* source failed.
  if (failed.length === outcomes.length) {
    console.error('Svi izvori su pali.');
    process.exit(1);
  }
  // There is no admin UI, so a source that keeps failing must reach the owner some other way:
  // a failed job makes GitHub e-mail the repository owner. One bad day is noise; three in a row is a broken adapter.
  const broken = res.failing.filter((s) => ADAPTERS.some((a) => a.id === s.id) && s.n >= 3);
  if (broken.length) {
    console.error(`Izvori ne rade 3+ dana zaredom: ${broken.map((s) => `${s.name} (${s.n}×)`).join(', ')}`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
