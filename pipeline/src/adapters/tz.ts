// Turistička zajednica grada Dubrovnika — kalendar.dubrovnik.hr → experiencedubrovnik.com
// The listing page renders every upcoming event as <li class="kal-k"> with data attributes.
import * as cheerio from 'cheerio';
import type { RawEvent } from '../../../shared/types';
import { clean } from '../text';
import type { Adapter } from './types';

const ORIGIN = 'https://experiencedubrovnik.com';
const LIST = `${ORIGIN}/hr/kalendar-dogadanja`;

/** Google Calendar link "dates=20261231T110000/20261231T130000" → end date/time */
function gcalDates(href: string | undefined) {
  if (!href) return null;
  const m = /dates=(\d{8})(?:T(\d{4}))?\d*\/(\d{8})(?:T(\d{4}))?/.exec(decodeURIComponent(href.replace(/&amp;/g, '&')));
  if (!m) return null;
  const d = (s: string) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  const t = (s?: string) => (s ? `${s.slice(0, 2)}:${s.slice(2, 4)}` : null);
  return { startDate: d(m[1]), startTime: t(m[2]), endDate: d(m[3]), endTime: t(m[4]) };
}

export function parseTz(html: string, today: string): RawEvent[] {
  const $ = cheerio.load(html);
  const out: RawEvent[] = [];
  const seen = new Set<string>();
  $('li.kal-k').each((_, el) => {
    const li = $(el);
    const a = li.find('h3 a').first();
    const href = a.attr('href');
    const title = clean(a.text());
    const od = li.attr('data-od');
    if (!href || !title || !od) return;
    const url = new URL(href, ORIGIN).toString();
    const id = /\/dogadanja\/(\d+)/.exec(href)?.[1] ?? href;
    // recurring events share an id with a date suffix in the URL → key on URL
    if (seen.has(url)) return;
    seen.add(url);
    const metas = li.find('.kal-k-meta > span').map((_, s) => clean($(s).text())).get();
    const time = metas.find((m) => /^\d{1,2}:\d{2}$/.test(m)) ?? null;
    const location = metas.find((m) => !/^\d{1,2}:\d{2}/.test(m)) ?? null;
    const g = gcalDates(li.find('a.kal-ik[href*="calendar.google.com"]').attr('href'));
    const doDate = li.attr('data-do') || null;
    const endDate = doDate && doDate !== od ? doDate : g?.endDate && g.endDate !== od ? g.endDate : null;
    // A multi-day exhibition that started earlier is still relevant until it ends.
    if ((endDate ?? od) < today) return;
    // gcal "T000000" placeholders mean "no time"
    const endTime = g?.endTime && g.endTime !== '00:00' ? g.endTime : null;
    out.push({
      externalId: href.split('/').pop() ?? id,
      url,
      title,
      description: null,
      startDate: od,
      startTime: time ? time.padStart(5, '0') : null,
      endDate,
      endTime: endTime && time && endTime !== time ? endTime : null,
      location,
      organizer: null,
      sourceCategories: [clean(li.find('.kal-k-kat').text())].filter(Boolean),
      status: /otkazan/i.test(title) ? 'cancelled' : 'scheduled',
    });
  });
  return out;
}

export const tz: Adapter = {
  id: 'tz',
  name: 'Turistička zajednica grada Dubrovnika',
  homepage: 'https://kalendar.dubrovnik.hr/',
  kind: 'html',
  priority: 2,
  kidsPrior: -0.5,
  async run(ctx) {
    const events = parseTz(await ctx.text(LIST), ctx.today);
    const last = events.reduce((m, e) => (e.startDate > m ? e.startDate : m), ctx.today);
    return { events, coverage: { from: ctx.today, to: last } };
  },
};
