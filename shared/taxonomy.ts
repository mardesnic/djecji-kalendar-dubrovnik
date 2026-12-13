import type { AgeGroupId, CategoryId } from './types';

export const CATEGORIES: { id: CategoryId; label: string; emoji: string }[] = [
  { id: 'kreativno', label: 'Kreativne radionice', emoji: '🎨' },
  { id: 'stem', label: 'STEM i znanost', emoji: '🔬' },
  { id: 'robotika', label: 'Robotika i informatika', emoji: '🤖' },
  { id: 'sport', label: 'Sport', emoji: '⚽' },
  { id: 'kazaliste', label: 'Kazalište', emoji: '🎭' },
  { id: 'kino', label: 'Kino', emoji: '🎬' },
  { id: 'kultura', label: 'Kultura i umjetnost', emoji: '🏛️' },
  { id: 'edukacija', label: 'Edukacija', emoji: '📚' },
  { id: 'obitelj', label: 'Obiteljska događanja', emoji: '👨‍👩‍👧' },
  { id: 'sezonsko', label: 'Blagdanski i sezonski', emoji: '🎄' },
  { id: 'ostalo', label: 'Ostalo', emoji: '✨' },
];

export const AGE_GROUPS: { id: AgeGroupId; label: string; min?: number; max?: number }[] = [
  { id: '5-8', label: '5–8 god.', min: 5, max: 8 },
  { id: '8-10', label: '8–10 god.', min: 8, max: 10 },
  { id: '10+', label: '10+ god.', min: 10, max: 99 },
  { id: 'sve', label: 'Sve dobi' },
  { id: 'nepoznato', label: 'Dob nije navedena' },
];

/** Category choices saved before "Kazalište i kino" was split in two keep both halves; unknown ids are dropped. */
export function normalizeCategories(ids: unknown): CategoryId[] {
  if (!Array.isArray(ids)) return [];
  const out = ids.flatMap((c) => (c === 'kazaliste-kino' ? ['kazaliste', 'kino'] : [c]));
  return CATEGORIES.map((c) => c.id).filter((id) => out.includes(id));
}

export const categoryLabel = (id: CategoryId) => CATEGORIES.find((c) => c.id === id)?.label ?? id;
export const categoryEmoji = (id: CategoryId) => CATEGORIES.find((c) => c.id === id)?.emoji ?? '';

/** Map an explicit age range to the groups it overlaps. */
export function ageGroupsFor(min: number | null, max: number | null, allAges: boolean): AgeGroupId[] {
  if (allAges) return ['sve'];
  if (min == null && max == null) return ['nepoznato'];
  const lo = min ?? 0;
  const hi = max ?? 99;
  const out: AgeGroupId[] = [];
  for (const g of AGE_GROUPS) {
    if (g.min == null || g.max == null) continue;
    if (lo <= g.max && hi >= g.min) out.push(g.id);
  }
  return out;
}
