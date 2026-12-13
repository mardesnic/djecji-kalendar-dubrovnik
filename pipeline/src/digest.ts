// Weekly digest. Triggered Monday 06:00 and 07:00 UTC; sends only once Zagreb local time is 08:xx–11:xx,
// and at most once per ISO week per subscriber (biweekly: every other week).
//   npm run digest              → respects the time gate
//   npm run digest -- --force   → send now (still one per week per subscriber)
//   npm run digest -- --preview → print what each subscriber would get, send nothing
import { createHash } from 'node:crypto';
import type { PublicEvent } from '../../shared/types';
import { addDays, isoWeekKey, weekdayIndex, WEEKDAYS_HR_SHORT, zagrebParts } from '../../shared/dates';
import { api, fetchSubscriptions } from './api';
import { sendAll, sendPush, type Sub } from './push';

const args = process.argv.slice(2);
const force = args.includes('--force') || process.env.FORCE === 'true';
const preview = args.includes('--preview');
const SITE = (process.env.SITE_URL ?? 'http://localhost:5173').replace(/\/$/, '');
const BASE = (process.env.API_BASE ?? 'http://localhost:8787').replace(/\/$/, '');

const short = (d: string) => `${WEEKDAYS_HR_SHORT[weekdayIndex(d)]} ${Number(d.slice(8))}.${Number(d.slice(5, 7))}.`;

export function buildDigest(events: PublicEvent[], sub: Pick<Sub, 'prefs' | 'lastDigestHash' | 'lastSentAt' | 'createdAt'>, today: string) {
  const until = addDays(today, 14);
  const weekAgo = addDays(today, -7);
  const mine = events.filter(
    (e) =>
      e.status !== 'cancelled' &&
      e.startDate <= until &&
      (!sub.prefs.categories.length || e.categories.some((c) => sub.prefs.categories.includes(c))),
  );
  // "New" = found since this subscriber's last digest (or since they subscribed; at most a week back for a first digest).
  const since = sub.lastSentAt ?? [sub.createdAt, `${weekAgo}T00:00:00Z`].sort().pop()!;
  const fresh = mine.filter((e) => e.firstSeenAt > since);
  const needReg = mine.filter((e) => e.registrationRequired && !e.registrationFull);
  const hash = createHash('sha256').update(mine.map((e) => `${e.id}${e.startDate}${e.startTime}`).sort().join('|')).digest('hex').slice(0, 16);

  // Nothing new since the last digest → no message at all (never repeat last week's news).
  if (!fresh.length) return null;
  if (hash === sub.lastDigestHash) return null;

  // Highlights: new first, then those needing registration, then soonest; prefer workshops.
  const score = (e: PublicEvent) =>
    (fresh.includes(e) ? 4 : 0) + (e.registrationRequired ? 2 : 0) + (e.categories.some((c) => ['kreativno', 'stem', 'robotika'].includes(c)) ? 1 : 0);
  const picks = [...mine].sort((a, b) => score(b) - score(a) || a.startDate.localeCompare(b.startDate)).slice(0, 3);

  const stats = [
    `🆕 ${fresh.length} ${fresh.length === 1 ? 'novo' : 'novih'}`,
    `📅 ${mine.length} u idućih 14 dana`,
    needReg.length ? `✍️ ${needReg.length} uz prijavu` : null,
  ].filter(Boolean).join(' · ');
  const lines = picks.map((e) => `• ${e.title.length > 48 ? e.title.slice(0, 47) + '…' : e.title} (${short(e.startDate)}${e.startTime ? ' ' + e.startTime : ''})`);

  return {
    hash,
    payload: {
      title: `Dubrovnik za male: ${fresh.length} ${fresh.length === 1 ? 'novo događanje' : 'novih događanja'}`,
      body: [stats, ...lines].join('\n'),
      url: `${SITE}/?od=tjedni-pregled`,
      tag: `digest-${isoWeekKey(today)}`,
    },
  };
}

async function main() {
  const z = zagrebParts();
  const week = isoWeekKey(z.date);
  if (!force && !preview && !(z.weekday === 'Mon' && z.hour >= 8 && z.hour <= 11)) {
    console.log(`Nije vrijeme za tjedni pregled (Zagreb: ${z.weekday} ${z.time}). Preskačem.`);
    return;
  }
  const events = ((await (await fetch(`${BASE}/api/events`)).json()) as { events: PublicEvent[] }).events;
  const subscriptions = await fetchSubscriptions();
  const prevWeek = isoWeekKey(addDays(z.date, -7));

  const report = { sent: [] as { id: string; week: string; hash: string }[], gone: [] as string[], failed: [] as string[] };
  let skipped = 0;
  await sendAll(subscriptions, async (sub) => {
    if (sub.lastDigestWeek === week) return void skipped++;
    if (sub.prefs.frequency === 'biweekly' && sub.lastDigestWeek === prevWeek) return void skipped++;
    const d = buildDigest(events, sub, z.date);
    if (!d) return void skipped++;
    if (preview) return void console.log(`--- ${sub.id}\n${d.payload.title}\n${d.payload.body}`);
    const r = await sendPush(sub, d.payload);
    if (r === 'ok') report.sent.push({ id: sub.id, week, hash: d.hash });
    else if (r === 'gone') report.gone.push(sub.id);
    else report.failed.push(sub.id);
  });
  console.log(`Pretplata: ${subscriptions.length}, poslano: ${report.sent.length}, preskočeno: ${skipped}, nevažeće: ${report.gone.length}, greške: ${report.failed.length}`);
  if (!preview) await api('push-report', { method: 'POST', body: report });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
