// Zajednica tehničke kulture Dubrovnik (also publishes Informatički klub Futura's events).
// Same "The Events Calendar" REST API as CDMO; the theme prints PHP warnings before the JSON.
// robots.txt: Crawl-delay 30 → we make a single request per run.
import { addDays } from '../../../shared/dates';
import type { Adapter } from './types';
import { mapTribe } from './cdmo';

export const ztk: Adapter = {
  id: 'ztk',
  name: 'Zajednica tehničke kulture Dubrovnik (i Futura)',
  homepage: 'https://ztk-du.hr/kalendar/',
  kind: 'api',
  priority: 3,
  kidsPrior: 1,
  async run(ctx) {
    const from = ctx.today;
    const to = addDays(ctx.today, 120);
    const raw = await ctx.text(
      `https://ztk-du.hr/wp-json/tribe/events/v1/events?per_page=50&start_date=${from}&end_date=${to}%2023:59:59`,
    );
    const start = raw.indexOf('{"');
    if (start < 0) throw new Error('ZTK: odgovor ne sadrži JSON');
    const data = JSON.parse(raw.slice(start)) as { events: Parameters<typeof mapTribe>[0][] };
    const events = (data.events ?? []).map((e) => {
      const ev = mapTribe(e);
      ev.organizer = 'Zajednica tehničke kulture Dubrovnik';
      const venue = e.venue && !Array.isArray(e.venue) ? (e.venue as { city?: string }) : null;
      if (venue?.city && ev.location && !ev.location.includes(venue.city)) ev.location = `${ev.location}, ${venue.city}`;
      // Guest workshops held inside a school are not open to the public.
      if (/^gostuju[cć]a radionica/i.test(ev.title) || /^O[ŠS]\s/i.test(ev.location ?? '')) ev.closed = true;
      return ev;
    });
    return { events, coverage: { from, to } };
  },
};
