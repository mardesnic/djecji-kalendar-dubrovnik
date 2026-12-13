/**
 * Short excerpt of a source's description. Event facts (date, place, price) are not copyrightable,
 * but the organiser's text is, so the public site shows only the first sentence or two and links
 * to the original post for the rest.
 */
export const EXCERPT_MAX = 220;

export function excerpt(text: string | null | undefined, max = EXCERPT_MAX): string | null {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (t.length <= max) return t;
  // Whole sentences while they fit (a sentence ends with . ! ? … followed by a space and a capital, digit or quote).
  // Split only at the gaps between sentences, so no text is ever skipped ("2026. vraća" stays one sentence).
  const sentences = t.split(/(?<=[.!?…])\s+(?=[A-ZČĆŽŠĐ0-9"„“'(])/u);
  let out = '';
  for (const s of sentences) {
    const next = `${out} ${s.trim()}`.trim();
    if (next.length > max) break;
    out = next;
  }
  if (out.length >= 60) return out;
  // First sentence alone is too long: cut at a word boundary.
  const cut = t.slice(0, max);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), 60)).replace(/[\s,;:–-]+$/, '') + '…';
}
