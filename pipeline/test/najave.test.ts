import { describe, expect, it } from 'vitest';
import type { RawEvent } from '../../shared/types';
import { eventSpan, forKids, mapArticle, mapNajave, parseNajaveArticle, parseNajaveList, startTime, venue, type Article } from '../src/adapters/najave';
import { classify, PUBLISH_THRESHOLD } from '../src/classify';
import { merge, type State } from '../src/merge';

// Texts are our own, modelled on real announcements.
const art = (o: Partial<Article>): Article => ({
  url: 'https://dubrovackidnevnik.net.hr/vijesti/najave/utrka-nova',
  title: 'TRK24 na Stjepandan okuplja sugrađane',
  published: '2026-12-23',
  text: 'Prvotni termin je odgođen zbog lošeg vremena.\nProgram počinje u 10 sati u subotu, 26. prosinca na stadionu Lapad. Trči se do nedjelje, 27. prosinca u 11 sati.\nNajmlađe očekuju animatori.',
  ...o,
});
const OLD = art({
  url: 'https://dubrovackidnevnik.net.hr/vijesti/najave/utrka-stara', title: 'Humanitarna utrka TRK24 u Lapadu', published: '2026-12-15',
  text: 'Program počinje u 10 sati u subotu, 19. prosinca na stadionu Lapad. Najmlađe očekuju animatori.',
});

describe('najave: page parsing', () => {
  it('lists each article once and ignores other sections', () => {
    const html = '<a href="/vijesti/najave">x</a><a href="/vijesti/najave/a-b"></a><a href="/vijesti/najave/a-b?x=1"></a><a href="/vijesti/crna/c"></a>';
    expect(parseNajaveList(html)).toEqual(['https://dubrovackidnevnik.net.hr/vijesti/najave/a-b']);
  });
  it('reads title, publication day and text', () => {
    const html = '<script type="application/ld+json">{"datePublished": "2026-12-23T11:55:10+0100"}</script><h1 class="hero__main-title">Naslov &#039;A&#039;</h1><div class="article__intro">Uvod</div><div class="article__body"><p>Tekst</p><script>x</script></div>';
    expect(parseNajaveArticle(html, 'u')).toEqual({ url: 'u', title: "Naslov 'A'", published: '2026-12-23', text: 'Uvod\nTekst' });
  });
});

describe('najave: what counts as an event', () => {
  it('takes an event that runs into the next day', () => {
    const e = mapArticle(art({})) as RawEvent;
    expect(e).toMatchObject({ startDate: '2026-12-26', endDate: '2026-12-27', startTime: '10:00', location: 'Gradski stadion Lapad' });
    expect(classify(e, { kidsPrior: -0.5, aggregator: true }).kidsScore).toBeGreaterThanOrEqual(PUBLISH_THRESHOLD);
  });
  it('needs one clear day', () => {
    const p = '2026-12-17';
    expect(eventSpan('19. i 20. prosinca', p)).toEqual({ start: '2026-12-19', end: '2026-12-20' });
    expect(eventSpan('od 17. do 24. prosinca', p)).toBeNull(); // an offer
    expect(eventSpan('19. prosinca koncert, 21. prosinca predstava', p)).toBeNull();
    expect(eventSpan('prijave do 15. siječnja', p)).toBeNull(); // a deadline
    expect(eventSpan('umjesto u subotu, 19. prosinca, bit će 26. prosinca', p)).toEqual({ start: '2026-12-26', end: null });
    expect(eventSpan('3. siječnja', p)?.start).toBe('2027-01-03');
  });
  it('counts a single weekday from the publication day', () => {
    expect(eventSpan('kao i svake nedjelje', '2026-12-19')?.start).toBe('2026-12-20');
    expect(eventSpan('u nedjelju', '2026-12-20')).toBeNull(); // today or next week?
    expect(eventSpan('u subotu i u nedjelju', '2026-12-17')).toBeNull();
  });
  it('needs a time and one known venue', () => {
    expect(startTime('od 10 do 13 sati')).toBe('10:00');
    expect(startTime('tijekom dana')).toBeNull();
    expect(venue('Zabava na Vojnoviću', 'pa na Stradun')).toBe('Vojnović');
    expect(venue('Program', 'na Stradunu i u Uvali Lapad')).toBeNull();
  });
  it('children as beneficiaries are not an audience', () => {
    expect(forKids('Koncert za djecu na liječenju, prihod obiteljima djece')).toBe(false);
    expect(forKids('Dječja tombula')).toBe(true);
  });
});

describe('najave: newer article about the same event', () => {
  it('replaces the old date when the event was moved', () => {
    const l = mapNajave([art({}), OLD]);
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ startDate: '2026-12-26', replaces: ['utrka-stara'] });
  });
  it('keeps both dates of a weekly event', () => {
    const w = (published: string, d: number) => art({ url: `https://x/${d}`, published, title: 'Nedjelja za najmlađe uz ples', text: `U nedjelju, ${d}. prosinca u 10 sati na Vojnoviću.` });
    expect(mapNajave([w('2026-12-12', 20), w('2026-12-13', 27)])).toHaveLength(2);
  });
  it('marks a cancelled or postponed event', () => {
    const n = (title: string) => mapNajave([OLD, art({ title, published: '2026-12-18', text: 'Novi termin bit će objavljen.' })])[0];
    expect(n('Odgađa se utrka TRK24')).toMatchObject({ startDate: '2026-12-19', status: 'postponed' });
    expect(n('Utrka TRK24 je otkazana').status).toBe('cancelled');
  });

  const A = { id: 'najave', name: 'Najave', priority: 1 as const, kidsPrior: -0.5, aggregator: true };
  const run = (s: State, events: RawEvent[], day: string, adapter: { id: string; name: string; priority: 1 | 2 | 3; kidsPrior: number } = A) => {
    const cs = merge(s, [{ adapter, ok: true, result: { events } }], `${day}T05:00:00Z`, day);
    const put = <T,>(old: T[], next: T[], k: (x: T) => string) => [...new Map([...old, ...next].map((x) => [k(x), x])).values()];
    return { cs, state: { events: put(s.events, cs.events, (e) => e.id), items: put(s.items, cs.items, (i) => i.key) } as State };
  };
  it('moves the stored event and keeps its id, also after the old article is gone', () => {
    const d1 = run({ events: [], items: [] }, mapNajave([OLD]), '2026-12-16');
    const d2 = run(d1.state, mapNajave([OLD, art({ published: '2026-12-18' })]), '2026-12-18');
    expect(d2.cs.changes.map((c) => c.kind)).toEqual(['rescheduled']);
    const d3 = run(d2.state, mapNajave([art({ published: '2026-12-18' })]), '2026-12-19');
    for (const s of [d2.state, d3.state]) {
      expect(s.events).toHaveLength(1);
      expect(s.events[0]).toMatchObject({ id: d1.state.events[0].id, startDate: '2026-12-26', endDate: '2026-12-27', visibility: 'public', unconfirmed: [] });
    }
  });
  it('does not move an event that another source still lists on the old date', () => {
    const old = mapNajave([OLD]);
    const tz = { id: 'tz', name: 'TZ', priority: 2 as const, kidsPrior: 0 };
    const d1 = run({ events: [], items: [] }, old, '2026-12-16');
    const d2 = run(d1.state, [{ ...old[0], externalId: 'tz1' }], '2026-12-16', tz);
    const d3 = run(d2.state, mapNajave([OLD, art({ published: '2026-12-18' })]), '2026-12-18');
    expect(d3.state.events.map((e) => e.startDate).sort()).toEqual(['2026-12-19', '2026-12-26']);
  });
});
