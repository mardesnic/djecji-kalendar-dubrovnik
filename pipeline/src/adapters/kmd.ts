// Kazalište Marina Držića — /raspored/ table (dates without year) + production pages for audience/age.
import * as cheerio from 'cheerio';
import type { RawEvent } from '../../../shared/types';
import { clean, htmlToText, truncate } from '../text';
import type { Adapter } from './types';

const ORIGIN = 'https://kmd.hr';

export interface KmdRow {
  date: string;
  time: string | null;
  type: string;
  stage: string;
  title: string;
  url: string;
  author: string;
  ticketUrl: string | null;
}

/** Infer the year: the schedule runs forward from today, so a month earlier than today's rolls into next year. */
export function inferYear(day: number, month: number, today: string): string {
  const [ty, tm, td] = today.split('-').map(Number);
  let y = ty;
  if (month < tm - 1 || (month === tm - 1 && day < td - 31)) y = ty + 1;
  return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseKmdSchedule(html: string, today: string): KmdRow[] {
  const $ = cheerio.load(html);
  const rows: KmdRow[] = [];
  $('.custom-list-table__row').each((_, el) => {
    const c = $(el).find('.custom-list-table__row__col');
    if (c.length < 6) return;
    const dm = /(\d{1,2})\.(\d{1,2})/.exec(clean(c.eq(0).text()));
    const a = c.eq(5).find('a').first();
    if (!dm || !a.attr('href')) return;
    const time = /(\d{1,2}):(\d{2})/.exec(clean(c.eq(2).text()));
    rows.push({
      date: inferYear(Number(dm[1]), Number(dm[2]), today),
      time: time ? `${time[1].padStart(2, '0')}:${time[2]}` : null,
      type: clean(c.eq(3).text()),
      stage: clean(c.eq(4).text()),
      title: clean(a.text()),
      url: a.attr('href')!,
      author: clean(c.eq(5).children('div').last().text()),
      ticketUrl: c.eq(6).find('a').attr('href') ?? null,
    });
  });
  return rows;
}

export const kmd: Adapter = {
  id: 'kmd',
  name: 'Kazalište Marina Držića',
  homepage: `${ORIGIN}/raspored/`,
  kind: 'html',
  priority: 3,
  kidsPrior: -0.5,
  async run(ctx) {
    const rows = parseKmdSchedule(await ctx.text(`${ORIGIN}/raspored/`), ctx.today).filter((r) => r.date >= ctx.today);
    // one fetch per production; its text decides whether it's for children
    const details = new Map<string, string>();
    for (const url of new Set(rows.map((r) => r.url))) {
      try {
        const $ = cheerio.load(await ctx.text(url));
        details.set(url, htmlToText($('main, article, .entry-content').first().html() ?? ''));
      } catch (e) {
        ctx.log(`predstava nedostupna: ${url} (${(e as Error).message})`);
      }
    }
    const events: RawEvent[] = rows.map((r): RawEvent => {
      const text = details.get(r.url) ?? '';
      const audience = /[^.!?]*namijenjen[ao]?[^.]{0,80}(djec|malim|obitelj)[^.]*\./i.exec(text)?.[0]?.trim() ?? null;
      return {
        externalId: `${r.url.split('/').filter(Boolean).pop()}-${r.date}-${r.time ?? ''}`,
        url: r.url,
        title: r.title,
        description: truncate([audience, r.author].filter(Boolean).join(' ') || text, 600) || null,
        startDate: r.date,
        startTime: r.time,
        location: `Kazalište Marina Držića – ${r.stage}`,
        organizer: 'Kazalište Marina Držića',
        ageText: /od\s+\d{1,2}\s+godin[^.]*/i.exec(audience ?? '')?.[0] ?? null,
        registrationText: r.ticketUrl ? 'Ulaznice: online prodaja (ulaznice.hr) i blagajna kazališta' : null,
        // No ticket link usually means a closed (school/kindergarten) performance — not shown (uncertain).
        needsReview: !r.ticketUrl,
        sourceCategories: ['Kazalište', r.type === 'K' ? 'Koncert' : r.type === 'G' ? 'Gostovanje' : 'Predstava'],
        classifyContext: text.slice(0, 1500),
      };
    });
    const last = events.reduce((m, e) => (e.startDate > m ? e.startDate : m), ctx.today);
    return { events, coverage: { from: ctx.today, to: last } };
  },
};
