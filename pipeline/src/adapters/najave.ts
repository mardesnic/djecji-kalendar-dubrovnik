// Dubrovački dnevnik, "Najave" — a news section, not a calendar. It covers one-off events whose
// organizers publish only on Facebook (charity races, club events).
// News is noisy, so an article becomes an event only when it names one clear start day, a start
// time and one known venue, and says that something there is meant for children.
// The section lists roughly a week of articles. Within it, a newer article about the same event
// replaces the older one, so a postponed event does not stay on its old date.
import * as cheerio from 'cheerio';
import type { EventStatus, RawEvent } from '../../../shared/types';
import { MONTHS_HR, addDays, isValidDate, isoToLocal, weekdayIndex } from '../../../shared/dates';
import { titleSimilarity } from '../merge';
import { clean, fold, truncate } from '../text';
import type { Adapter } from './types';
import { eventTime } from './zupa';

const ORIGIN = 'https://dubrovackidnevnik.net.hr';
const LIST = `${ORIGIN}/vijesti/najave`;
const MAX_ARTICLES = 40;
/** Longer spans are offers and exhibitions, not an event to turn up to. */
const MAX_SPAN_DAYS = 3;

export interface Article {
  url: string;
  title: string;
  published: string; // YYYY-MM-DD
  text: string;
}

export function parseNajaveList(html: string): string[] {
  const $ = cheerio.load(html);
  const urls = $('a[href*="/vijesti/najave/"]')
    .map((_, a) => new URL($(a).attr('href')!, ORIGIN))
    .get()
    .filter((u) => u.origin === ORIGIN && /^\/vijesti\/najave\/[^/]+$/.test(u.pathname))
    .map((u) => u.origin + u.pathname);
  return [...new Set(urls)];
}

export function parseNajaveArticle(html: string, url: string): Article | null {
  const $ = cheerio.load(html);
  const title = clean($('h1.hero__main-title').first().text());
  const published = isoToLocal(/"datePublished":\s*"([^"]+)"/.exec(html)?.[1] ?? '')?.date;
  $('.article__intro, .article__body').find('script, style').remove();
  const text = $('.article__intro, .article__body p, .article__body li, .article__body h2, .article__body h3')
    .map((_, e) => clean($(e).text()))
    .get()
    .filter(Boolean)
    .join('\n');
  return title && published && text ? { url, title, published, text } : null;
}

const MONTH_RE = MONTHS_HR.join('|');
const RANGE_RE = new RegExp(`(\\d{1,2})\\.\\s*(?:i|do|-|–)\\s*(?:\\p{L}+,?\\s+)?(\\d{1,2})\\.\\s*(${MONTH_RE})`, 'giu');
const DATE_RE = new RegExp(`(\\d{1,2})\\.\\s*(${MONTH_RE})(?:\\s*(\\d{4}))?`, 'gi');
const OLD_DATE_RE = new RegExp(`umjesto\\s+(?:\\p{L}+,?\\s+){0,3}\\d{1,2}\\.\\s*(?:${MONTH_RE})`, 'giu');
const WEEKDAYS = [/ponedjelj\w*/, /utor\w*/, /srijed\w*/, /cetvrt(?:ak|ka)/, /pet(?:ak|ka)/, /subot[aue]/, /nedjelj[aue]/];

/** The day (or short span) of the event; null when the article does not name a clear one. */
export function eventSpan(text: string, published: string): { start: string; end: string | null } | null {
  // "26. i 27. prosinca" → "26. prosinca do 27. prosinca"
  const t = text.replace(OLD_DATE_RE, '').replace(RANGE_RE, '$1. $3 do $2. $3');
  const days = new Map<string, boolean>(); // date → written as an end ("do nedjelje, 27. prosinca")
  for (const m of t.matchAll(DATE_RE)) {
    const month = MONTHS_HR.indexOf(m[2].toLowerCase()) + 1;
    const year = m[3] ? Number(m[3]) : Number(published.slice(0, 4)) + (month < Number(published.slice(5, 7)) - 6 ? 1 : 0);
    const day = `${year}-${String(month).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (!isValidDate(day) || day < published) continue;
    const isEnd = /(?:^|\s)do\s+(?:\p{L}+,?\s+)?$/iu.test(t.slice(Math.max(0, m.index - 25), m.index));
    days.set(day, days.get(day) || isEnd);
  }
  const [start, end, ...more] = [...days.keys()].sort();
  if (more.length) return null;
  if (end) return !days.get(start) && days.get(end) && end <= addDays(start, MAX_SPAN_DAYS - 1) ? { start, end } : null;
  if (start) return days.get(start) ? null : { start, end: null };

  // No date at all: "sutra", or a single weekday, counted from the publication date.
  const f = fold(text);
  if (/\bsutra\b/.test(f)) return { start: addDays(published, 1), end: null };
  const named = WEEKDAYS.flatMap((re, i) => (new RegExp(`\\b(?:u|ove|ovu|svake|svaku) ${re.source}\\b`).test(f) ? [i] : []));
  if (named.length !== 1) return null;
  const ahead = (named[0] - weekdayIndex(published) + 7) % 7;
  return ahead ? { start: addDays(published, ahead), end: null } : null; // same weekday: today or next week?
}

/** "od 10 do 13 sati" states a start too, but only when nothing more explicit does. */
export function startTime(text: string): string | null {
  const explicit = eventTime(text);
  if (explicit) return explicit;
  const m = /\bod\s+(\d{1,2})(?:[:.](\d{2}))?\s*(?:sati\s*)?do\s+\d{1,2}(?:[:.]\d{2})?\s*(?:sat|h\b)/i.exec(text);
  return m && Number(m[1]) <= 23 ? `${m[1].padStart(2, '0')}:${m[2] ?? '00'}` : null;
}

// Patterns run on fold()-ed text.
const VENUES: [RegExp, string][] = [
  [/stadion\w* (u )?lapad\w*|lapadsk\w* (stadion|igralist)\w*/, 'Gradski stadion Lapad'],
  [/\bvojnovicu?\b/, 'Vojnović'],
  [/uval\w* lapad/, 'Uvala Lapad'],
  [/grusk\w* plac\w*|plac\w* u gruzu/, 'Gruška placa'],
  [/\bstradun\w*/, 'Stradun'],
  [/\b(na|od) pil(ama|a)\b/, 'Pile'],
  [/\blazaret\w*/, 'Lazareti'],
  [/\brevelin\w*/, 'Tvrđava Revelin'],
  [/\blovrjen\w*/, 'Tvrđava Lovrjenac'],
  [/kazalist\w* marina drzica/, 'Kazalište Marina Držića'],
  [/gospin\w* polj\w*/, 'Športska dvorana Gospino polje'],
  [/kin\w* slobod\w*/, 'Kino Sloboda'],
  [/\btup(a|u)?\b/, 'TUP'],
  [/park\w* (luja soj|gradac)\w*/, 'Park'],
  [/\bmokosic\w*/, 'Mokošica'],
  [/\bbabin\w* kuk\w*/, 'Babin kuk'],
  [/valamar lacrom\w*/, 'Valamar Lacroma'],
  [/\bsrebreno(m|ga|g)?\b/, 'Srebreno'],
  [/\bcavtat\w*/, 'Cavtat'],
];

/** One known venue: the one in the headline, else the only one in the text. Several mean a programme overview. */
export function venue(title: string, text: string): string | null {
  for (const s of [title, text]) {
    const found = VENUES.filter(([re]) => re.test(fold(s)));
    if (found.length) return found.length === 1 ? found[0][1] : null;
  }
  return null;
}

// Something at the event is for children; "liječenje djece" or "prihod za djecu bez roditelja" is not that.
const FOR_KIDS =
  /\bdjecj\w* (program|sadrzaj|radionic|predstav|tombul|zabav|utrk|igr|kutak|party|dan|maskenbal|docek)\w*|\bza (najmladj\w*|malisan\w*|klince\w*|cijelu obitelj|(male i velike|velike i male))|\bza djecu\b(?! (na lijecenj|bez|s |sa |kojoj|oboljel|u potreb))|\bnajmladj\w* (ce )?(ocekuj|docek|zabavlj)\w*|\banimator\w*|\bobiteljsk\w* (druzenj|program|dan|zabav|utrk)\w*/;
export const forKids = (text: string) => FOR_KIDS.test(fold(text));

const MOVED = /\bodgodj\w*|\bodgadja\w*|\bnovi (datum|termin)\w*|\bpomaknut\w*|\bpromijenio\b/;

function titleStatus(title: string): EventStatus {
  const f = fold(title);
  if (/\botkaz\w*/.test(f)) return 'cancelled';
  return /\bodgodj\w*|\bodgadja\w*/.test(f) && !/\bnovi (datum|termin)/.test(f) ? 'postponed' : 'scheduled';
}

/** Headlines are reworded each time; a name such as "DU24RUN" is enough to recognise the event. */
export function sameStory(a: string, b: string): boolean {
  const names = (s: string) => fold(s).split(' ').filter((w) => w.length > 3 && /[a-z]/.test(w) && /\d/.test(w));
  const B = names(b);
  return names(a).some((n) => B.includes(n)) || titleSimilarity(a, b) >= 0.6;
}

const slug = (url: string) => url.split('/').pop()!;

/** The event an article announces, or the reason why it is not taken. */
export function mapArticle(a: Article): RawEvent | string {
  const all = `${a.title}\n${a.text}`;
  if (!forKids(all)) return 'ništa za djecu';
  const span = eventSpan(all, a.published);
  if (!span) return 'nema jasnog datuma';
  const time = startTime(a.text);
  if (!time) return 'nema vremena početka';
  const location = venue(a.title, a.text);
  if (!location) return 'nema jednog poznatog mjesta';
  return {
    externalId: slug(a.url),
    url: a.url,
    title: a.title,
    description: truncate(a.text, 600),
    startDate: span.start,
    startTime: time,
    endDate: span.end,
    location,
    status: 'scheduled',
    classifyContext: a.text.slice(0, 3000),
  };
}

export function mapNajave(articles: Article[], log: (m: string) => void = () => {}): RawEvent[] {
  let events: RawEvent[] = [];
  for (const a of [...articles].sort((x, y) => x.published.localeCompare(y.published))) {
    const earlier = events.filter((e) => sameStory(e.title, a.title));
    const status = titleStatus(a.title);
    if (status !== 'scheduled') {
      const target = earlier.filter((e) => e.startDate >= a.published).at(-1);
      if (target) {
        target.status = status;
        target.url = a.url;
      }
      continue;
    }
    const ev = mapArticle(a);
    if (typeof ev === 'string') {
      if (ev !== 'ništa za djecu') log(`preskočeno (${ev}): ${a.title}`);
      continue;
    }
    // A weekly event has the same headline and another date; only a stated move replaces the date.
    const moved = MOVED.test(fold(`${a.title} ${a.text}`));
    const replaced = earlier.filter((e) => e.startDate === ev.startDate || moved);
    if (replaced.length) {
      ev.replaces = replaced.flatMap((e) => [e.externalId, ...(e.replaces ?? [])]);
      events = events.filter((e) => !replaced.includes(e));
    }
    events.push(ev);
  }
  return events;
}

export const najave: Adapter = {
  id: 'najave',
  name: 'Dubrovački dnevnik – Najave',
  homepage: LIST,
  kind: 'html',
  priority: 1,
  kidsPrior: -0.5,
  aggregator: true,
  // most weeks have nothing for children
  seasonal: true,
  async run(ctx) {
    const urls = parseNajaveList(await ctx.text(LIST)).slice(0, MAX_ARTICLES);
    const articles: Article[] = [];
    for (const url of urls) {
      try {
        const a = parseNajaveArticle(await ctx.text(url, { retries: 1 }), url);
        if (a) articles.push(a);
      } catch (e) {
        ctx.log(`članak nije dohvaćen: ${(e as Error).message}`);
      }
    }
    // `seasonal` silences the empty-result warning, so a changed page layout must fail loudly here.
    if (!articles.length) throw new Error('nijedan članak nije pročitan – moguća promjena strukture stranice');
    // Articles leave the listing long before the event, so it never covers a date range.
    return { events: mapNajave(articles, ctx.log).filter((e) => (e.endDate ?? e.startDate) >= ctx.today) };
  },
};
