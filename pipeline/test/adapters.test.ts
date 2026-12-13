import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mapTribe } from '../src/adapters/cdmo';
import { parseDkdList, parseDkdDetail } from '../src/adapters/dkd';
import { parseTz } from '../src/adapters/tz';
import { parseAdvent } from '../src/adapters/advent';
import { parseRadionice } from '../src/adapters/radionice';
import { parseKidsFilms, parseDay } from '../src/adapters/kino';
import { parseCinestar, dayToDate } from '../src/adapters/cinestar';
import { parseKmdSchedule, inferYear } from '../src/adapters/kmd';
import { parseKonavle, parseKonavleDetail } from '../src/adapters/konavle';
import { parseZupaFeed, mapZupa, eventDate, eventTime } from '../src/adapters/zupa';
import { parseDljiList, parseDljiDetail, parseSlot } from '../src/adapters/dlji';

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

suite('cinestar', () => {
  const ev = parseCinestar(fx('cinestar.html'), '2026-12-13');
  it('keeps only animated films with dubbed screenings, one event per film and day', () => {
    const titles = new Set(ev.map((e) => e.title));
    expect(titles).toEqual(new Set(['Kino: Angry Birds film 3', 'Kino: Asterix: Kraljevstvo Nubije', 'Kino: Hexe: Kraljevstvo čarolije', 'Kino: Mačak u šeširu']));
    expect(new Set(ev.map((e) => e.externalId)).size).toBe(ev.length);
    // screenings already started today are marked disabled and skipped
    expect(ev.some((e) => e.title === 'Kino: Mačak u šeširu' && e.startDate === '2026-12-13')).toBe(false);
    for (const e of ev) {
      expect(e.startDate >= '2026-12-13').toBe(true);
      expect(e.startTime).toMatch(/^\d{1,2}:\d{2}$/);
      expect(e.location).toBe('CineStar Dvori Lapad');
      expect(e.categories).toEqual(['kino']);
      expect(e.ageText).toBeNull(); // animated films carry no rating badge
    }
  });
});

describe('cinestar dates', () => {
  it('reads day labels and rolls the year in January', () => {
    expect(dayToDate('DANAS, 13.12.', '2026-12-13')).toBe('2026-12-13');
    expect(dayToDate('četvrtak, 17.12.', '2026-12-13')).toBe('2026-12-17');
    expect(dayToDate('subota 2.1.', '2026-12-28')).toBe('2027-01-02');
    expect(dayToDate('sutra', '2026-12-13')).toBeNull();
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

suite('konavle', () => {
  const cards = parseKonavle(fx('konavle.html'));
  it('keeps only Cavtat and Čilipi, with venue and time', () => {
    expect(cards.every((c) => /Cavtat|Čilipi/.test(c.location))).toBe(true);
    const c = cards.find((x) => x.title.includes('Božićna priredba'))!;
    expect(c.startDate).toBe('2026-12-13');
    expect(c.startTime).toBe('11:30');
    expect(c.location).toBe('Trg dr. Franje Tuđmana, Cavtat');
    expect(cards.some((x) => x.location.includes('Gruda'))).toBe(false);
  });
  it('reads date ranges', () => {
    const c = cards.find((x) => x.title.includes('poprsnice'))!;
    expect([c.startDate, c.endDate]).toEqual(['2026-10-14', '2026-12-16']);
  });
  it('reads detail text', () => expect(parseKonavleDetail(fx('konavle_detail.html'))).toMatch(/Zumba kids/));
});

suite('zupa (RSS)', () => {
  const items = parseZupaFeed(fx('zupa.xml'));
  it('maps an announcement with one date and start time', () => {
    const e = items.map(mapZupa).find((x) => x?.title.includes('Baka Mraz'))!;
    expect(e.startDate).toBe('2026-12-09');
    expect(e.startTime).toBe('17:00');
  });
  it('flags registration', () => {
    const e = items.map(mapZupa).find((x) => x?.title.includes('svete Lucije'))!;
    expect(e.startDate).toBe('2026-12-13');
    expect(e.startTime).toBe('14:00');
    expect(e.registrationText).not.toBeNull();
  });
  it('skips stories without an event date', () => {
    expect(items.map(mapZupa).find((x) => x?.title.includes('Dausin'))).toBeUndefined();
  });
});

suite('dlji', () => {
  it('lists productions with the year inferred from the weekday', () => {
    const l = parseDljiList(fx('dlji.html'), '2026-12-13');
    expect(l.find((x) => x.title.includes('plesni san'))!.date).toBe('2026-07-25');
  });
  it('reads all performances and the description', () => {
    const d = parseDljiDetail(fx('dlji_detail.html'), '2026-12-13');
    expect(d.slots.map((s) => s.date).sort()).toEqual(['2026-07-25', '2026-07-26']);
    expect(d.slots[0].location).toBe('Taraca tvrđave Revelin');
    expect(d.description).toMatch(/^„Dubrovački plesni san/);
  });
});

describe('prose dates', () => {
  it('needs exactly one day', () => {
    expect(eventDate('u nedjelju, 13. prosinca 2026. godine', '2026-12-08')).toBe('2026-12-13');
    expect(eventDate('od 4. prosinca do 6. siječnja', '2026-12-01')).toBeNull();
    expect(eventDate('u petak, 8. siječnja', '2026-12-20')).toBe('2027-01-08');
    expect(eventDate('bez datuma', '2026-12-01')).toBeNull();
  });
  it('takes only an explicit start time', () => {
    expect(eventTime('s početkom u 14:00 sati')).toBe('14:00');
    expect(eventTime('s početkom u 17 sati')).toBe('17:00');
    expect(eventTime('cijeli dan')).toBeNull();
  });
  it('drops a slot whose weekday fits no year', () => {
    expect(parseSlot('25. srpnja / subota / 21:00h', '2026-12-13')).toEqual({ date: '2026-07-25', time: '21:00' });
    expect(parseSlot('25. srpnja / ponedjeljak / 21:00h', '2026-12-13')).toBeNull();
  });
});
