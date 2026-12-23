import { describe, expect, it } from 'vitest';
import type { RawEvent } from '../../shared/types';
import { merge, type AdapterOutcome, type State } from '../src/merge';

const A = { id: 'cdmo', name: 'CDMO', priority: 3 as const, kidsPrior: 1.5 };
const R = { id: 'radionice', name: 'Radionice', priority: 1 as const, kidsPrior: 0, aggregator: true };
const ev = (o: Partial<RawEvent>): RawEvent => ({
  externalId: '1', url: 'https://x/1', title: 'Radionica za djecu', startDate: '2026-12-20', startTime: '17:00', ...o,
});
const out = (adapter: AdapterOutcome['adapter'], events: RawEvent[], coverage?: { from: string; to: string }): AdapterOutcome => ({
  adapter, ok: true, result: { events, coverage },
});
const T = '2026-12-13';

function apply(state: State, cs: ReturnType<typeof merge>): State {
  const events = new Map(state.events.map((e) => [e.id, e]));
  for (const e of cs.events) events.set(e.id, e);
  const items = new Map(state.items.map((i) => [i.key, i]));
  for (const i of cs.items) items.set(i.key, i);
  return { events: [...events.values()], items: [...items.values()] };
}

describe('merge', () => {
  const own = ev({ externalId: 'a', title: 'Radionica // “Darujem nešto što se ne može zamotati”', location: 'CDMOD TUP', description: 'Za djecu od 7 do 13 godina. Besplatne prijave uz ograničeni broj polaznika.' });
  const agg = ev({ externalId: 'b', url: 'https://agg/b', title: 'Tintilinići Dubrovniki: “Darujem nešto što se ne može zamotati”', location: 'prostor Centra za djecu, mlade i obitelj', isFree: true });

  it('dedupes across sources and keeps all links; organizer wins', () => {
    const cs = merge({ events: [], items: [] }, [out(A, [own]), out(R, [agg])], '2026-12-13T05:00:00Z', T);
    expect(cs.events).toHaveLength(1);
    const e = cs.events[0];
    expect(e.sources.map((s) => s.sourceId)).toEqual(['cdmo', 'radionice']);
    expect(e.title).toContain('Darujem');
    expect(e.ageGroups).toEqual(['5-8', '8-10', '10+']);
    expect(e.isFree).toBe(true);
    expect(e.unconfirmed).not.toContain('price'); // organizer confirms it
    expect(e.registrationRequired).toBe(true);
    expect(e.limitedSpots).toBe(true);
    expect(cs.changes.map((c) => c.kind)).toEqual(['created']);
  });

  it('never merges across a time mismatch', () => {
    const cs = merge({ events: [], items: [] }, [out(A, [own]), out(R, [{ ...agg, startTime: '18:00' }])], 'n', T);
    expect(cs.events).toHaveLength(2);
  });

  it('detects reschedule, cancellation and removal; is idempotent', () => {
    let s = apply({ events: [], items: [] }, merge({ events: [], items: [] }, [out(A, [own], { from: T, to: '2027-01-31' })], 't1', T));
    const again = merge(s, [out(A, [own], { from: T, to: '2027-01-31' })], 't2', T);
    expect(again.events).toHaveLength(0); // nothing changed
    expect(again.changes).toHaveLength(0);

    const moved = merge(s, [out(A, [{ ...own, startDate: '2026-12-21' }], { from: T, to: '2027-01-31' })], 't3', T);
    expect(moved.changes.map((c) => c.kind)).toEqual(['rescheduled']);
    s = apply(s, moved);

    const cancelled = merge(s, [out(A, [{ ...own, startDate: '2026-12-21', status: 'cancelled' }], { from: T, to: '2027-01-31' })], 't4', T);
    expect(cancelled.changes.map((c) => c.kind)).toEqual(['cancelled']);

    // an empty listing looks like a blocked response: nothing is removed
    expect(merge(s, [out(A, [], { from: T, to: '2027-01-31' })], 't5', T).changes).toHaveLength(0);

    const other = { ...own, externalId: 'drugo', url: 'https://a.hr/drugo', title: 'Sasvim drugo događanje', startDate: '2027-01-10' };
    const gone = merge(s, [out(A, [other], { from: T, to: '2027-01-31' })], 't6', T);
    expect(gone.changes.map((c) => c.kind)).toContain('removed');
    expect(gone.events.find((e) => e.title === own.title)!.unconfirmed).toContain('removed');
  });

  it('a failed source does not mark its events as removed', () => {
    const s = apply({ events: [], items: [] }, merge({ events: [], items: [] }, [out(A, [own], { from: T, to: '2027-01-31' })], 't1', T));
    const cs = merge(s, [{ adapter: A, ok: false }], 't2', T);
    expect(cs.changes).toHaveLength(0);
  });

  it('aggregator date conflicting with the organizer is not published', () => {
    const cs = merge({ events: [], items: [] }, [out(R, [{ ...agg, startDate: '2026-12-19' }]), out(A, [own])], 't', T);
    const a = cs.events.find((e) => e.sources[0].sourceId === 'radionice')!;
    expect(a.visibility).toBe('review');
    expect(a.unconfirmed).toContain('date');
  });

  it('kolenda in two places on the same day is two public events, not a conflict', () => {
    const K = { id: 'konavle', name: 'TZ Konavle', priority: 2 as const, kidsPrior: -0.5 };
    const cavtat = ev({ externalId: 'k', title: 'Tradicionalna kolenda Cavtatske limene glazbe na Staru godinu', startTime: '10:30', location: 'Cavtat' });
    const grad = ev({ externalId: 'g', title: 'Kolenda na Staru godinu', startTime: '10:00', location: 'Ispred crkve sv. Vlaha' });
    const cs = merge({ events: [], items: [] }, [out(K, [cavtat]), out(R, [grad])], 't', T);
    expect(cs.events.map((e) => e.visibility)).toEqual(['public', 'public']);
  });

  it('uses hours stated in the text when the time field is implausible', () => {
    const bad = ev({ externalId: 'z', title: 'Radionica za djecu', startTime: '05:00', endTime: '18:00', description: 'Radionica traje od 17h do 18h.' });
    const e = merge({ events: [], items: [] }, [out(A, [bad])], 't', T).events[0];
    expect(e.startTime).toBe('17:00');
    expect(e.unconfirmed).toContain('time');
  });

  it('same title with only generic words still dedupes', () => {
    const cs = merge({ events: [], items: [] }, [out(A, [ev({ title: 'PRIGODNA KREATIVNA RADIONICA', externalId: 'p' })]), out(R, [ev({ title: 'Prigodna kreativna radionica', externalId: 'q' })])], 't', T);
    expect(cs.events).toHaveLength(1);
  });

  it('aggregator conflict stays unpublished on later runs', () => {
    const runs = [out(A, [own]), out(R, [{ ...agg, startDate: '2026-12-19' }])];
    const s1 = apply({ events: [], items: [] }, merge({ events: [], items: [] }, runs, 't1', T));
    const cs2 = merge(s1, runs, 't2', T);
    expect(cs2.events).toHaveLength(0);
  });

  it('matches workshop leader vs workshop name in the same slot and venue', () => {
    const c = ev({ externalId: 'v', title: 'Radionica // “Vjenčić za bor”', startDate: '2026-12-15', startTime: '18:00', location: 'CDMOD TUP', description: 'Radionicu vodit će Monika iz Ars Lignuma za djecu.' });
    const a = ev({ externalId: 'w', title: 'Ars Lignum: “Vijenac”', startDate: '2026-12-15', startTime: '18:00', location: 'prostor Centra za djecu, mlade i obitelj Dubrovnik' });
    const ADV = { id: 'advent', name: 'Advent', priority: 3 as const, kidsPrior: 4 };
    expect(merge({ events: [], items: [] }, [out(A, [c]), out(ADV, [a])], 't', T).events).toHaveLength(1);
  });

  it('generic title in the same slot and library branch merges; other branches do not', () => {
    const LIB = { id: 'dkd', name: 'DKD', priority: 3 as const, kidsPrior: 0.5 };
    const ADV = { id: 'advent', name: 'Advent', priority: 3 as const, kidsPrior: 4 };
    const d = ev({ externalId: 'd', title: 'Blagdanska radionica „Radost Božića“ za djecu', startTime: '18:00', location: 'Dubrovačke knjižnice – ogranak Lapad' });
    const a = ev({ externalId: 'x', title: 'PRIGODNA KREATIVNA RADIONICA', startTime: '18:00', location: 'KNJIŽNICA OGRANAK LAPAD' });
    const g = ev({ externalId: 'y', title: 'PRIGODNA KREATIVNA RADIONICA', startTime: '18:00', location: 'KNJIŽNICA OGRANAK GRUŽ' });
    expect(merge({ events: [], items: [] }, [out(LIB, [d]), out(ADV, [a, g])], 't', T).events).toHaveLength(2);
  });

  it('picks the best candidate, not the first one sharing a programme name', () => {
    const ADV = { id: 'advent', name: 'Advent', priority: 3 as const, kidsPrior: 4 };
    const Z = { id: 'ztk', name: 'ZTK', priority: 3 as const, kidsPrior: 1 };
    const povorka = ev({ externalId: 'p', title: 'Povorka: Gradska glazba & Mažoretkinje', startTime: '11:00', location: 'Cafe Bar Esperanza', description: 'Šarena zima u Uvali Lapad' });
    const argosy = ev({ externalId: 'q', title: 'Radionica: Društvo brodomodelara Argosy', startTime: '11:00', location: 'Cafe Bar Esperanza', description: 'Šarena zima u Uvali Lapad' });
    const z = ev({ externalId: 'z', title: 'Šarena zima u Uvali Lapad: radionica brodomaketarstva', startTime: '11:00', location: 'Kafić Esperanza' });
    const cs = merge({ events: [], items: [] }, [out(ADV, [povorka, argosy]), out(Z, [z])], 't', T);
    const withZ = cs.events.find((e) => e.sources.some((s) => s.sourceId === 'ztk'))!;
    expect(withZ.title).toContain('Argosy');
  });
});
