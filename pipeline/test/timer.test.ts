import { readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { JOBS, startJob } from '../../worker/src/timer';

afterEach(() => vi.unstubAllGlobals());

test('cron izrazi u wrangler.toml odgovaraju poslovima', () => {
  const toml = readFileSync(new URL('../../worker/wrangler.toml', import.meta.url), 'utf8');
  const crons = JSON.parse(toml.match(/^crons = (\[.*?\])/m)![1]);
  expect(crons).toEqual(Object.keys(JOBS));
});

test('pokreće pravi posao, a obavijesti prema satu', async () => {
  const calls: [string, RequestInit][] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push([url, init]);
    return new Response(null, { status: 204 });
  });
  await startJob('40 5 * * *', 't');
  await startJob('10 7,17 * * *', 't');
  expect(calls[0][0]).toMatch(/\/scrape\.yml\/dispatches$/);
  expect(JSON.parse(calls[0][1].body as string)).toEqual({ ref: 'main' });
  expect(calls[1][0]).toMatch(/\/notify\.yml\/dispatches$/);
  expect(JSON.parse(calls[1][1].body as string)).toEqual({ ref: 'main', inputs: { slot: 'auto' } });
});

test('javlja grešku bez tokena, za nepoznat raspored i kad GitHub odbije', async () => {
  vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }));
  await expect(startJob('40 5 * * *', undefined)).rejects.toThrow('GITHUB_TOKEN');
  await expect(startJob('* * * * *', 't')).rejects.toThrow('Nepoznat');
  await expect(startJob('40 5 * * *', 't')).rejects.toThrow('401');
});
