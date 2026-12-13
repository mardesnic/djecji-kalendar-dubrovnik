// CineStar Dubrovnik – Dvori Lapad. One server-rendered page lists every film with its screenings for the
// coming ~10 days. Kids' films = animated films with dubbed (SINK) screenings; one event per film per day.
import * as cheerio from 'cheerio';
import type { RawEvent } from '../../../shared/types';
import { clean } from '../text';
import type { Adapter } from './types';

const PAGE = 'https://cinestarcinemas.hr/dubrovnik-dvori-lapad';
const VENUE = 'CineStar Dvori Lapad';

/** "DANAS, 13.12." / "utorak 15.12." → YYYY-MM-DD (the year rolls over in January). */
export function dayToDate(label: string, today: string): string | null {
  const m = /(\d{1,2})\.(\d{1,2})\./.exec(label);
  if (!m) return null;
  const [d, mo] = [Number(m[1]), Number(m[2])];
  if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
  const [y, tm] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  const year = mo < tm - 6 ? y + 1 : y;
  return `${year}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function parseCinestar(html: string, today: string): RawEvent[] {
  const $ = cheerio.load(html);
  const out: RawEvent[] = [];
  $('.movie-item').each((_, el) => {
    const item = $(el);
    if (!/animiran/i.test(item.attr('data-genre') ?? '')) return;
    const link = item.find('.movie-desc > a[href]').first();
    const url = link.attr('href');
    const h2 = link.find('h2').clone();
    h2.find('span').remove(); // "Pretpremijera", "Pretprodaja"
    const title = clean(h2.text());
    if (!url || !title) return;
    const synopsis = clean(item.find('.movie-desc > p').first().text());
    // The cinema's rating badge, e.g. <img alt="Iznad 12 godina">; animated films usually have none.
    const ageAlt = item.find('span.age img').attr('alt') ?? '';
    const age = /(\d{1,2})\s*godin/i.exec(ageAlt)?.[1] ?? null;
    const slug = url.split('/').filter(Boolean).slice(-2).join('-');
    item.find('.day-wrapper').each((_, dw) => {
      const date = dayToDate(clean($(dw).find('.day').first().text()), today);
      if (!date || date < today) return;
      const perfs = $(dw)
        .find('a.perf:not(.disabled)') // disabled = already started or sold out
        .filter((_, p) => /SINK/.test($(p).attr('data-format') ?? ''))
        .map((_, p) => ({ time: clean($(p).find('.time').text()), d3: /3D/.test($(p).attr('data-format') ?? '') }))
        .get()
        .filter((p) => /^\d{1,2}:\d{2}$/.test(p.time))
        .sort((a, b) => a.time.localeCompare(b.time));
      if (!perfs.length) return;
      const times = perfs.map((p) => p.time + (p.d3 ? ' (3D)' : ''));
      out.push({
        externalId: `${slug}-${date}`,
        url,
        title: `Kino: ${title}`,
        description: [synopsis, 'Animirani film, sinkronizirano na hrvatski.', times.length > 1 ? `Projekcije: ${times.join(', ')}.` : '']
          .filter(Boolean)
          .join(' '),
        startDate: date,
        startTime: perfs[0].time,
        location: VENUE,
        organizer: 'CineStar',
        ageText: age ? `${age}+ god. (oznaka kina)` : null,
        priceText: null,
        sourceCategories: ['Film za djecu', 'Animirani'],
        categories: ['kino'],
      });
    });
  });
  return out;
}

export const cinestar: Adapter = {
  id: 'cinestar',
  name: 'CineStar Dvori Lapad – animirani filmovi',
  homepage: PAGE,
  kind: 'html',
  priority: 3,
  kidsPrior: 3,
  async run(ctx) {
    const html = await ctx.text(PAGE);
    if (!html.includes('movie-item')) throw new Error('nema popisa filmova – moguća promjena strukture stranice');
    const events = parseCinestar(html, ctx.today);
    const last = events.map((e) => e.startDate).sort().pop();
    return { events, coverage: last ? { from: ctx.today, to: last } : undefined };
  },
};
