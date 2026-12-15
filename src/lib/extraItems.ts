/**
 * Extra-item rules (alex, 2026-12-15):
 * - An extra item is a substitute choice tied to a meal: it only
 *   counts/shows when that lunch/dinner is ON. Meal OFF => extras
 *   for that meal do not count anywhere (orphan rows are filtered
 *   defensively in counts/summary/export, never shown).
 * - গরু/খাসি choice is compulsory for every extra serving: গরু,
 *   খাসি, or গরু/খাসির পরিবর্তে মুরগি. If the user selects
 *   nothing, গরু (beef) is given automatically as the default —
 *   the choice is always recorded, because on a sudden feast day
 *   গরু/খাসি may change; it is not an exchangeable item.
 * - Custom extra items: user-typed text stored as a
 *   `custom:<text>` token inside the existing comma-separated
 *   extra_option column (no DB change needed), shown exactly as
 *   written (sanitized, length-capped) and grouped by text in
 *   counts. ডিম ভাজি/পোচ stay secondary.
 * - Menu context alex stated: feast days Monday (পোলাও রোস্ট) and
 *   Friday (গরু/খাসি, substitute মুরগি); general dinner fish with
 *   ডিম ভাজি/পোচ substitute.
 */

export const EXTRA_ITEM_LABELS: Record<string, string> = {
  beef: 'গরু',
  mutton: 'খাসি',
  chicken: 'গরু/খাসির পরিবর্তে মুরগি',
  egg_fish_fry: 'ডিম ভাজি (মাছ)',
  egg_fish_poach: 'ডিম পোচ (মাছ)',
  egg_chicken_fry: 'ডিম ভাজি (পোল্ট্রি)',
  egg_chicken_poach: 'ডিম পোচ (পোল্ট্রি)',
  egg_instead_of_fish: 'ডিম (মাছ)',
  egg_instead_of_chicken: 'ডিম (পোল্ট্রি)',
  egg_fry: 'ডিম ভাজি',
  egg_poach: 'ডিম পোচ',
};

export const CUSTOM_PREFIX = 'custom:';
export const CUSTOM_MAX_LEN = 40;
export const DEFAULT_EXTRA_ITEM = 'beef';

export function isCustomExtra(token: string): boolean {
  return typeof token === 'string' && token.startsWith(CUSTOM_PREFIX) && token.length > CUSTOM_PREFIX.length;
}

/** Sanitize user-typed custom item text for comma-separated storage. */
export function sanitizeCustomExtra(raw: string): string {
  return String(raw || '')
    .replace(/[,\n\r<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CUSTOM_MAX_LEN)
    .trim();
}

export function makeCustomToken(raw: string): string | null {
  const text = sanitizeCustomExtra(raw);
  return text ? `${CUSTOM_PREFIX}${text}` : null;
}

/** Display label for any extra token, custom text exactly as written. */
export function extraItemLabel(token: string): string {
  if (isCustomExtra(token)) return token.slice(CUSTOM_PREFIX.length);
  return EXTRA_ITEM_LABELS[token] || token;
}

export function parseExtraTokens(raw: string | null | undefined): string[] {
  return String(raw || '').split(',').map(s => s.trim()).filter(Boolean);
}

/**
 * Compulsory choice: fill unselected servings with the গরু default
 * so every serving always has a recorded item. Excess selections
 * are trimmed to the serving quantity.
 */
export function fillDefaultExtraItems(selected: string[], quantity: number): string[] {
  const qty = Math.max(0, Math.floor(quantity) || 0);
  const items = selected.filter(Boolean).slice(0, qty);
  while (items.length < qty) items.push(DEFAULT_EXTRA_ITEM);
  return items;
}

export type MealOnState = { lunch?: boolean | null; dinner?: boolean | null };

/** Extra only counts when its meal is ON. Missing row = default ON. */
export function isMealOn(meal: MealOnState | null | undefined, mealType: string): boolean {
  if (!meal) return true;
  return mealType === 'dinner' ? meal.dinner !== false : meal.lunch !== false;
}

/**
 * Defensive orphan filter: drop extra rows whose meal is OFF.
 * `mealFor` resolves the daily_meals row for an extra row.
 */
export function filterExtrasForOnMeals<T extends { meal_type: string }>(
  extras: T[],
  mealFor: (extra: T) => MealOnState | null | undefined,
): T[] {
  return extras.filter(e => isMealOn(mealFor(e), e.meal_type));
}

/** Group extra tokens by label text (custom items group by their text). */
export function countExtraTokens(tokens: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const t of tokens) counts.set(t, (counts.get(t) || 0) + 1);
  return counts;
}
