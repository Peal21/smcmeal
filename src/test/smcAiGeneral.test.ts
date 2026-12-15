import { describe, it, expect } from 'vitest';
import { parseIntents } from '@/lib/smcAi/intent';
import { classifyRoute } from '@/lib/smcAi/routing';
import { parseMarkdownBlocks, parseInline } from '@/lib/smcAi/markdown';

const route = (text: string) => classifyRoute(text, parseIntents(text));

describe('SMC AI v5 routing: meal vs general', () => {
  it('keeps meal commands deterministic', () => {
    expect(route('কালকে extra lunch চালু করে দাও')).toBe('meal');
    expect(route('kalke dinner off koro')).toBe('meal');
    expect(route('২টা ডিম ভাজি extra দাও')).toBe('meal');
    expect(route('আমার বকেয়া কত?')).toBe('meal');
    expect(route('কাটঅফ কখন?')).toBe('meal');
    expect(route('আজকে কয়টা মিল?')).toBe('meal');
    expect(route('মাসের summary দাও')).toBe('meal');
  });

  it('routes study / routine / writing to general mode', () => {
    expect(route('আমার পড়ার রুটিন বানাও')).toBe('general');
    expect(route('next year er jonno ekta study routine baniye dao')).toBe('general');
    expect(route('একটা topic বুঝিয়ে দাও: brachial plexus')).toBe('general');
    expect(route('viva-র জন্য গুরুত্বপূর্ণ প্রশ্ন দাও')).toBe('general');
    expect(route('ছুটির জন্য দরখাস্ত লিখে দাও')).toBe('general');
    expect(route('anatomy আর physiology-র পার্থক্য কী?')).toBe('general');
  });

  it('routes math and unknown questions to general mode', () => {
    expect(route('২৫০-এর ১৫% কত?')).toBe('general');
    expect(route('15 + 27 * 3 = কত?')).toBe('general');
    expect(route('বাংলাদেশের সবচেয়ে বড় নদী কোনটা?')).toBe('general');
    expect(route('hostel life e mon kharap lagle ki korbo?')).toBe('general');
  });

  it('mixed meal + general goes LLM-first with meal fallback', () => {
    expect(route('কালকে lunch off করো আর আমার পড়ার রুটিন বানাও')).toBe('mixed');
    expect(route('extra dinner বন্ধ করো, তারপর একটা topic বুঝিয়ে দাও')).toBe('mixed');
  });

  it('notice drafting uses LLM with deterministic fallback', () => {
    expect(route('নোটিশ লেখো: কাল ছুটি')).toBe('general');
  });
});

describe('SMC AI v5 markdown parser (safe, no raw HTML)', () => {
  it('parses headings, lists and bold', () => {
    const blocks = parseMarkdownBlocks('## রুটিন\n- **সকাল ৬টা** ঘুম থেকে ওঠা\n- পড়া\n\nশেষে বিশ্রাম।');
    expect(blocks[0]).toEqual({ type: 'heading', level: 2, text: 'রুটিন' });
    expect(blocks[1]).toEqual({ type: 'list', ordered: false, items: ['**সকাল ৬টা** ঘুম থেকে ওঠা', 'পড়া'] });
    expect(blocks[2]).toEqual({ type: 'paragraph', text: 'শেষে বিশ্রাম।' });
    expect(parseInline('**গরু** আর `code`')).toEqual([
      { text: 'গরু', bold: true },
      { text: ' আর ' },
      { text: 'code', code: true },
    ]);
  });

  it('parses routine tables', () => {
    const md = '| সময় | কাজ |\n|---|---|\n| ৬:০০ | ওঠা |\n| ৭:০০ | Anatomy |';
    const blocks = parseMarkdownBlocks(md);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toEqual({
      type: 'table',
      headers: ['সময়', 'কাজ'],
      rows: [['৬:০০', 'ওঠা'], ['৭:০০', 'Anatomy']],
    });
  });

  it('keeps fenced notice boxes verbatim and treats HTML as text', () => {
    const blocks = parseMarkdownBlocks('```\n╔═══╗\n║ নোটিশ ║\n```\n<script>alert(1)</script>');
    expect(blocks[0].type).toBe('code');
    expect(blocks[1]).toEqual({ type: 'paragraph', text: '<script>alert(1)</script>' });
  });
});
