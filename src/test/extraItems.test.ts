import { describe, it, expect } from 'vitest';
import {
  fillDefaultExtraItems, extraItemLabel, makeCustomToken,
  sanitizeCustomExtra, isMealOn, filterExtrasForOnMeals, countExtraTokens,
} from '@/lib/extraItems';
import { buildMealExportData } from '@/lib/mealExportData';
import { parseIntent, validateIntent } from '@/lib/smcAi/intent';
import { describeWrite } from '@/lib/smcAi/actions';

const NOW = new Date('2026-12-15T10:00:00+06:00');

describe('extra items — compulsory গরু default', () => {
  it('nothing selected => গরু for every serving', () => {
    expect(fillDefaultExtraItems([], 1)).toEqual(['beef']);
    expect(fillDefaultExtraItems([], 3)).toEqual(['beef', 'beef', 'beef']);
  });
  it('খাসি/মুরগি selection kept, rest filled with গরু', () => {
    expect(fillDefaultExtraItems(['mutton'], 2)).toEqual(['mutton', 'beef']);
    expect(fillDefaultExtraItems(['chicken', 'mutton'], 2)).toEqual(['chicken', 'mutton']);
  });
  it('excess selections trimmed to quantity', () => {
    expect(fillDefaultExtraItems(['mutton', 'chicken', 'egg_fry'], 2)).toEqual(['mutton', 'chicken']);
  });
});

describe('extra items — custom', () => {
  it('custom token stored and shown exactly as written', () => {
    const token = makeCustomToken('চিংড়ি ভুনা');
    expect(token).toBe('custom:চিংড়ি ভুনা');
    expect(extraItemLabel(token!)).toBe('চিংড়ি ভুনা');
  });
  it('custom text sanitized and length-capped', () => {
    expect(sanitizeCustomExtra('a,b\nc<d>')).toBe('a b c d');
    expect(sanitizeCustomExtra('x'.repeat(60))).toHaveLength(40);
    expect(makeCustomToken('   ')).toBeNull();
  });
  it('custom items group by text in counts', () => {
    const counts = countExtraTokens(['custom:চিংড়ি', 'beef', 'custom:চিংড়ি']);
    expect(counts.get('custom:চিংড়ি')).toBe(2);
    expect(counts.get('beef')).toBe(1);
  });
  it('AI parses custom extra request', () => {
    expect(parseIntent('কালকে extra lunch-এ চিংড়ি দাও', NOW)).toMatchObject({
      kind: 'extra_meal_add', meal: 'lunch', items: ['custom:চিংড়ি'],
    });
  });
  it('LLM custom intent validated, unknown item rejected', () => {
    expect(validateIntent({ kind: 'extra_meal_add', meal: 'lunch', quantity: 1, items: ['custom:চিংড়ি'] }))
      .toMatchObject({ kind: 'extra_meal_add', items: ['custom:চিংড়ি'] });
    expect(validateIntent({ kind: 'extra_add', meal: 'lunch', item: 'custom:ইলিশ' }))
      .toMatchObject({ kind: 'extra_add', item: 'custom:ইলিশ' });
  });
});

describe('extra items — tied to meal ON', () => {
  it('isMealOn: off meal blocks, missing row defaults on', () => {
    expect(isMealOn({ lunch: false, dinner: true }, 'lunch')).toBe(false);
    expect(isMealOn({ lunch: false, dinner: true }, 'dinner')).toBe(true);
    expect(isMealOn(null, 'lunch')).toBe(true);
    expect(isMealOn({ lunch: false, dinner: false }, 'dinner')).toBe(false);
  });
  it('orphan extras filtered, both-meals case kept per meal', () => {
    const extras = [
      { meal_type: 'lunch', id: 1 },
      { meal_type: 'dinner', id: 2 },
    ];
    // lunch off, dinner on => only dinner extra counts
    expect(filterExtrasForOnMeals(extras, () => ({ lunch: false, dinner: true })).map(e => e.id)).toEqual([2]);
    // both on => both count
    expect(filterExtrasForOnMeals(extras, () => ({ lunch: true, dinner: true }))).toHaveLength(2);
    // neither on => none count
    expect(filterExtrasForOnMeals(extras, () => ({ lunch: false, dinner: false }))).toHaveLength(0);
  });
  it('AI extra confirm says meal will be turned on + গরু default', () => {
    const intent = parseIntent('আমার কালকে extra lunch চালু করে দাও', NOW);
    const text = describeWrite(intent);
    expect(text).toContain('গরু');
    expect(text).toContain('না বাছলে গরু');
    expect(text).toContain('চালু করা হবে');
  });
  it('export excludes orphan extras and groups custom', () => {
    const profiles = [
      { user_id: 'u1', full_name: 'A', year: '1st', roll_number: '1' },
      { user_id: 'u2', full_name: 'B', year: '1st', roll_number: '2' },
    ];
    const meals = [
      { user_id: 'u1', lunch: false, dinner: true, lunch_extra_option: 'beef', dinner_extra_option: 'custom:চিংড়ি' },
      { user_id: 'u2', lunch: true, dinner: true, lunch_extra_option: 'mutton', dinner_extra_option: null },
    ];
    const extras = [
      { user_id: 'u1', meal_type: 'lunch', quantity: 2, meal_count_equivalent: 1, is_feast_day: false, extra_option: 'beef,beef' },
      { user_id: 'u1', meal_type: 'dinner', quantity: 1, meal_count_equivalent: 1, is_feast_day: false, extra_option: 'custom:চিংড়ি' },
    ];
    const data = buildMealExportData(profiles as any, meals as any, ['1st'], extras as any, true);
    const rows = data.batches[0].members;
    // u1 lunch off: no lunch extra counted/shown; dinner custom shown
    expect(rows[0].lunch).toBe('');
    expect(rows[0].extraText).toContain('চিংড়ি');
    expect(rows[0].extraText).not.toContain('গরু');
    const summary = Object.fromEntries(data.extraSummary.map(e => [e.label, e.value]));
    expect(summary['চিংড়ি']).toBe(2); // regular dinner + serving
    expect(summary['খাসি']).toBe(1);
    expect(summary['গরু']).toBeUndefined();
  });
});
