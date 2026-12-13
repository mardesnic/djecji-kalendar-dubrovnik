// Centar za djecu, mlade i obitelj Dubrovnik — WordPress "The Events Calendar" REST API.
import type { RawEvent } from '../../../shared/types';
import { addDays } from '../../../shared/dates';
import { decodeEntities, htmlToText } from '../text';
import type { Adapter } from './types';

const BASE = 'https://cdmodubrovnik.hr/wp-json/tribe/events/v1/events';

interface TribeEvent {
  id: number;
  url: string;
  title: string;
  description: string;
  excerpt: string;
  all_day: boolean;
  start_date: string; // "2026-12-16 18:00:00" local
  end_date: string;
  cost: string;
  status: string;
  venue: unknown;
  organizer: unknown;
  categories: { name: string }[];
  tags: { name: string }[];
}

interface TribeResponse {
  events: TribeEvent[];
  total_pages?: number;
  next_rest_url?: string;
}

export function mapTribe(e: TribeEvent): RawEvent {
  const [sd, st] = e.start_date.split(' ');
  const [ed, et] = (e.end_date ?? '').split(' ');
  const venue = e.venue && !Array.isArray(e.venue) ? (e.venue as { venue?: string; address?: string }) : null;
  const orgs = Array.isArray(e.organizer) ? (e.organizer as { organizer?: string }[]) : [];
  const title = decodeEntities(e.title);
  const desc = htmlToText(e.description) || htmlToText(e.excerpt);
  const cancelled = /otkazan/i.test(title);
  const postponed = /odgo[dđ]en/i.test(title);
  return {
    externalId: String(e.id),
    url: e.url,
    title: title.replace(/^\s*(OTKAZANO|ODGOĐENO)\s*[:\-–/]*\s*/i, '').replace(/\s+\/\/\s+/g, ': '),
    description: desc || null,
    startDate: sd,
    startTime: e.all_day ? null : st?.slice(0, 5) ?? null,
    endDate: ed || null,
    endTime: e.all_day ? null : et?.slice(0, 5) ?? null,
    location: venue?.venue ? decodeEntities(venue.venue) : null,
    organizer: orgs[0]?.organizer ? decodeEntities(orgs[0].organizer) : 'Centar za djecu, mlade i obitelj Dubrovnik',
    priceText: e.cost?.trim() ? decodeEntities(e.cost.trim()) : null,
    isFree: null,
    sourceCategories: [...(e.categories ?? []), ...(e.tags ?? [])].map((c) => decodeEntities(c.name)),
    status: cancelled ? 'cancelled' : postponed ? 'postponed' : 'scheduled',
  };
}

export const cdmo: Adapter = {
  id: 'cdmo',
  name: 'Centar za djecu, mlade i obitelj Dubrovnik',
  homepage: 'https://cdmodubrovnik.hr/events/mjesec/',
  kind: 'api',
  priority: 3,
  kidsPrior: 1.5,
  async run(ctx) {
    const from = ctx.today;
    const to = addDays(ctx.today, 120);
    const events: RawEvent[] = [];
    for (let page = 1; page <= 10; page++) {
      const url = `${BASE}?per_page=50&page=${page}&start_date=${from}&end_date=${to}%2023:59:59`;
      const res = await ctx.json<TribeResponse>(url);
      events.push(...(res.events ?? []).map(mapTribe));
      if (!res.next_rest_url || page >= (res.total_pages ?? 1)) break;
    }
    return { events, coverage: { from, to } };
  },
};
