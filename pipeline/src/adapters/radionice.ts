// radionice.com.hr — national workshop aggregator; schema.org JSON-LD ItemList on the city page.
// Treated as corroboration: lower priority, its "free" flag is not trusted on its own,
// its organizer field is a placeholder.
import * as cheerio from 'cheerio';
import type { RawEvent } from '../../../shared/types';
import { isoToLocal } from '../../../shared/dates';
import { clean } from '../text';
import type { Adapter } from './types';

const LIST = 'https://radionice.com.hr/kalendar/dubrovnik';

/** Items whose start time the organizer contradicts in prose we don't parse. */
const TIME_DISPUTED = new Set([
  'dubrovnik-kolenda-na-staru-godinu-2026-12-31', // 10:00 here, 12:00 in adventugradu.com/novost/265
]);

interface LdEvent {
  '@type': string;
  name: string;
  description?: string;
  startDate: string;
  endDate?: string;
  eventStatus?: string;
  isAccessibleForFree?: boolean;
  url: string;
  location?: { name?: string };
  organizer?: { name?: string; url?: string };
  offers?: { price?: number | string; priceCurrency?: string };
}

export function parseRadionice(html: string): RawEvent[] {
  const $ = cheerio.load(html);
  const out: RawEvent[] = [];
  $('script[type="application/ld+json"]').each((_, s) => {
    let data: { '@type'?: string; itemListElement?: { item: LdEvent }[] };
    try {
      data = JSON.parse($(s).text());
    } catch {
      return;
    }
    if (data['@type'] !== 'ItemList') return;
    for (const { item: e } of data.itemListElement ?? []) {
      if (!e || e['@type'] !== 'Event') continue;
      const s0 = isoToLocal(e.startDate);
      if (!s0) continue;
      const e0 = e.endDate ? isoToLocal(e.endDate) : null;
      const price = e.offers?.price != null ? Number(e.offers.price) : null;
      const org = e.organizer?.name && !/radionice\.com\.hr/i.test(e.organizer.name) ? e.organizer.name : null;
      const externalId = e.url.split('#').pop() ?? e.url;
      out.push({
        externalId,
        timeDisputed: TIME_DISPUTED.has(externalId) || undefined,
        url: e.url,
        title: clean(e.name),
        description: e.description ? clean(e.description) : null,
        startDate: s0.date,
        startTime: s0.time,
        endDate: e0?.date && e0.date !== s0.date ? e0.date : null,
        endTime: e0?.time ?? null,
        location: e.location?.name ?? null,
        organizer: org,
        priceText: price && price > 0 ? `${price} ${e.offers?.priceCurrency === 'EUR' ? '€' : e.offers?.priceCurrency ?? ''}`.trim() : null,
        isFree: e.isAccessibleForFree === true || price === 0 ? true : price && price > 0 ? false : null,
        status: /Cancelled/.test(e.eventStatus ?? '') ? 'cancelled' : /Postponed|Rescheduled/.test(e.eventStatus ?? '') ? 'postponed' : 'scheduled',
      });
    }
  });
  return out;
}

export const radionice: Adapter = {
  id: 'radionice',
  name: 'Radionice.com.hr',
  homepage: LIST,
  kind: 'jsonld',
  priority: 1,
  kidsPrior: 0,
  aggregator: true,
  async run(ctx) {
    // Only the first ~40 items are embedded; we accept partial coverage (its /api/ is disallowed by robots.txt).
    return { events: parseRadionice(await ctx.text(LIST)).filter((e) => (e.endDate ?? e.startDate) >= ctx.today) };
  },
};
