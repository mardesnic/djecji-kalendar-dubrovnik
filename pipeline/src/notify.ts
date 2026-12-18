// Push notifications. Each subscriber picks kinds (see NotifyKind); nothing is sent when there is nothing to say.
//   morning (08–11 Zagreb, at most one message a day): Friday → this weekend, Monday → next 14 days (only if something is new),
//            otherwise (or when those have nothing) → events found since the last morning message.
//   evening (18–21 Zagreb, at most one a day): reminder for saved events that start tomorrow.
//   npm run notify                                      → slot from the current Zagreb hour (what the hourly schedule runs)
//   npm run notify -- --slot=morning|evening            → respects the time window
//   npm run notify -- --slot=morning --force            → send now (still once a day per subscriber)
//   npm run notify -- --slot=morning --preview          → print what each subscriber would get, send nothing
import type { PublicEvent } from '../../shared/types';
import { addDays, weekdayIndex, WEEKDAYS_HR_SHORT, zagrebParts } from '../../shared/dates';
import { api, fetchSubscriptions } from './api';
import { sendAll, sendPush, type PushPayload, type Sub } from './push';

const args = process.argv.slice(2);
const force = args.includes('--force') || process.env.FORCE === 'true';
const preview = args.includes('--preview');
const slotArg = (args.find((a) => a.startsWith('--slot=')) ?? '').slice(7) || process.env.SLOT || 'auto';
const WINDOWS = { morning: [8, 11], evening: [18, 21] } as const;
const SITE = (process.env.SITE_URL ?? 'http://localhost:5173').replace(/\/$/, '');
const BASE = (process.env.API_BASE ?? 'http://localhost:8787').replace(/\/$/, '');

type SubView = Pick<Sub, 'prefs' | 'lastSentAt' | 'createdAt'>;

const short = (d: string) => `${WEEKDAYS_HR_SHORT[weekdayIndex(d)]} ${Number(d.slice(8))}.${Number(d.slice(5, 7))}.`;
const cut = (t: string, n = 48) => (t.length > n ? t.slice(0, n - 1) + '…' : t);
const line = (e: PublicEvent, withDay = true) =>
  `• ${cut(e.title)} (${[withDay ? short(e.startDate) : null, e.startTime].filter(Boolean).join(' ') || 'cijeli dan'})`;
const plural = (n: number, one: string, few: string, many: string) => {
  const t = n % 100;
  const u = n % 10;
  return u === 1 && t !== 11 ? one : u >= 2 && u <= 4 && (t < 12 || t > 14) ? few : many;
};
const on = (e: PublicEvent, d: string) => e.startDate <= d && (e.endDate ?? e.startDate) >= d;
const soonest = (a: PublicEvent, b: PublicEvent) => a.startDate.localeCompare(b.startDate) || (a.startTime ?? '99').localeCompare(b.startTime ?? '99');

function mine(events: PublicEvent[], sub: SubView) {
  const cats = sub.prefs.categories;
  return events.filter((e) => e.status !== 'cancelled' && (!cats.length || e.categories.some((c) => cats.includes(c))));
}

/** Events first found since this subscriber's last morning message (or since subscribing; at most a week back). */
function freshFor(list: PublicEvent[], sub: SubView, today: string) {
  const since = sub.lastSentAt ?? [sub.createdAt, `${addDays(today, -7)}T00:00:00Z`].sort().pop()!;
  return list.filter((e) => e.firstSeenAt > since);
}

const newLine = (n: number) => `🆕 ${n} ${plural(n, 'novo događanje', 'nova događanja', 'novih događanja')} od zadnje obavijesti`;

function weekend(list: PublicEvent[], fresh: PublicEvent[], sub: SubView, today: string): PushPayload | null {
  const sat = addDays(today, 1);
  const sun = addDays(today, 2);
  const ev = list.filter((e) => on(e, sat) || on(e, sun));
  if (!ev.length) return null;
  // Events that start this weekend before long-running ones (exhibitions, advent programmes).
  const picks = [...ev].sort((a, b) => Number(b.startDate >= sat) - Number(a.startDate >= sat) || soonest(a, b)).slice(0, 3);
  return {
    title: `Ovaj vikend: ${ev.length} ${plural(ev.length, 'događanje', 'događanja', 'događanja')} za djecu`,
    body: [...picks.map((e) => line(e)), sub.prefs.kinds.includes('new') && fresh.length ? newLine(fresh.length) : null].filter(Boolean).join('\n'),
    url: `${SITE}/?od=vikend`,
    tag: `weekend-${today}`,
  };
}

function weekly(list: PublicEvent[], fresh: PublicEvent[], today: string): PushPayload | null {
  const until = addDays(today, 14);
  const ev = list.filter((e) => e.startDate <= until);
  // Without anything new since the last message this would repeat last week's news.
  if (!ev.length || !fresh.length) return null;
  const needReg = ev.filter((e) => e.registrationRequired && !e.registrationFull);
  // Highlights: new first, then those needing registration, then soonest; prefer workshops.
  const score = (e: PublicEvent) =>
    (fresh.includes(e) ? 4 : 0) + (e.registrationRequired ? 2 : 0) + (e.categories.some((c) => ['kreativno', 'stem', 'robotika'].includes(c)) ? 1 : 0);
  const picks = [...ev].sort((a, b) => score(b) - score(a) || soonest(a, b)).slice(0, 3);
  const stats = [
    `📅 ${ev.length} u idućih 14 dana`,
    `🆕 ${fresh.length} ${plural(fresh.length, 'novo', 'nova', 'novih')}`,
    needReg.length ? `✍️ ${needReg.length} uz prijavu` : null,
  ].filter(Boolean).join(' · ');
  return {
    title: 'Dječji kalendar Dubrovnik: pregled idućih 14 dana',
    body: [stats, ...picks.map((e) => line(e))].join('\n'),
    url: `${SITE}/?od=tjedni-pregled`,
    tag: `weekly-${today}`,
  };
}

function fresh(fresh: PublicEvent[], today: string): PushPayload | null {
  if (!fresh.length) return null;
  const n = fresh.length;
  return {
    title: n === 1 ? `Novo: ${cut(fresh[0].title, 60)}` : `${n} ${plural(n, 'novo događanje', 'nova događanja', 'novih događanja')} za djecu`,
    body: [...fresh].sort(soonest).slice(0, 3).map((e) => line(e)).join('\n'),
    url: `${SITE}/?od=nova`,
    tag: `new-${today}`,
  };
}

/** The one morning message for this subscriber today, or null. */
export function buildMorning(events: PublicEvent[], sub: SubView, today: string): PushPayload | null {
  const k = sub.prefs.kinds;
  const list = mine(events, sub);
  const f = freshFor(list, sub, today);
  const wd = weekdayIndex(today);
  return (
    (wd === 4 && k.includes('weekend') ? weekend(list, f, sub, today) : null) ??
    (wd === 0 && k.includes('weekly') ? weekly(list, f, today) : null) ??
    (k.includes('new') ? fresh(f, today) : null)
  );
}

/** Evening reminder for saved events that start tomorrow (category choice does not apply: the parent saved them). */
export function buildReminder(events: PublicEvent[], sub: SubView, today: string): PushPayload | null {
  if (!sub.prefs.kinds.includes('reminder') || !sub.prefs.favorites.length) return null;
  const tomorrow = addDays(today, 1);
  const fav = new Set(sub.prefs.favorites);
  const ev = events.filter((e) => fav.has(e.id) && e.status !== 'cancelled' && e.startDate === tomorrow).sort(soonest);
  if (!ev.length) return null;
  const one = ev[0];
  return {
    title: ev.length === 1 ? `Sutra: ${cut(one.title, 60)}` : `Sutra: ${ev.length} spremljena događanja`,
    body:
      ev.length === 1
        ? [one.startTime ? `u ${one.startTime}` : null, one.location].filter(Boolean).join(' · ') || 'Provjerite detalje prije polaska.'
        : ev.slice(0, 3).map((e) => line(e, false)).join('\n'),
    url: `${SITE}/spremljeno`,
    tag: `reminder-${today}`,
  };
}

async function main() {
  if (!['morning', 'evening', 'auto'].includes(slotArg)) throw new Error('Navedite --slot=morning, --slot=evening ili --slot=auto');
  const z = zagrebParts();
  const inWindow = (s: keyof typeof WINDOWS) => z.hour >= WINDOWS[s][0] && z.hour <= WINDOWS[s][1];
  // GitHub runs scheduled jobs late, sometimes by hours, so the schedule fires hourly and the slot follows the clock.
  const slot = slotArg === 'auto' ? (inWindow('evening') ? 'evening' : 'morning') : (slotArg as keyof typeof WINDOWS);
  if (!force && !preview && !inWindow(slot)) {
    console.log(`Nije vrijeme (${slot}, Zagreb ${z.weekday} ${z.time}). Preskačem.`);
    return;
  }
  const events = ((await (await fetch(`${BASE}/api/events`)).json()) as { events: PublicEvent[] }).events;
  const subscriptions = await fetchSubscriptions();

  const report = { slot, date: z.date, sent: [] as string[], gone: [] as string[], failed: [] as string[] };
  let skipped = 0;
  await sendAll(subscriptions, async (sub) => {
    if ((slot === 'morning' ? sub.lastMorningDate : sub.lastReminderDate) === z.date) return void skipped++;
    const msg = slot === 'morning' ? buildMorning(events, sub, z.date) : buildReminder(events, sub, z.date);
    if (!msg) return void skipped++;
    if (preview) return void console.log(`--- ${sub.id}\n${msg.title}\n${msg.body}`);
    const r = await sendPush(sub, msg);
    if (r === 'ok') report.sent.push(sub.id);
    else if (r === 'gone') report.gone.push(sub.id);
    else report.failed.push(sub.id);
  });
  console.log(
    `${slot}: pretplata ${subscriptions.length}, poslano ${report.sent.length}, preskočeno ${skipped}, nevažeće ${report.gone.length}, greške ${report.failed.length}`,
  );
  if (!preview) await api('push-report', { method: 'POST', body: report });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
