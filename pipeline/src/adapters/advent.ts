// Advent u Gradu — official "Dječji program" (seasonal, Dec–Jan).
// The program page loads 4 items at a time from the same endpoint its "Učitaj još" button uses.
import * as cheerio from 'cheerio';
import type { RawEvent } from '../../../shared/types';
import { clean } from '../text';
import type { Adapter } from './types';

const ORIGIN = 'https://adventugradu.com';
const PAGE = `${ORIGIN}/program/1/djecji-program`;
const LOAD = `${ORIGIN}/admin/api/program_dogadaj/load.php`;

export function parseAdvent(html: string): RawEvent[] {
  const $ = cheerio.load(html);
  const out: RawEvent[] = [];
  $('.datum').each((_, el) => {
    // each item: .datum, .termin, .mjesto, .naslov, .opis, .opsirnije[id]
    const item = $(el).parent();
    const datum = clean($(el).text());
    const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(datum);
    if (!m) return;
    const date = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    // "17:30 Tvrđava Lovrjenac" — time prefixes the venue
    const mjestoRaw = clean(item.find('.mjesto').first().text());
    const tm = /^(\d{1,2})[:.](\d{2})\s*/.exec(mjestoRaw);
    const title = clean(item.find('.naslov').first().text());
    if (!title) return;
    const opis = clean(item.find('.opis').first().text());
    const mjesto = (tm ? mjestoRaw.slice(tm[0].length) : mjestoRaw).trim() || null;
    const id = item.find('.opsirnije').attr('id') ?? `${date}-${title}`;
    const closed = /zatvorenog tipa/i.test(opis);
    out.push({
      externalId: id,
      url: `${PAGE}#dogadaj-${id}`,
      title,
      description: opis || null,
      startDate: date,
      startTime: tm ? `${tm[1].padStart(2, '0')}:${tm[2]}` : null,
      location: mjesto,
      organizer: 'Advent u Gradu (Grad Dubrovnik)',
      sourceCategories: ['Dječji program', 'Advent'],
      closed,
      status: /otkazan/i.test(`${title} ${opis}`) ? 'cancelled' : 'scheduled',
    });
  });
  return out;
}

export const advent: Adapter = {
  id: 'advent',
  name: 'Advent u Gradu – Dječji program',
  homepage: PAGE,
  kind: 'html',
  priority: 3,
  kidsPrior: 4,
  seasonal: true,
  async run(ctx) {
    const first = await ctx.text(PAGE);
    if (/Stranica nije prona/i.test(first)) return { events: [] };
    const total = Number(/let ukupno = (\d+)/.exec(first)?.[1] ?? 0);
    const events = parseAdvent(first);
    for (let index = 1; index * 4 < Math.min(total, 400); index++) {
      const chunk = await ctx.text(LOAD, {
        method: 'POST',
        body: `index=${index}&jezik=1&id_program_dogadaj_kategorija=1`,
        headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', 'x-requested-with': 'XMLHttpRequest' },
      });
      const parsed = parseAdvent(chunk);
      if (!parsed.length) break;
      events.push(...parsed);
    }
    const upcoming = events.filter((e) => e.startDate >= ctx.today);
    const last = upcoming.reduce((m, e) => (e.startDate > m ? e.startDate : m), ctx.today);
    return { events: upcoming, coverage: total && events.length >= total * 0.9 ? { from: ctx.today, to: last } : undefined };
  },
};
