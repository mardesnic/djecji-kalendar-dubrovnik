// Turistička zajednica općine Župa dubrovačka — dubrovnik-riviera.hr news (RSS).
// The board has no working calendar; events are announced as news articles with the date in a
// sentence: "u nedjelju, 13. prosinca 2026. godine, s početkom u 14:00 sati".
// Only articles that name exactly one day are kept; anything ambiguous is left out.
import * as cheerio from 'cheerio';
import type { RawEvent } from '../../../shared/types';
import { MONTHS_HR, isValidDate } from '../../../shared/dates';
import { clean, htmlToText, truncate } from '../text';
import type { Adapter } from './types';

const FEED = 'https://www.dubrovnik-riviera.hr/hr/novosti?format=feed&type=rss';

export interface ZupaItem {
  url: string;
  title: string;
  published: string; // YYYY-MM-DD
  text: string;
}

export function parseZupaFeed(xml: string): ZupaItem[] {
  const $ = cheerio.load(xml, { xml: true });
  return $('item')
    .map((_, el) => {
      const it = $(el);
      const pub = new Date(it.find('pubDate').text());
      return {
        url: clean(it.find('link').text()),
        title: clean(it.find('title').text()),
        published: Number.isNaN(pub.getTime()) ? '' : pub.toISOString().slice(0, 10),
        text: htmlToText(it.find('description').text()),
      };
    })
    .get()
    .filter((i) => i.url && i.title && i.published);
}

const MONTH_RE = MONTHS_HR.join('|');
const DATE_RE = new RegExp(`(\\d{1,2})\\.\\s*(${MONTH_RE})(?:\\s*(\\d{4})\\.?)?`, 'gi');

/**
 * The single event day named in the article, or null when there is none or more than one
 * (e.g. a programme overview or a quiz series). A missing year is taken from the publication
 * date, rolling into the next year when the month is earlier.
 */
export function eventDate(text: string, published: string): string | null {
  const days = new Set<string>();
  for (const m of text.matchAll(DATE_RE)) {
    const month = MONTHS_HR.indexOf(m[2].toLowerCase()) + 1;
    const pubYear = Number(published.slice(0, 4));
    const pubMonth = Number(published.slice(5, 7));
    const year = m[3] ? Number(m[3]) : month < pubMonth ? pubYear + 1 : pubYear;
    days.add(`${year}-${String(month).padStart(2, '0')}-${m[1].padStart(2, '0')}`);
  }
  if (days.size !== 1) return null;
  const [d] = days;
  return isValidDate(d) && d >= published ? d : null;
}

/** "s početkom u 14:00 sati", "u 17 sati", "od 17:30" — only an explicit start time. */
export function eventTime(text: string): string | null {
  const m = /(?:s početkom u|počinje u|početak u|\bu|\bod)\s+(\d{1,2})(?:[:.](\d{2}))?\s*(?:sati|h\b)/i.exec(text)
    ?? /(?:s početkom u|počinje u|početak u)\s+(\d{1,2})[:.](\d{2})/i.exec(text);
  if (!m) return null;
  const h = Number(m[1]);
  if (h > 23) return null;
  return `${String(h).padStart(2, '0')}:${m[2] ?? '00'}`;
}

export function mapZupa(item: ZupaItem): RawEvent | null {
  const startDate = eventDate(item.text, item.published);
  if (!startDate) return null;
  return {
    externalId: item.url.split('/').filter(Boolean).pop() ?? item.url,
    url: item.url,
    title: item.title,
    description: truncate(item.text, 600),
    startDate,
    startTime: eventTime(item.text),
    location: 'Župa dubrovačka',
    organizer: 'Turistička zajednica općine Župa dubrovačka',
    registrationText: /prijav\w* (su )?otvoren|obavezn\w* prijav|potrebn\w* prijav/i.test(item.text) ? 'Potrebna prijava (vidi izvor)' : null,
    status: /otkazan/i.test(item.title) ? 'cancelled' : 'scheduled',
    classifyContext: item.text.slice(0, 1500),
  };
}

export const zupa: Adapter = {
  id: 'zupa',
  name: 'Turistička zajednica Župe dubrovačke',
  homepage: 'https://www.dubrovnik-riviera.hr/hr/novosti',
  kind: 'html',
  priority: 2,
  kidsPrior: -0.5,
  // news, not a calendar: a quiet month legitimately yields nothing
  seasonal: true,
  async run(ctx) {
    const events = parseZupaFeed(await ctx.text(FEED))
      .map(mapZupa)
      .filter((e): e is RawEvent => !!e && e.startDate >= ctx.today);
    // the feed holds only the latest articles, so it never fully covers a date range
    return { events };
  },
};
