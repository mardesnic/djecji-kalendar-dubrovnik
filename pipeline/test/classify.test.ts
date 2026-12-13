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

import { buildDigest } from '../src/digest';
describe('digest', () => {
  const ev = (id: string, firstSeenAt: string, startDate = '2026-12-16') => ({
    id, title: `Radionica ${id}`, description: null, startDate, startTime: '17:00', endDate: null, endTime: null, location: null,
    organizer: null, priceText: null, isFree: null, ageMin: null, ageMax: null, ageText: null, ageGroups: ['nepoznato' as const],
    categories: ['kreativno' as const], registrationRequired: true, limitedSpots: null, registrationText: null, registrationFull: false,
    status: 'scheduled' as const, unconfirmed: [], sources: [], firstSeenAt, updatedAt: firstSeenAt, lastCheckedAt: firstSeenAt,
  });
  const prefs = { frequency: 'weekly' as const, categories: [] };
  it('counts only events found after subscribing / last digest', () => {
    const d = buildDigest([ev('a', '2026-12-10T05:00:00Z'), ev('b', '2026-12-13T05:00:00Z')], { prefs, lastDigestHash: null, lastSentAt: null, createdAt: '2026-12-12T10:00:00Z' }, '2026-12-14');
    expect(d!.payload.title).toContain('1 novo');
  });
  it('does not repeat an unchanged digest', () => {
    const events = [ev('a', '2026-12-10T05:00:00Z')];
    const d1 = buildDigest(events, { prefs, lastDigestHash: null, lastSentAt: null, createdAt: '2026-12-01T00:00:00Z' }, '2026-12-14')!;
    expect(buildDigest(events, { prefs, lastDigestHash: d1.hash, lastSentAt: '2026-12-14T07:00:00Z', createdAt: '2026-12-01T00:00:00Z' }, '2026-12-14')).toBeNull();
  });
  it('sends nothing when nothing is new since the last digest', () => {
    expect(buildDigest([ev('a', '2026-11-01T00:00:00Z')], { prefs, lastDigestHash: null, lastSentAt: '2026-12-07T07:00:00Z', createdAt: '2026-11-01T00:00:00Z' }, '2026-12-14')).toBeNull();
  });
  it('a biweekly subscriber still hears about events found in the week without a digest', () => {
    const d = buildDigest([ev('a', '2026-12-03T05:00:00Z')], { prefs: { ...prefs, frequency: 'biweekly' }, lastDigestHash: null, lastSentAt: '2026-11-30T07:00:00Z', createdAt: '2026-11-01T00:00:00Z' }, '2026-12-14');
    expect(d!.payload.title).toContain('1 novo');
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
