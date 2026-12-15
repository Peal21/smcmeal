/**
 * SMC AI intent engine — deterministic Bangla/Banglish parser.
 * Zero API keys, zero cost, always available. The optional LLM layer
 * (supabase/functions/smc-ai) only ever returns one of these intents,
 * which the app re-validates here before acting. Writes always go
 * through a UI confirm step; this module never touches the DB.
 *
 * Date model (matches StudentDashboard): the system edits TOMORROW's
 * meal by default (mealDate = today + 1, cutoff today ~22:00).
 * dateOffset: 1 = tomorrow (default), 2 = day after, etc.
 * Explicit dates come back as dateStr (yyyy-MM-dd).
 */

export type MealKind = 'lunch' | 'dinner' | 'both';

export type SmcIntent =
  | { kind: 'meal_toggle'; meal: MealKind; on: boolean; dateOffset: number; dateStr?: string; offTodayOnly?: boolean }
  | { kind: 'extra_add'; meal: 'lunch' | 'dinner'; item: string; dateOffset: number; dateStr?: string }
  | { kind: 'extra_remove'; meal: 'lunch' | 'dinner'; item: string; dateOffset: number; dateStr?: string }
  | { kind: 'status'; dateOffset: number; dateStr?: string }
  | { kind: 'due' }
  | { kind: 'cutoff' }
  | { kind: 'counts' }
  | { kind: 'not_updated' }
  | { kind: 'extra_counts' }
  | { kind: 'member_lookup'; query: string }
  | { kind: 'notice'; topic: string }
  | { kind: 'month_summary' }
  | { kind: 'help' }
  | { kind: 'greeting' }
  | { kind: 'unknown' };

export const EXTRA_ITEMS: Record<string, { label: string; group: string }> = {
  beef: { label: 'গরু', group: 'meat' },
  mutton: { label: 'খাসি', group: 'meat' },
  chicken: { label: 'গরু/খাসির পরিবর্তে মুরগি', group: 'meat' },
  egg_fish_fry: { label: 'ডিম ভাজি (মাছ)', group: 'egg_fish' },
  egg_fish_poach: { label: 'ডিম পোচ (মাছ)', group: 'egg_fish' },
  egg_chicken_fry: { label: 'ডিম ভাজি (পোল্ট্রি)', group: 'egg_chicken' },
  egg_chicken_poach: { label: 'ডিম পোচ (পোল্ট্রি)', group: 'egg_chicken' },
  egg_fry: { label: 'ডিম ভাজি', group: 'egg_fish' },
  egg_poach: { label: 'ডিম পোচ', group: 'egg_fish' },
};

export const EXCLUSION_GROUPS: Record<string, string[]> = {
  meat: ['beef', 'mutton', 'chicken'],
  egg_fish: ['egg_fish_fry', 'egg_fish_poach', 'egg_fry', 'egg_poach'],
  egg_chicken: ['egg_chicken_fry', 'egg_chicken_poach', 'egg_fry', 'egg_poach'],
};

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[০-৯]/g, d => String(BN_DIGITS.indexOf(d)))
    .replace(/[।,!?;:'"()[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const has = (t: string, words: string[]) => words.some(w => t.includes(w));

function parseDate(t: string, now: Date): { dateOffset: number; dateStr?: string } {
  // Explicit dd/mm or dd-mm (optional year)
  const m = t.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    let year = m[3] ? Number(m[3]) : now.getFullYear();
    if (year < 100) year += 2000;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      const pad = (n: number) => String(n).padStart(2, '0');
      return { dateOffset: 1, dateStr: `${year}-${pad(month)}-${pad(day)}` };
    }
  }
  if (has(t, ['পরশু', 'porshu', 'porso', 'day after'])) return { dateOffset: 2 };
  if (has(t, ['আগামীকাল', 'কালকে', 'কাল', 'agami kal', 'agamikal', 'kalke', 'tomorrow'])) return { dateOffset: 1 };
  // আজ/ajke: system edits tomorrow's meal — default offset 1; the
  // confirm card shows the real date so nothing is ambiguous.
  return { dateOffset: 1 };
}

function parseMeal(t: string): MealKind | null {
  const lunch = has(t, ['লাঞ্চ', 'দুপুর', 'lunch', 'dupur']);
  const dinner = has(t, ['ডিনার', 'রাতের', 'রাতে', 'dinner', 'rater', 'rate ']);
  if (has(t, ['দুটোই', 'দুইটাই', 'দুটাই', 'both', 'dutoi', 'duitai'])) return 'both';
  if (lunch && dinner) return 'both';
  if (lunch) return 'lunch';
  if (dinner) return 'dinner';
  return null;
}

function parseExtraItem(t: string): string | null {
  const eggFry = has(t, ['ডিম ভাজি', 'dim vaji', 'dim bhaji', 'egg fry', 'dim fry']);
  const eggPoach = has(t, ['ডিম পোচ', 'dim poch', 'dim poach', 'egg poach', 'egg poch']);
  const fish = has(t, ['মাছ', 'mach', 'fish']);
  const poultry = has(t, ['পোল্ট্রি', 'poultry', 'মুরগির ডিম']);
  if (eggFry) return fish ? 'egg_fish_fry' : poultry ? 'egg_chicken_fry' : 'egg_fry';
  if (eggPoach) return fish ? 'egg_fish_poach' : poultry ? 'egg_chicken_poach' : 'egg_poach';
  if (has(t, ['গরু', 'goru', 'beef'])) return 'beef';
  if (has(t, ['খাসি', 'khasi', 'mutton'])) return 'mutton';
  if (has(t, ['মুরগি', 'murgi', 'chicken'])) return 'chicken';
  return null;
}

export function parseIntent(raw: string, now: Date = new Date()): SmcIntent {
  const t = normalize(raw);
  if (!t) return { kind: 'unknown' };
  const date = parseDate(t, now);

  if (has(t, ['সাহায্য', 'help', 'কী কী পারো', 'ki ki paro', 'কি কি পারো', 'কমান্ড', 'command'])) {
    return { kind: 'help' };
  }
  if (['হাই', 'হ্যালো', 'আসসালামু', 'সালাম', 'hi', 'hello', 'hey', 'assalamu', 'salam'].some(g => t === g || t.startsWith(g + ' ')) && t.length < 30) {
    return { kind: 'greeting' };
  }

  // Manager / admin questions first (they contain meal words too).
  if (has(t, ['আপডেট দেয়নি', 'আপডেট দেয়নি', 'update deyni', 'update dey ni', 'কে কে দেয়নি', 'কারা দেয়নি', 'not updated', 'আপডেট বাকি'])) {
    return { kind: 'not_updated' };
  }
  if (has(t, ['extra কয়টা', 'extra koyta', 'এক্সট্রা কয়টা', 'extra count', 'এক্সট্রা হিসাব', 'extra hisab'])) {
    return { kind: 'extra_counts' };
  }
  if (has(t, ['কয়টা মিল', 'koyta meal', 'কতজন', 'kotojon', 'কয়জন', 'মোট মিল', 'mot meal', 'count', 'হিসাব দাও', 'আজকের হিসাব', 'ajker hisab', 'summary দাও']) &&
      !has(t, ['আমার', 'amar', 'my'])) {
    return { kind: 'counts' };
  }
  if (has(t, ['মাসের হিসাব', 'maser hisab', 'month summary', 'মাসিক হিসাব', 'মাসের summary'])) {
    return { kind: 'month_summary' };
  }
  const noticeMatch = t.match(/(?:নোটিশ|notice|ঘোষণা|announcement)\s*(?:লেখো|লিখো|বানাও|দাও|lekho|banao|dao)?\s*[:\-]?\s*(.*)$/);
  if (noticeMatch && has(t, ['নোটিশ', 'notice', 'ঘোষণা', 'announcement'])) {
    return { kind: 'notice', topic: (noticeMatch[1] || '').trim() };
  }
  const rollMatch = t.match(/(?:রোল|roll)\s*(?:নম্বর|number|no)?\s*(\d{1,6})/);
  if (rollMatch && has(t, ['রোল', 'roll'])) {
    return { kind: 'member_lookup', query: rollMatch[1] };
  }
  if (has(t, ['এর মিল', 'er meal', 'এর স্ট্যাটাস', 'er status']) && !has(t, ['আমার', 'amar'])) {
    const q = t.replace(/(এর মিল|er meal|এর স্ট্যাটাস|er status|কেমন|কী|ki|status|স্ট্যাটাস)/g, '').trim();
    if (q.length >= 2) return { kind: 'member_lookup', query: q };
  }

  if (has(t, ['কাটঅফ', 'cutoff', 'cut off', 'কখন পর্যন্ত', 'kokhon porjonto', 'সময় শেষ', 'last time'])) {
    return { kind: 'cutoff' };
  }
  if (has(t, ['বকেয়া', 'bokeya', 'due', 'ব্যালান্স', 'balance', 'কত টাকা', 'koto taka', 'পেমেন্ট', 'payment', 'জমা', 'joma', 'বিল', 'bill'])) {
    return { kind: 'due' };
  }

  // Extra item add/remove.
  const item = parseExtraItem(t);
  const meal = parseMeal(t);
  const wantsRemove = has(t, ['বাদ', 'bad dao', 'সরাও', 'sorao', 'remove', 'কেটে', 'kete', 'চাই না', 'chai na', 'lagbe na', 'লাগবে না']);
  const wantsAdd = has(t, ['extra', 'এক্সট্রা', 'যোগ', 'jog', 'add', 'চাই', 'chai', 'দাও', 'dao', 'নিবো', 'nibo', 'রাখো', 'rakho']);
  if (item && (wantsAdd || wantsRemove) && has(t, ['extra', 'এক্সট্রা', 'যোগ', 'jog', 'add', 'বাদ', 'bad', 'সরাও', 'remove', 'চাই', 'chai'])) {
    return {
      kind: wantsRemove ? 'extra_remove' : 'extra_add',
      meal: meal === 'dinner' ? 'dinner' : 'lunch',
      item,
      ...date,
    };
  }

  // Meal ON/OFF.
  const off = has(t, ['বন্ধ', 'bondho', ' off', 'off ', 'off kore', 'বাতিল', 'batil', 'খাবো না', 'khabo na', 'খাব না', 'আসবো না', 'asbo na', 'থাকবো না', 'thakbo na']);
  const on = has(t, ['চালু', 'chalu', ' on', 'on ', 'on kore', 'খোলো', 'kholo', 'খাবো', 'khabo', 'আসবো', 'asbo', 'থাকবো', 'thakbo']);
  const mealWord = has(t, ['মিল', 'meal', 'লাঞ্চ', 'ডিনার', 'lunch', 'dinner', 'দুপুর', 'রাতের']);
  if ((off || on) && (meal || mealWord)) {
    return {
      kind: 'meal_toggle',
      meal: meal ?? 'both',
      on: on && !off ? true : false,
      offTodayOnly: has(t, ['শুধু কাল', 'শুধু আগামীকাল', 'sudhu kal', 'only tomorrow', 'একদিন', 'ekdin']),
      ...date,
    };
  }

  if (has(t, ['স্ট্যাটাস', 'status', 'আমার মিল', 'amar meal', 'মিল চালু আছে', 'meal chalu ache', 'কী অবস্থা', 'ki obostha', 'extra কী', 'extra ki', 'আমার extra', 'amar extra'])) {
    return { kind: 'status', ...date };
  }

  return { kind: 'unknown' };
}

/** Validate an LLM-returned intent against the allowlist. */
export function validateIntent(value: unknown): SmcIntent | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const kinds = ['meal_toggle', 'extra_add', 'extra_remove', 'status', 'due', 'cutoff', 'counts', 'not_updated', 'extra_counts', 'member_lookup', 'notice', 'month_summary', 'help', 'greeting'];
  if (typeof v.kind !== 'string' || !kinds.includes(v.kind)) return null;
  const dateOffset = typeof v.dateOffset === 'number' && v.dateOffset >= 1 && v.dateOffset <= 14 ? Math.floor(v.dateOffset) : 1;
  const dateStr = typeof v.dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.dateStr) ? v.dateStr : undefined;
  switch (v.kind) {
    case 'meal_toggle': {
      const meal = v.meal === 'lunch' || v.meal === 'dinner' || v.meal === 'both' ? v.meal : null;
      if (!meal || typeof v.on !== 'boolean') return null;
      return { kind: 'meal_toggle', meal, on: v.on, dateOffset, dateStr, offTodayOnly: v.offTodayOnly === true };
    }
    case 'extra_add':
    case 'extra_remove': {
      const meal = v.meal === 'dinner' ? 'dinner' : 'lunch';
      if (typeof v.item !== 'string' || !(v.item in EXTRA_ITEMS)) return null;
      return { kind: v.kind, meal, item: v.item, dateOffset, dateStr };
    }
    case 'status':
      return { kind: 'status', dateOffset, dateStr };
    case 'member_lookup':
      return typeof v.query === 'string' && v.query.trim().length >= 1
        ? { kind: 'member_lookup', query: v.query.trim().slice(0, 60) }
        : null;
    case 'notice':
      return { kind: 'notice', topic: typeof v.topic === 'string' ? v.topic.slice(0, 300) : '' };
    default:
      return { kind: v.kind } as SmcIntent;
  }
}
