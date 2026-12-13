// Dubrovačke knjižnice — server-rendered DNN/EasyDNN calendar list + detail pages.
import * as cheerio from 'cheerio';
import type { RawEvent } from '../../../shared/types';
import { addDays, MONTHS_HR_NOM } from '../../../shared/dates';
import { clean, htmlToText } from '../text';
import type { Adapter } from './types';

const LIST = 'https://www.dkd.hr/kalendar-doga%C4%91anja';

/** "16.12. / 18:00" + year → {date, time} */
function parseDkdStamp(s: string, year: number): { date: string; time: string | null } | null {
  const m = /(\d{1,2})\.(\d{1,2})\.(?:(\d{4})\.?)?\s*(?:\/\s*(\d{1,2}):(\d{2}))?/.exec(s);
  if (!m) return null;
  const y = m[3] ? Number(m[3]) : year;
  const date = `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return { date, time: m[4] ? `${m[4].padStart(2, '0')}:${m[5]}` : null };
}

export function parseDkdList(html: string): (RawEvent & { _needsDetail: boolean })[] {
  const $ = cheerio.load(html);
  const out: (RawEvent & { _needsDetail: boolean })[] = [];
  $('.edn-item article').each((_, el) => {
    const a = $(el).find('a.c-item__link-title').first();
    const url = a.attr('href');
    const title = clean(a.text());
    if (!url || !title) return;
    const yearTxt = clean($(el).find('.c-item-year').text());
    const monthTxt = clean($(el).find('.c-item-month').text()).toLowerCase();
    let year = Number(yearTxt) || new Date().getFullYear();
    const startTxt = clean($(el).find('.c-item-event-date__start').text());
    const endTxt = clean($(el).find('.c-item-event-date__end').text());
    const start = parseDkdStamp(startTxt, year);
    if (!start) return;
    // year belongs to the start month; an end in January after a December start rolls over
    const end = parseDkdStamp(endTxt, year);
    if (end && end.date < start.date) end.date = `${year + 1}${end.date.slice(4)}`;
    void monthTxt; void MONTHS_HR_NOM;
    const id = /edn-title-(\d+)/.exec(a.attr('id') ?? '')?.[1] ?? url;
    out.push({
      externalId: id,
      url,
      title,
      description: clean($(el).find('.c-item-description').text()) || null,
      startDate: start.date,
      startTime: start.time,
      endDate: end?.date ?? null,
      endTime: end?.time ?? null,
      location: null,
      organizer: 'Dubrovačke knjižnice',
      _needsDetail: true,
    });
  });
  return out;
}

/** Detail page: full article text; venue is usually mentioned in the text ("Ogranak Lapad"...). */
export function parseDkdDetail(html: string): { description: string | null } {
  const $ = cheerio.load(html);
  const main = $('.c-article-detail__main-col').first();
  main.find('.c-article-detail-share, .c-article-detail__title, script, style').remove();
  const body = main.html() ?? $('article').first().html();
  const text = htmlToText(body);
  return { description: text || null };
}

const BRANCHES = [
  'Ogranak Lapad', 'Ogranak Gruž', 'Ogranak Mokošica', 'Ogranak Ston', 'Ogranak Marin Držić',
  'Narodna knjižnica Grad', 'Knjižnica Grad', 'Ogranak Ploče',
];

export const dkd: Adapter = {
  id: 'dkd',
  name: 'Dubrovačke knjižnice',
  homepage: 'https://www.dkd.hr/kalendar-doga%C4%91anja',
  kind: 'html',
  priority: 3,
  kidsPrior: 0.5,
  async run(ctx) {
    const items = parseDkdList(await ctx.text(LIST));
    const horizon = addDays(ctx.today, 90);
    const events: RawEvent[] = [];
    for (const { _needsDetail, ...ev } of items) {
      const last = ev.endDate ?? ev.startDate;
      if (last < ctx.today) continue; // past → skip (no detail fetch)
      if (_needsDetail && ev.startDate <= horizon) {
        try {
          const d = parseDkdDetail(await ctx.text(encodeURI(decodeURI(ev.url))));
          if (d.description && d.description.length > (ev.description?.length ?? 0)) ev.description = d.description;
        } catch (e) {
          ctx.log(`detalj nedostupan: ${ev.url} (${(e as Error).message})`);
        }
      }
      const hay = `${ev.title} ${ev.description ?? ''}`;
      const branch = BRANCHES.find((b) => hay.toLowerCase().includes(b.toLowerCase()));
      ev.location = branch ? `Dubrovačke knjižnice – ${branch.replace(/^Ogranak /, 'ogranak ')}` : 'Dubrovačke knjižnice';
      events.push(ev);
    }
    // The list only shows the latest announcements, so we don't claim full coverage.
    return { events };
  },
};
