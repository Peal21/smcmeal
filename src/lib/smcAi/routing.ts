/**
 * SMC AI v5 routing — meal command vs general question.
 *
 * Meal actions/reads stay on the deterministic intent engine (free,
 * instant, confirm-before-write). Anything else — study help,
 * routine making, writing, math, general knowledge — goes to the
 * LLM general-assistant mode in the smc-ai edge function. A message
 * with both (e.g. "lunch off করো আর পড়ার রুটিন বানাও") is "mixed":
 * LLM first (it can return meal intents + a reply), deterministic
 * meal handling as fallback if the LLM is unavailable.
 */
import type { SmcIntent } from './intent';
import { normalize } from './intent';

export type SmcRoute = 'meal' | 'general' | 'mixed';

const WRITE_KINDS = ['meal_toggle', 'extra_add', 'extra_remove', 'extra_meal_add', 'extra_meal_remove'];
const READ_KINDS = ['status', 'due', 'cutoff', 'counts', 'not_updated', 'extra_counts', 'member_lookup', 'month_summary'];

/** Strong general-assistant signals: study, routine, writing, math. */
const STRONG_GENERAL = [
  // routine / timetable
  'রুটিন', 'routine', 'timetable', 'time table', 'সময়সূচি', 'সময়সূচি', 'schedule বানাও', 'schedule banao',
  // study
  'পড়া', 'পড়া', 'পড়ালেখা', 'pora', 'study', 'পরীক্ষা', 'porikkha', 'exam', 'viva', 'ভাইভা',
  'anatomy', 'physiology', 'biochem', 'pharma', 'pathology', 'microbiology', 'forensic',
  'community medicine', 'topic', 'chapter', 'mnemonic', 'মনে রাখ', 'mone rakh',
  'বুঝিয়ে', 'বুঝিয়ে', 'বুঝাও', 'bujiye', 'bujhiye', 'explain', 'definition', 'সংজ্ঞা',
  'পার্থক্য', 'parthokko', 'difference between', 'syllabus', 'সিলেবাস', 'lecture', 'লেকচার',
  'item exam', 'term exam', 'professional exam', 'prof exam', 'ward', 'ওয়ার্ড',
  // writing / language
  'দরখাস্ত', 'application', 'চিঠি', 'essay', 'রচনা', 'অনুবাদ', 'translate', 'translation',
  'meaning', 'অর্থ কী', 'orth ki', 'grammar', 'ব্যাকরণ',
  // general knowledge / advice
  'পরামর্শ', 'poramorsho', 'সাজেশন', 'suggestion', 'উপদেশ', 'tips দাও', 'tips dao',
];

/** Weak question signals — general only when no meal intent matched. */
const WEAK_GENERAL = [
  'কেন', 'keno', 'কীভাবে', 'কিভাবে', 'kivabe', 'why', 'how', 'what is', 'কী জিনিস',
  'জানতে চাই', 'jante chai', 'বলো তো', 'bolo to', 'কে ছিলেন', 'কোথায়', 'kothay',
];

function hasMathSignal(t: string): boolean {
  // "২+৩", "15% of 200", "শতকরা হিসাব" — but not meal due/bill asks.
  if (/\d\s*[+\-*/×÷]\s*\d/.test(t)) return true;
  if (/\d\s*%/.test(t) && !/বকেয়া|due|bill|বিল/.test(t)) return true;
  if (/(শতকরা|percent|percentage)/.test(t)) return true;
  return false;
}

export function hasStrongGeneralSignal(raw: string): boolean {
  const t = normalize(raw);
  if (hasMathSignal(t)) return true;
  // "মাসের summary" is a meal read, not a study summary.
  const monthSummary = /মাসের|maser|month/.test(t) && /summary|হিসাব|hisab/.test(t);
  if (STRONG_GENERAL.some(w => t.includes(w))) return true;
  if (!monthSummary && /(summary|সারসংক্ষেপ|short note|নোট বানাও|note banao)/.test(t)) return true;
  return false;
}

export function classifyRoute(raw: string, intents: SmcIntent[]): SmcRoute {
  const t = normalize(raw);
  const kinds = intents.map(i => i.kind);
  const hasWrite = kinds.some(k => WRITE_KINDS.includes(k));
  const hasRead = kinds.some(k => READ_KINDS.includes(k));
  const hasNotice = kinds.includes('notice');
  const allUnknown = kinds.length > 0 && kinds.every(k => k === 'unknown');
  const strong = hasStrongGeneralSignal(raw);
  const weak = WEAK_GENERAL.some(w => t.includes(w));

  // Notice drafting reads better from the LLM; deterministic boxed
  // draft remains the fallback when the LLM is unavailable.
  if (hasNotice) return hasWrite ? 'mixed' : 'general';
  if (strong) return hasWrite ? 'mixed' : 'general';
  if (allUnknown) return 'general';
  if (weak && !hasWrite && !hasRead) return 'general';
  // Long question-like text that only matched a shallow read is
  // probably a real question, not a meal command.
  if (weak && raw.trim().length > 60 && !hasWrite) return 'general';
  return 'meal';
}
