import * as cheerio from 'cheerio';

/** HTML fragment → readable plain text (entities decoded, whitespace collapsed). */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return '';
  const $ = cheerio.load(`<div id="r">${html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '</p>\n')}</div>`);
  return clean($('#r').text());
}

export function clean(s: string | null | undefined): string {
  return (s ?? '')
    .replace(/ /g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function decodeEntities(s: string): string {
  return cheerio.load(`<i>${s}</i>`)('i').text();
}

/** Normalise for comparisons: lowercase, strip diacritics and punctuation. */
export function fold(s: string): string {
  return s
    .toLowerCase()
    .replace(/đ/g, 'dj')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function truncate(s: string, n: number): string {
  if (s.length <= n) return s;
  const cut = s.slice(0, n);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), n - 20)).trimEnd() + '…';
}
