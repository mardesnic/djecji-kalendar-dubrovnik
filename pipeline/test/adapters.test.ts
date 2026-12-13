import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mapTribe } from '../src/adapters/cdmo';
import { parseDkdList, parseDkdDetail } from '../src/adapters/dkd';
import { parseTz } from '../src/adapters/tz';
import { parseAdvent } from '../src/adapters/advent';
import { parseRadionice } from '../src/adapters/radionice';
import { parseKidsFilms, parseDay } from '../src/adapters/kino';
import { parseKmdSchedule, inferYear } from '../src/adapters/kmd';

// Fixtures are saved copies of the sources' pages: third-party content, so they are not in the
// public repository. Without them these tests are skipped (see README, "Testovi adaptera").
const FIXTURES = new URL('../fixtures/', import.meta.url);
const fx = (f: string) => readFileSync(new URL(f, FIXTURES), 'utf8');
// (describe.skip would still run the suite bodies, which read the files; register an empty skipped suite instead)
const suite = existsSync(FIXTURES) ? describe : (name: string, _body: () => void) => describe.skip(name, () => {});

suite('cdmo (Tribe REST)', () => {
  const events = JSON.parse(fx('cdmo.json')).events.map(mapTribe);
  it('maps local date/time and decodes entities', () => {
    const e = events.find((x: { title: string }) => x.title.includes('Darujem'));
    expect(e.startDate).toBe('2026-12-14');
    expect(e.startTime).toBe('17:00');
    expect(e.title).toContain('“Darujem');
    expect(e.priceText).toBeNull(); // empty cost ≠ free
  });
});

suite('dkd', () => {
  it('parses list items with year and times', () => {
    const items = parseDkdList(fx('dkd.html'));
    const r = items.find((x) => x.title.includes('Radost Božića'))!;
    expect(r.startDate).toBe('2026-12-16');
    expect(r.startTime).toBe('18:00');
    expect(r.endTime).toBe('19:00');
  });
  it('extracts detail text', () => {
    expect(parseDkdDetail(fx('dkd_detail.html')).description).toMatch(/jaslic/i);
  });
});

suite('tz (experiencedubrovnik)', () => {
  const ev = parseTz(fx('tz.html'), '2026-12-13');
  it('reads all cards, not just the 100 in JSON-LD', () => expect(ev.length).toBeGreaterThan(150));
  it('parses time and venue', () => {
    const e = ev.find((x) => x.title.includes('Dječji doček Nove godine'))!;
    expect(e.startDate).toBe('2026-12-31');
    expect(e.startTime).toBe('11:00');
    expect(e.location).toBe('Stradun');
  });
});

suite('advent', () => {
  const ev = parseAdvent(fx('advent_load1.html'));
  it('splits time from venue', () => {
    const g = ev.find((x) => x.title.includes('Grinch'))!;
    expect(g.startTime).toBe('17:30');
    expect(g.location).toBe('Tvrđava Lovrjenac');
  });
  it('flags closed workshops', () => expect(ev.find((x) => x.title.includes('Zvukovi'))!.closed).toBe(true));
});

suite('radionice', () => {
  const ev = parseRadionice(fx('radionice.html'));
  it('converts UTC to Zagreb time', () => {
    const e = ev.find((x) => x.title.includes('Darujem'))!;
    expect(e.startTime).toBe('17:00');
  });
  it('drops placeholder organizer', () => expect(ev.every((e) => !/radionice\.com/i.test(e.organizer ?? ''))).toBe(true));
});

suite('kino', () => {
  const kids = parseKidsFilms(fx('kino_kids.html'));
  it('reads kids films with age labels', () => {
    expect(kids.size).toBeGreaterThan(5);
    expect(kids.get('/program/svi-filmovi/bozicna-misolovka')?.age).toBe('6+');
  });
  it('intersects with the daily schedule', () => {
    const ev = parseDay(fx('kino_day.html'), '2026-12-14', kids);
    expect(ev.every((e) => e.title.startsWith('Kino:'))).toBe(true);
    // fixture day: "Asterix: Kraljevstvo Nubije" at 17:00 is on the kids list only if listed there
    const asterixKids = kids.has('/program/svi-filmovi/asterix-kraljevstvo-nubije');
    expect(ev.some((e) => /ASTERIX/i.test(e.title))).toBe(asterixKids);
    for (const e of ev) expect(e.startTime).toMatch(/^\d{2}:\d{2}$/);
  });
});

suite('kmd', () => {
  it('infers year across the new-year boundary', () => {
    expect(inferYear(5, 1, '2026-12-13')).toBe('2027-01-05');
    expect(inferYear(18, 12, '2026-12-13')).toBe('2026-12-18');
  });
  it('parses the schedule table', () => {
    const rows = parseKmdSchedule(fx('kmd.html'), '2026-12-13');
    const o = rows.find((r) => r.title === 'Orašar')!;
    expect(o.url).toContain('/predstave/orasar');
    expect(o.time).toMatch(/^\d{2}:\d{2}$/);
  });
});
