// Turistička zajednica općine Konavle — visit.cavtat-konavle.com/hr/events
// One page lists every upcoming event as a card: "dd.mm.yyyy[ - dd.mm.yyyy]", title, and a teaser
// that starts with "Mjesto, Naselje / HH:MM". Only Cavtat and Čilipi are kept (the rest of Konavle
// is too far out of town). The detail page gives the full text for classification.
import * as cheerio from 'cheerio';
import type { RawEvent } from '../../../shared/types';
import { clean, htmlToText, truncate } from '../text';
import type { Adapter } from './types';

const ORIGIN = 'https://visit.cavtat-konavle.com';
const LIST = `${ORIGIN}/hr/events`;
// \b does not see "Č" as a letter, so use Unicode letter look-arounds
const PLACES = /(?<!\p{L})(Cavtat|Čilipi)(?!\p{L})/u;

export interface KonavleCard {
  url: string;
  title: string;
  startDate: string;
  endDate: string | null;
  startTime: string | null;
  endTime: string | null;
  location: string;
  teaser: string;
}

const iso = (d: string) => {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(d.trim());
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
};
const hm = (h: string, m: string) => `${h.padStart(2, '0')}:${m}`;

/** Cards in Cavtat or Čilipi whose teaser states the venue ("Mjesto, Naselje / 11:30"). */
export function parseKonavle(html: string): KonavleCard[] {
  const $ = cheerio.load(html);
  const out: KonavleCard[] = [];
  $('.card-body').each((_, el) => {
    const body = $(el);
    const a = body.find('h4 a').first();
    const href = a.attr('href');
    const [from, to] = clean(body.find('.text-default').first().text()).split(/\s+-\s+/);
    const startDate = from ? iso(from) : null;
    if (!href || !startDate) return;
    const teaser = clean(body.find('.card-text').first().text());
    // the venue is the part before " / "; without it we can't tell where the event is
    const slash = teaser.indexOf(' / ');
    if (slash < 0) return;
    const location = teaser.slice(0, slash).trim();
    if (!PLACES.test(location)) return;
    const t = /^(\d{1,2}):(\d{2})(?:\s*[–-]\s*(\d{1,2}):(\d{2}))?/.exec(teaser.slice(slash + 3));
    const endDate = to ? iso(to) : null;
    out.push({
      url: new URL(href, ORIGIN).toString(),
      title: clean(a.text()),
      startDate,
      endDate: endDate && endDate !== startDate ? endDate : null,
      startTime: t ? hm(t[1], t[2]) : null,
      endTime: t?.[3] ? hm(t[3], t[4]) : null,
      location,
      teaser,
    });
  });
  return out;
}

/** Full text of a detail page, without the date/map line. */
export function parseKonavleDetail(html: string): string {
  const $ = cheerio.load(html);
  const body = $('article .card-body.p-0').first().clone();
  body.find('p.fw-bold').first().remove();
  return htmlToText(body.html());
}

export const konavle: Adapter = {
  id: 'konavle',
  name: 'Turistička zajednica Konavala',
  homepage: LIST,
  kind: 'html',
  priority: 2,
  kidsPrior: -0.5,
  // Cavtat and Čilipi alone can have a quiet month; an empty page is caught below instead
  seasonal: true,
  async run(ctx) {
    const html = await ctx.text(LIST);
    if (!cheerio.load(html)('.card-body h4 a').length) throw new Error('popis događanja je prazan – moguća promjena strukture stranice');
    const cards = parseKonavle(html).filter((c) => (c.endDate ?? c.startDate) >= ctx.today);
    const events: RawEvent[] = [];
    for (const c of cards) {
      let text = c.teaser;
      try {
        text = parseKonavleDetail(await ctx.text(c.url)) || c.teaser;
      } catch (e) {
        ctx.log(`detalj nedostupan: ${c.url} (${(e as Error).message})`);
      }
      // the detail text repeats the "venue / time" line first; the description starts after it
      const description = text.replace(/^[^\n]*\s\/\s[^\n]*\n?/, '').trim() || text;
      events.push({
        externalId: /\/events\/(\d+)/.exec(c.url)?.[1] ?? c.url,
        url: c.url,
        title: c.title,
        description: truncate(description, 600),
        startDate: c.startDate,
        startTime: c.startTime,
        endDate: c.endDate,
        endTime: c.endTime,
        location: c.location,
        organizer: null,
        status: /otkazan/i.test(c.title) ? 'cancelled' : 'scheduled',
        classifyContext: text.slice(0, 1500),
      });
    }
    const last = events.reduce((m, e) => ((e.endDate ?? e.startDate) > m ? (e.endDate ?? e.startDate) : m), ctx.today);
    return { events, coverage: { from: ctx.today, to: last } };
  },
};
