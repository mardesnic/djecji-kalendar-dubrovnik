// Dubrovačke ljetne igre — dubrovnik-festival.hr/hr/program (summer only, 10 July – 25 August).
// The programme lists each production once ("25. srpnja / subota / 21:00h", no year); its page
// lists all performances. Few are for children, so the production text decides.
import * as cheerio from 'cheerio';
import type { RawEvent } from '../../../shared/types';
import { MONTHS_HR, WEEKDAYS_HR, addDays, isValidDate, weekdayIndex } from '../../../shared/dates';
import { clean, htmlToText, truncate } from '../text';
import type { Adapter } from './types';

const ORIGIN = 'https://www.dubrovnik-festival.hr';
const LIST = `${ORIGIN}/hr/program`;

export interface DljiSlot {
  date: string;
  time: string | null;
  location: string | null;
}

/**
 * "25. srpnja / subota / 21:00h" → date. The year is not printed, so it is the year (around today)
 * in which that day falls on the printed weekday; if none or both match, the slot is dropped.
 */
export function parseSlot(dateText: string, today: string): Omit<DljiSlot, 'location'> | null {
  const t = clean(dateText).toLowerCase();
  const m = new RegExp(`(\\d{1,2})\\.\\s*(${MONTHS_HR.join('|')})\\s*/\\s*(${WEEKDAYS_HR.join('|')})`).exec(t);
  if (!m) return null;
  const mm = String(MONTHS_HR.indexOf(m[2]) + 1).padStart(2, '0');
  const dd = m[1].padStart(2, '0');
  const wd = WEEKDAYS_HR.indexOf(m[3]);
  const y = Number(today.slice(0, 4));
  const fits = [y - 1, y, y + 1].map((yy) => `${yy}-${mm}-${dd}`).filter((d) => isValidDate(d) && weekdayIndex(d) === wd);
  if (fits.length !== 1) return null;
  const tm = /(\d{1,2})[:.](\d{2})\s*h?/.exec(t.slice(m.index + m[0].length));
  return { date: fits[0], time: tm ? `${tm[1].padStart(2, '0')}:${tm[2]}` : null };
}

export function parseDljiList(html: string, today: string): { url: string; title: string; date: string }[] {
  const $ = cheerio.load(html);
  const out: { url: string; title: string; date: string }[] = [];
  $('.events-box').each((_, el) => {
    const box = $(el);
    const href = box.find('a').first().attr('href');
    const slot = parseSlot(box.find('.eb-date').text(), today);
    if (!href || !slot || !/\/program\//.test(href)) return;
    out.push({ url: new URL(href, ORIGIN).toString(), title: clean(box.find('.ebt-title').text()), date: slot.date });
  });
  return out;
}

export function parseDljiDetail(html: string, today: string) {
  const $ = cheerio.load(html);
  const slots: DljiSlot[] = [];
  $('.event-program-box .epb-date').each((_, el) => {
    const s = parseSlot($(el).text(), today);
    if (s) slots.push({ ...s, location: clean($(el).next('.epb-location').text()) || null });
  });
  const text = htmlToText($('.eb-text').first().html());
  // credits and cast come first, separated by "--"; the description is the last block
  // (the EU funding notice at the end is not part of it)
  const parts = text.split(/\n--\n?/).map((p) => p.trim()).filter((p) => p && !/^Financirano sredstvima Europske unije/i.test(p));
  const description = parts.length > 1 ? parts[parts.length - 1] : text;
  return { title: clean($('h1').first().text()), slots, text, description };
}

export const dlji: Adapter = {
  id: 'dlji',
  name: 'Dubrovačke ljetne igre',
  homepage: LIST,
  kind: 'html',
  priority: 3,
  kidsPrior: -1,
  seasonal: true,
  async run(ctx) {
    // the list shows each production's first performance; later ones may still be ahead
    const recent = parseDljiList(await ctx.text(LIST), ctx.today).filter((p) => p.date >= addDays(ctx.today, -45));
    const events: RawEvent[] = [];
    for (const p of new Map(recent.map((r) => [r.url, r])).values()) {
      let d;
      try {
        d = parseDljiDetail(await ctx.text(p.url), ctx.today);
      } catch (e) {
        ctx.log(`predstava nedostupna: ${p.url} (${(e as Error).message})`);
        continue;
      }
      for (const s of d.slots.filter((x) => x.date >= ctx.today)) {
        events.push({
          externalId: `${p.url.split('/').pop()}-${s.date}-${s.time ?? ''}`,
          url: p.url,
          title: d.title || p.title,
          description: truncate(d.description, 600),
          startDate: s.date,
          startTime: s.time,
          location: s.location,
          organizer: 'Dubrovačke ljetne igre',
          sourceCategories: ['Dubrovačke ljetne igre'],
          classifyContext: d.text.slice(0, 2000),
        });
      }
    }
    const last = events.reduce((m, e) => (e.startDate > m ? e.startDate : m), ctx.today);
    return { events, coverage: { from: ctx.today, to: last } };
  },
};
