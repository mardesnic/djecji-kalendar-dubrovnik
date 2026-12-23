import { describe, expect, it } from 'vitest';
import { classify, extractAge, extractPrice, extractRegistration, PUBLISH_THRESHOLD } from '../src/classify';
import { tidyTitle, titleSimilarity } from '../src/merge';

describe('age', () => {
  it('explicit ranges', () => {
    expect(extractAge('za djecu u dobi od 7 do 13 godina')).toMatchObject({ min: 7, max: 13 });
    expect(extractAge('Radionica za djecu 6-9 god.')).toMatchObject({ min: 6, max: 9 });
    expect(extractAge('namijenjena djeci od 4 godine pa na više')).toMatchObject({ min: 4, max: null });
  });
  it('school grades map to ages and are labelled verbatim', () => {
    expect(extractAge('kod djece (5.-8. razred)')).toMatchObject({ min: 11, max: 15, text: '5.–8. razred OŠ' });
  });
  it('never invents an age', () => expect(extractAge('Kreativna radionica za najmlađe')).toMatchObject({ min: null, max: null, allAges: false }));
});

describe('price & registration', () => {
  it('free only when stated', () => {
    expect(extractPrice('Besplatne prijave uz ograničeni broj polaznika').isFree).toBe(true);
    expect(extractPrice('Kotizacija 15 € po djetetu')).toEqual({ isFree: false, priceText: '15 €' });
    expect(extractPrice('Radionica u knjižnici').isFree).toBeNull();
  });
  it('registration', () => {
    expect(extractRegistration('Besplatne prijave uz ograničeni broj polaznika')).toMatchObject({ required: true, limited: true });
    expect(extractRegistration('Svi mogu sudjelovati, a prijave nisu potrebne.')).toMatchObject({ required: false });
  });
});

describe('relevance', () => {
  const base = { externalId: '1', url: 'x', startDate: '2026-12-20' };
  it('adult nightlife is dropped', () => {
    expect(classify({ ...base, title: 'Zima na 33 i 45: sajam ploča i Vinyl DJ Fest', startTime: '21:00' }, { kidsPrior: 0 }).kidsScore).toBeLessThan(1.5);
  });
  it('kids workshop is published', () => {
    expect(classify({ ...base, title: 'Kreativna radionica za djecu', startTime: '17:00' }, { kidsPrior: 0 }).kidsScore).toBeGreaterThanOrEqual(3);
  });
  it('morning kolenda is published, a restaurant or evening one is not', () => {
    const score = (title: string, startTime: string) => classify({ ...base, title, startTime }, { kidsPrior: -0.5 }).kidsScore;
    expect(score('Tradicionalna kolenda Cavtatske limene glazbe na Badnji dan', '10:30')).toBeGreaterThanOrEqual(PUBLISH_THRESHOLD);
    expect(score('Christmas Eve at Lucia – Dani bakalara, kolende & DJ BOZZO', '10:00')).toBeLessThan(1.5);
    expect(score('Koncert: Dubrovačka kolenda', '20:00')).toBeLessThan(1.5);
  });
  it('a disputed start time is unconfirmed', () => {
    expect(classify({ ...base, title: 'Kolenda', startTime: '10:00', timeDisputed: true }, { kidsPrior: 0 }).unconfirmed).toContain('time');
  });
  it('implausible times are unconfirmed', () => {
    expect(classify({ ...base, title: 'Radionica za djecu', startTime: '05:00', endTime: '18:00' }, { kidsPrior: 0 }).unconfirmed).toContain('time');
  });
  it('aggregator "free" is unconfirmed', () => {
    expect(classify({ ...base, title: 'Radionica za djecu', isFree: true }, { kidsPrior: 0, aggregator: true }).unconfirmed).toContain('price');
  });
});

describe('titles', () => {
  it('tidies all-caps', () => {
    expect(tidyTitle('BLAGDANSKE PRIČAONICE')).toBe('Blagdanske pričaonice');
    expect(tidyTitle('ZTK Grada Dubrovnika: “Svijetleće čestitke”')).toBe('ZTK Grada Dubrovnika: “Svijetleće čestitke”');
  });
  it('matches the same workshop across sources', () => {
    expect(titleSimilarity('Radionica // “Darujem nešto što se ne može zamotati”', 'Tintilinići Dubrovniki: “Darujem nešto što se ne može zamotati”')).toBeGreaterThanOrEqual(0.75);
    expect(titleSimilarity('Radionica // “Vjenčić za bor”', 'Radionica // “Izrada ukrasa za bor od plastike”')).toBeLessThan(0.5);
  });
});

import { buildMorning, buildReminder } from '../src/notify';
import { kindsOrLegacy } from '../../shared/types';
import { normalizeCategories } from '../../shared/taxonomy';
describe('notifications', () => {
  it('a saved "Kazalište i kino" choice becomes both new categories', () => {
    expect(normalizeCategories(['sport', 'kazaliste-kino', 'nepostoji'])).toEqual(['sport', 'kazaliste', 'kino']);
  });
  it('old weekly/biweekly subscriptions keep only the Monday overview', () => {
    expect(kindsOrLegacy({ frequency: 'biweekly', categories: [] } as never)).toEqual(['weekly']);
    expect(kindsOrLegacy({ kinds: ['reminder', 'x', 'new'] } as never)).toEqual(['new', 'reminder']);
    expect(kindsOrLegacy({ kinds: [] } as never)).toEqual([]);
    expect(kindsOrLegacy(undefined)).toEqual(['new', 'weekend', 'reminder']);
  });
  const ev = (id: string, firstSeenAt: string, startDate = '2026-12-16', extra: Record<string, unknown> = {}) => ({
    id, title: `Radionica ${id}`, description: null, startDate, startTime: '17:00', endDate: null, endTime: null, location: 'Knjižnica',
    organizer: null, priceText: null, isFree: null, ageMin: null, ageMax: null, ageText: null, ageGroups: ['nepoznato' as const],
    categories: ['kreativno' as const], registrationRequired: true, limitedSpots: null, registrationText: null, registrationFull: false,
    status: 'scheduled' as const, unconfirmed: [], sources: [], firstSeenAt, updatedAt: firstSeenAt, lastCheckedAt: firstSeenAt, ...extra,
  });
  const all = { kinds: ['new', 'weekend', 'weekly', 'reminder'] as ('new' | 'weekend' | 'weekly' | 'reminder')[], categories: [], favorites: [] as string[] };
  const sub = (prefs = all, lastSentAt: string | null = null) => ({ prefs, lastSentAt, createdAt: '2026-12-01T00:00:00Z' });
  // 2026-12-15 is a Tuesday, 2026-12-18 a Friday, 2026-12-14 a Monday.
  it('new events: only those found since the last morning message', () => {
    const m = buildMorning([ev('a', '2026-12-10T05:00:00Z'), ev('b', '2026-12-15T05:00:00Z')], sub(all, '2026-12-14T07:00:00Z'), '2026-12-15');
    expect(m!.title).toBe('Novo: Radionica b');
    expect(buildMorning([ev('a', '2026-12-10T05:00:00Z')], sub(all, '2026-12-14T07:00:00Z'), '2026-12-15')).toBeNull();
  });
  it('new events respect the chosen categories and the kind switch', () => {
    const e = [ev('b', '2026-12-15T05:00:00Z')];
    expect(buildMorning(e, sub({ ...all, categories: ['sport'] as never }, '2026-12-14T07:00:00Z'), '2026-12-15')).toBeNull();
    expect(buildMorning(e, sub({ ...all, kinds: ['weekend'] }, '2026-12-14T07:00:00Z'), '2026-12-15')).toBeNull();
  });
  it('Friday: weekend plan, with the count of new events', () => {
    const m = buildMorning([ev('a', '2026-12-01T05:00:00Z', '2026-12-19'), ev('b', '2026-12-18T05:00:00Z', '2026-12-22')], sub(all, '2026-12-17T07:00:00Z'), '2026-12-18');
    expect(m!.title).toBe('Ovaj vikend: 1 događanje za djecu');
    expect(m!.body).toContain('Radionica a');
    expect(m!.body).toContain('1 novo događanje');
  });
  it('Friday without weekend events falls back to new events', () => {
    const m = buildMorning([ev('b', '2026-12-18T05:00:00Z', '2026-12-22')], sub(all, '2026-12-17T07:00:00Z'), '2026-12-18');
    expect(m!.title).toBe('Novo: Radionica b');
  });
  it('Monday overview only when something is new', () => {
    const e = [ev('a', '2026-12-01T05:00:00Z'), ev('b', '2026-12-14T05:00:00Z', '2026-12-20')];
    expect(buildMorning(e, sub(all, '2026-12-13T07:00:00Z'), '2026-12-14')!.title).toContain('pregled');
    expect(buildMorning(e, sub(all, '2026-12-14T06:00:00Z'), '2026-12-14')).toBeNull();
  });
  it('evening reminder for saved events starting tomorrow', () => {
    const e = [ev('a', '2026-12-01T05:00:00Z', '2026-12-16'), ev('b', '2026-12-01T05:00:00Z', '2026-12-17')];
    const r = buildReminder(e, sub({ ...all, favorites: ['a', 'b'] }), '2026-12-15');
    expect(r!.title).toBe('Sutra: Radionica a');
    expect(r!.body).toBe('u 17:00 · Knjižnica');
    expect(buildReminder(e, sub({ ...all, favorites: ['b'] }), '2026-12-15')).toBeNull();
    expect(buildReminder(e, sub({ ...all, kinds: ['new'], favorites: ['a'] }), '2026-12-15')).toBeNull();
    expect(buildReminder([ev('a', '2026-12-01T05:00:00Z', '2026-12-16', { status: 'cancelled' })], sub({ ...all, favorites: ['a'] }), '2026-12-15')).toBeNull();
  });
});

import { excerpt } from '../../shared/excerpt';
describe('excerpt', () => {
  it('keeps short text as is', () => {
    expect(excerpt('Kratka radionica za djecu.')).toBe('Kratka radionica za djecu.');
    expect(excerpt('   ')).toBeNull();
  });
  it('keeps whole sentences that fit', () => {
    const t = 'Prva rečenica opisuje radionicu za djecu od pet do osam godina. Druga govori o materijalima koje treba ponijeti. ' + 'Treća je jako duga '.repeat(20);
    const out = excerpt(t)!;
    expect(out).toBe('Prva rečenica opisuje radionicu za djecu od pet do osam godina. Druga govori o materijalima koje treba ponijeti.');
  });
  it('cuts one long sentence at a word boundary', () => {
    const out = excerpt('riječ '.repeat(100))!;
    expect(out.length).toBeLessThanOrEqual(221);
    expect(out.endsWith('riječ…')).toBe(true);
  });
  it('never drops the start of the text when a period is followed by a lowercase word', () => {
    const src =
      'Program “Tip Top TUP” u sklopu Adventa u Gradu 2026. vraća se s brojnim aktivnostima! Većina radionica će biti u prostorima CDMDO (poviše Love Bara), a kreativnosti neće nedostajati! Radionicu vode Amila i Sumejja za djecu u dobi od 7 do 13 godina.';
    const out = excerpt(src)!;
    expect(out.startsWith('Program “Tip Top TUP”')).toBe(true);
    expect(out.length).toBeLessThanOrEqual(221);
  });
});

describe('title says it is for children', () => {
  it('publishes a kids event from a general calendar even when filed under concerts', () => {
    const c = classify(
      { externalId: 'x', url: 'https://x', title: 'Dječji doček Nove godine Minea', startDate: '2026-12-31', startTime: '11:00', sourceCategories: ['Koncerti'] } as never,
      { kidsPrior: -0.5 },
    );
    expect(c.kidsScore).toBeGreaterThanOrEqual(PUBLISH_THRESHOLD);
  });
});
