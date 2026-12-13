// Dubrovački kinematografi (Kino Sloboda, Visia...): films from "Filmovi za djecu" ×
// the dated daily schedule. One event per film per day, listing all showtimes.
import * as cheerio from 'cheerio';
import type { RawEvent } from '../../../shared/types';
import { addDays } from '../../../shared/dates';
import { clean } from '../text';
import type { Adapter } from './types';

const ORIGIN = 'https://kinematografi.org';
const KIDS = `${ORIGIN}/kutak-za-mlade/filmovi-za-djecu`;
const DAYS = 7;

export function parseKidsFilms(html: string): Map<string, { title: string; age: string | null }> {
  const $ = cheerio.load(html);
  const films = new Map<string, { title: string; age: string | null }>();
  $('article').each((_, el) => {
    const a = $(el).find('a[href^="/program/svi-filmovi/"]').first();
    const slug = a.attr('href');
    if (!slug) return;
    const title = clean($(el).find('h3, h2').first().text()) || clean(a.find('img').attr('alt'));
    const ageTxt = clean($(el).find('p.absolute').first().text()); // "6+ god."
    const age = /(\d{1,2})\s*\+/.exec(ageTxt)?.[1] ?? null;
    films.set(slug, { title, age: age ? `${age}+` : null });
  });
  return films;
}

export function parseDay(html: string, date: string, kids: ReturnType<typeof parseKidsFilms>): RawEvent[] {
  const $ = cheerio.load(html);
  const out: RawEvent[] = [];
  $('article').each((_, el) => {
    const a = $(el).find('h2 a[href^="/program/svi-filmovi/"]').first();
    const slug = a.attr('href');
    if (!slug || !kids.has(slug)) return;
    const film = kids.get(slug)!;
    const chips = $(el).find('span.inline-flex').map((_, s) => clean($(s).text())).get();
    const times = chips.filter((c) => /^\d{1,2}:\d{2}$/.test(c)).sort();
    const halls = [...new Set(chips.filter((c) => /dvorana|kino|ljetno/i.test(c)))];
    if (!times.length) return;
    const genre = clean($(el).find('dt:contains("Žanr")').next('dd').text());
    const synopsis = clean($(el).find('p.line-clamp-4').text());
    const sync = /sinkroniz/i.test($(el).text()) ? 'Sinkronizirano na hrvatski.' : '';
    const titleCase = clean(a.text());
    out.push({
      externalId: `${slug.split('/').pop()}-${date}`,
      url: `${ORIGIN}${slug}`,
      title: `Kino: ${film.title || titleCase}`,
      description: [synopsis, genre ? `Žanr: ${genre}.` : '', sync, times.length > 1 ? `Projekcije: ${times.join(', ')}.` : '']
        .filter(Boolean)
        .join(' '),
      startDate: date,
      startTime: times[0],
      location: halls.length ? `${halls.join(', ')} (Dubrovački kinematografi)` : 'Dubrovački kinematografi',
      organizer: 'Dubrovački kinematografi',
      ageText: film.age ? `${film.age} god. (oznaka kina)` : null,
      priceText: null,
      sourceCategories: ['Film za djecu', genre].filter(Boolean),
      categories: ['kino'],
    });
  });
  return out;
}

export const kino: Adapter = {
  id: 'kino',
  name: 'Dubrovački kinematografi – filmovi za djecu',
  homepage: KIDS,
  kind: 'html',
  priority: 3,
  kidsPrior: 3,
  async run(ctx) {
    const kids = parseKidsFilms(await ctx.text(KIDS));
    if (!kids.size) return { events: [] };
    const events: RawEvent[] = [];
    for (let i = 0; i < DAYS; i++) {
      const date = addDays(ctx.today, i);
      events.push(...parseDay(await ctx.text(`${ORIGIN}/program/tjedni-program?date=${date}`), date, kids));
    }
    return { events, coverage: { from: ctx.today, to: addDays(ctx.today, DAYS - 1) } };
  },
};
