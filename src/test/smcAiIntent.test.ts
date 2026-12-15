import { describe, expect, it } from 'vitest';
import { parseIntent, validateIntent } from '@/lib/smcAi/intent';

describe('SMC AI intent engine (Bangla + Banglish)', () => {
  it('parses Bengali meal OFF', () => {
    expect(parseIntent('কালকে লাঞ্চ বন্ধ করো')).toMatchObject({ kind: 'meal_toggle', meal: 'lunch', on: false, dateOffset: 1 });
  });
  it('parses Banglish dinner off', () => {
    expect(parseIntent('kalke dinner off koro')).toMatchObject({ kind: 'meal_toggle', meal: 'dinner', on: false });
  });
  it('parses both meals ON', () => {
    expect(parseIntent('আগামীকাল দুটোই চালু করো')).toMatchObject({ kind: 'meal_toggle', meal: 'both', on: true });
  });
  it('parses day-after-tomorrow', () => {
    expect(parseIntent('পরশু ডিনার বন্ধ')).toMatchObject({ kind: 'meal_toggle', meal: 'dinner', on: false, dateOffset: 2 });
  });
  it('parses explicit date with Bengali digits', () => {
    expect(parseIntent('২০/১২ লাঞ্চ বন্ধ করো')).toMatchObject({ kind: 'meal_toggle', meal: 'lunch', on: false, dateStr: expect.stringMatching(/-12-20$/) });
  });
  it('parses extra add egg fry', () => {
    expect(parseIntent('লাঞ্চে extra ডিম ভাজি দাও')).toMatchObject({ kind: 'extra_add', meal: 'lunch', item: 'egg_fry' });
  });
  it('parses extra remove beef in Banglish', () => {
    expect(parseIntent('extra goru bad dao')).toMatchObject({ kind: 'extra_remove', item: 'beef' });
  });
  it('parses due and cutoff', () => {
    expect(parseIntent('আমার বকেয়া কত?')).toMatchObject({ kind: 'due' });
    expect(parseIntent('cutoff kokhon?')).toMatchObject({ kind: 'cutoff' });
  });
  it('parses manager questions', () => {
    expect(parseIntent('আজকে কয়টা মিল?')).toMatchObject({ kind: 'counts' });
    expect(parseIntent('কে কে আপডেট দেয়নি?')).toMatchObject({ kind: 'not_updated' });
    expect(parseIntent('রোল ১২৩-এর মিল কী?')).toMatchObject({ kind: 'member_lookup', query: '123' });
  });
  it('parses status, help, greeting, unknown', () => {
    expect(parseIntent('আমার মিলের স্ট্যাটাস কী?')).toMatchObject({ kind: 'status' });
    expect(parseIntent('সাহায্য')).toMatchObject({ kind: 'help' });
    expect(parseIntent('আসসালামু আলাইকুম')).toMatchObject({ kind: 'greeting' });
    expect(parseIntent('আজকে আবহাওয়া কেমন')).toMatchObject({ kind: 'unknown' });
  });
  it('validates LLM intents against allowlist', () => {
    expect(validateIntent({ kind: 'meal_toggle', meal: 'lunch', on: false })).toMatchObject({ kind: 'meal_toggle' });
    expect(validateIntent({ kind: 'delete_everything' })).toBeNull();
    expect(validateIntent({ kind: 'extra_add', meal: 'lunch', item: 'pizza' })).toBeNull();
    expect(validateIntent('nope')).toBeNull();
  });
});
