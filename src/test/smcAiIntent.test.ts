import { describe, expect, it } from 'vitest';
import { parseIntent, parseIntents, validateIntent, validateIntents } from '@/lib/smcAi/intent';

// Fixed "now": Tuesday 2026-12-15 (Asia/Dhaka meal context).
const NOW = new Date(2026, 11, 15, 15, 0, 0);

describe('SMC AI intent engine (Bangla + Banglish)', () => {
  it('parses Bengali meal OFF', () => {
    expect(parseIntent('কালকে লাঞ্চ বন্ধ করো', NOW)).toMatchObject({ kind: 'meal_toggle', meal: 'lunch', on: false, dateOffset: 1 });
  });
  it('parses Banglish dinner off', () => {
    expect(parseIntent('kalke dinner off koro', NOW)).toMatchObject({ kind: 'meal_toggle', meal: 'dinner', on: false });
  });
  it('parses both meals ON', () => {
    expect(parseIntent('আগামীকাল দুটোই চালু করো', NOW)).toMatchObject({ kind: 'meal_toggle', meal: 'both', on: true });
  });
  it('parses day-after-tomorrow', () => {
    expect(parseIntent('পরশু ডিনার বন্ধ', NOW)).toMatchObject({ kind: 'meal_toggle', meal: 'dinner', on: false, dateOffset: 2 });
  });
  it('parses explicit date with Bengali digits', () => {
    expect(parseIntent('২০/১২ লাঞ্চ বন্ধ করো', NOW)).toMatchObject({ kind: 'meal_toggle', meal: 'lunch', on: false, dateStr: expect.stringMatching(/-12-20$/) });
  });
  it('parses extra add egg fry', () => {
    expect(parseIntent('লাঞ্চে extra ডিম ভাজি দাও', NOW)).toMatchObject({ kind: 'extra_add', meal: 'lunch', item: 'egg_fry' });
  });
  it('parses extra remove beef in Banglish', () => {
    expect(parseIntent('extra goru bad dao', NOW)).toMatchObject({ kind: 'extra_remove', item: 'beef' });
  });
  it('parses due and cutoff', () => {
    expect(parseIntent('আমার বকেয়া কত?', NOW)).toMatchObject({ kind: 'due' });
    expect(parseIntent('cutoff kokhon?', NOW)).toMatchObject({ kind: 'cutoff' });
  });
  it('parses manager questions', () => {
    expect(parseIntent('আজকে কয়টা মিল?', NOW)).toMatchObject({ kind: 'counts' });
    expect(parseIntent('কে কে আপডেট দেয়নি?', NOW)).toMatchObject({ kind: 'not_updated' });
    expect(parseIntent('রোল ১২৩-এর মিল কী?', NOW)).toMatchObject({ kind: 'member_lookup', query: '123' });
  });
  it('parses status, help, greeting, unknown', () => {
    expect(parseIntent('আমার মিলের স্ট্যাটাস কী?', NOW)).toMatchObject({ kind: 'status' });
    expect(parseIntent('সাহায্য', NOW)).toMatchObject({ kind: 'help' });
    expect(parseIntent('আসসালামু আলাইকুম', NOW)).toMatchObject({ kind: 'greeting' });
    expect(parseIntent('আজকে আবহাওয়া কেমন', NOW)).toMatchObject({ kind: 'unknown' });
  });
  it('validates LLM intents against allowlist', () => {
    expect(validateIntent({ kind: 'meal_toggle', meal: 'lunch', on: false })).toMatchObject({ kind: 'meal_toggle' });
    expect(validateIntent({ kind: 'delete_everything' })).toBeNull();
    expect(validateIntent({ kind: 'extra_add', meal: 'lunch', item: 'pizza' })).toBeNull();
    expect(validateIntent('nope')).toBeNull();
  });
});

describe('SMC AI v2 — extra lunch/dinner servings', () => {
  it('extra lunch ON with no item asks which item (chips)', () => {
    const intent = parseIntent('আমার কালকে extra lunch চালু করে দাও', NOW);
    expect(intent.kind).toBe('clarify');
    if (intent.kind === 'clarify') {
      expect(intent.question).toContain('Extra lunch');
      // গরু/খাসি/মুরগি primary first, egg secondary, none pre-selected
      expect(intent.options.map(o => o.label)).toEqual([
        'গরু', 'খাসি', 'গরু/খাসির পরিবর্তে মুরগি', 'ডিম ভাজি', 'ডিম পোচ',
      ]);
      expect(intent.options.slice(0, 3).every(o => o.primary)).toBe(true);
      expect(intent.options.slice(3).every(o => o.primary === false)).toBe(true);
      expect(intent.options[0].intent).toMatchObject({
        kind: 'extra_meal_add', meal: 'lunch', quantity: 1, items: ['beef'], dateOffset: 1,
      });
    }
  });
  it('extra dinner ON in Banglish also clarifies item', () => {
    expect(parseIntent('kalke extra dinner on koro', NOW)).toMatchObject({ kind: 'clarify' });
  });
  it('extra lunch with named item adds a serving directly', () => {
    expect(parseIntent('কালকে extra lunch-এ ডিম ভাজি দাও', NOW)).toMatchObject({
      kind: 'extra_meal_add', meal: 'lunch', quantity: 1, items: ['egg_fry'], dateOffset: 1,
    });
    expect(parseIntent('extra dinner khasi chalu koro', NOW)).toMatchObject({
      kind: 'extra_meal_add', meal: 'dinner', quantity: 1, items: ['mutton'],
    });
  });
  it('extra lunch/dinner OFF removes all servings', () => {
    expect(parseIntent('extra lunch বন্ধ করো', NOW)).toMatchObject({
      kind: 'extra_meal_remove', meal: 'lunch', quantity: null,
    });
    expect(parseIntent('kalke extra dinner off koro', NOW)).toMatchObject({
      kind: 'extra_meal_remove', meal: 'dinner', quantity: null, dateOffset: 1,
    });
  });
  it('extra ON with no meal asks lunch or dinner', () => {
    const intent = parseIntent('extra চালু করো', NOW);
    expect(intent.kind).toBe('clarify');
    if (intent.kind === 'clarify') {
      expect(intent.options).toHaveLength(2);
      expect(intent.options[0].intent.kind).toBe('clarify'); // then item chips
    }
  });
});

describe('SMC AI v2 — quantities', () => {
  it('২টা ডিম ভাজি asks which meal, then 2 servings', () => {
    const intent = parseIntent('২টা ডিম ভাজি extra দাও', NOW);
    expect(intent.kind).toBe('clarify');
    if (intent.kind === 'clarify') {
      expect(intent.options[0].intent).toMatchObject({
        kind: 'extra_meal_add', meal: 'lunch', quantity: 2, items: ['egg_fry', 'egg_fry'],
      });
    }
  });
  it('2 ta dim bhaji in Banglish with meal', () => {
    expect(parseIntent('kalke lunch e 2 ta dim bhaji extra dao', NOW)).toMatchObject({
      kind: 'extra_meal_add', meal: 'lunch', quantity: 2, items: ['egg_fry', 'egg_fry'],
    });
  });
  it('একটা খাসি extra is one serving', () => {
    const intent = parseIntent('একটা খাসি extra দাও', NOW);
    expect(intent.kind).toBe('clarify'); // meal not named
    if (intent.kind === 'clarify') {
      expect(intent.options[1].intent).toMatchObject({
        kind: 'extra_meal_add', meal: 'dinner', quantity: 1, items: ['mutton'],
      });
    }
  });
  it('word quantity দুইটা with extra lunch', () => {
    expect(parseIntent('extra lunch দুইটা ডিম পোচ চালু করো', NOW)).toMatchObject({
      kind: 'extra_meal_add', meal: 'lunch', quantity: 2, items: ['egg_poach', 'egg_poach'],
    });
  });
});

describe('SMC AI v2 — multi-command, ranges, weekdays', () => {
  it('multi-command: lunch off, dinner on, egg poach add', () => {
    const intents = parseIntents('কালকে lunch off, dinner on, আর ডিম পোচ add করো', NOW);
    expect(intents).toHaveLength(3);
    expect(intents[0]).toMatchObject({ kind: 'meal_toggle', meal: 'lunch', on: false, dateOffset: 1 });
    expect(intents[1]).toMatchObject({ kind: 'meal_toggle', meal: 'dinner', on: true, dateOffset: 1 });
    expect(intents[2]).toMatchObject({ kind: 'extra_add', item: 'egg_poach', dateOffset: 1 });
  });
  it('multi-command in Bengali with shared date', () => {
    const intents = parseIntents('পরশু লাঞ্চ বন্ধ করো আর extra dinner-এ গরু দাও', NOW);
    expect(intents).toHaveLength(2);
    expect(intents[0]).toMatchObject({ kind: 'meal_toggle', meal: 'lunch', on: false, dateOffset: 2 });
    expect(intents[1]).toMatchObject({ kind: 'extra_meal_add', meal: 'dinner', items: ['beef'], dateOffset: 2 });
  });
  it('range until Friday', () => {
    // NOW = Tue 15 Dec 2026; Friday = 18 Dec; range = 16,17,18
    const intent = parseIntent('শুক্রবার পর্যন্ত lunch off করো', NOW);
    expect(intent).toMatchObject({ kind: 'meal_toggle', meal: 'lunch', on: false });
    if (intent.kind === 'meal_toggle') {
      expect(intent.dateStrs).toEqual(['2026-12-16', '2026-12-17', '2026-12-18']);
    }
  });
  it('N-day range', () => {
    const intent = parseIntent('৩ দিন meal off থাকবে', NOW);
    expect(intent).toMatchObject({ kind: 'meal_toggle', meal: 'both', on: false });
    if (intent.kind === 'meal_toggle') {
      expect(intent.dateStrs).toEqual(['2026-12-16', '2026-12-17', '2026-12-18']);
    }
  });
  it('single weekday date', () => {
    // Friday 18 Dec is 3 days after Tue 15 Dec
    expect(parseIntent('শুক্রবার dinner বন্ধ করো', NOW)).toMatchObject({
      kind: 'meal_toggle', meal: 'dinner', on: false, dateOffset: 3,
    });
  });
});

describe('SMC AI v2 — follow-ups and corrections', () => {
  const lastExtra = {
    kind: 'extra_meal_add', meal: 'lunch', quantity: 1, items: ['egg_fry'], dateOffset: 1,
  } as const;
  it('কালকেও একই করো shifts a day', () => {
    expect(parseIntents('কালকেও একই করো', NOW, lastExtra as any)[0]).toMatchObject({
      kind: 'extra_meal_add', meal: 'lunch', dateOffset: 2,
    });
  });
  it('ওটাই dinner-এও দাও switches meal', () => {
    expect(parseIntents('ওটাই dinner-এও দাও', NOW, lastExtra as any)[0]).toMatchObject({
      kind: 'extra_meal_add', meal: 'dinner', items: ['egg_fry'],
    });
  });
  it('আরেকটা বাড়াও adds one more serving', () => {
    expect(parseIntents('আরেকটা বাড়াও', NOW, lastExtra as any)[0]).toMatchObject({
      kind: 'extra_meal_add', quantity: 1, items: ['egg_fry'],
    });
  });
  it('correction: না, off না, on করো flips toggle', () => {
    const last = { kind: 'meal_toggle', meal: 'lunch', on: false, dateOffset: 1 } as const;
    expect(parseIntents('না, off না, on করো', NOW, last as any)[0]).toMatchObject({
      kind: 'meal_toggle', meal: 'lunch', on: true,
    });
  });
});

describe('SMC AI v2 — LLM validation', () => {
  it('validates extra_meal_add and pads items to quantity', () => {
    expect(validateIntent({ kind: 'extra_meal_add', meal: 'dinner', quantity: 2, items: ['beef'] }))
      .toMatchObject({ kind: 'extra_meal_add', meal: 'dinner', quantity: 2, items: ['beef', 'beef'] });
    expect(validateIntent({ kind: 'extra_meal_add', meal: 'lunch', quantity: 1, items: ['pizza'] })).toBeNull();
  });
  it('validates multi-intent arrays and drops junk', () => {
    const out = validateIntents([
      { kind: 'meal_toggle', meal: 'lunch', on: false },
      { kind: 'hack' },
      { kind: 'extra_meal_remove', meal: 'dinner', quantity: null },
    ]);
    expect(out).toHaveLength(2);
    expect(out[1]).toMatchObject({ kind: 'extra_meal_remove', meal: 'dinner', quantity: null });
  });
  it('validates clarify with nested options', () => {
    const out = validateIntent({
      kind: 'clarify', question: 'কোন আইটেম?',
      options: [{ label: 'ডিম ভাজি', intent: { kind: 'extra_meal_add', meal: 'lunch', quantity: 1, items: ['egg_fry'] } }],
    });
    expect(out).toMatchObject({ kind: 'clarify' });
  });
});
