/**
 * SMC AI intent engine v2 (smc-ai-v2) — deterministic Bangla/Banglish
 * parser with conversational intelligence: extra-meal servings
 * ("extra lunch চালু করো"), quantities, multi-command sentences,
 * date ranges/weekdays, follow-ups ("কালকেও একই করো") and
 * clarification questions with quick-tap options instead of failure.
 * Zero API keys, zero cost, always available. The LLM layer
 * (supabase/functions/smc-ai) only ever returns these intents, which
 * the app re-validates here before acting. Writes always go through
 * a UI confirm step; this module never touches the DB.
 *
 * Date model (matches StudentDashboard): the system edits TOMORROW's
 * meal by default (mealDate = today + 1, cutoff today ~22:00).
 * dateOffset: 1 = tomorrow (default), 2 = day after, etc.
 * Explicit dates come back as dateStr / dateStrs (yyyy-MM-dd).
 *
 * "Extra lunch/dinner" in this system = extra_meals servings:
 * quantity servings, exactly one extra item per serving.
 * "লাঞ্চে extra ডিম ভাজি" = regular meal's extra option instead.
 * Extra items are tied to the meal being ON (alex 2026-12-15):
 * গরু/খাসি choice is compulsory — nothing selected means গরু
 * automatically (default, always recorded); custom items are
 * stored as `custom:<text>` tokens.
 */
import { makeCustomToken, sanitizeCustomExtra, isCustomExtra, DEFAULT_EXTRA_ITEM } from '@/lib/extraItems';

export type MealKind = 'lunch' | 'dinner' | 'both';

export type ClarifyOption = { label: string; intent: SmcIntent; primary?: boolean };

export type SmcIntent =
  | { kind: 'meal_toggle'; meal: MealKind; on: boolean; dateOffset: number; dateStr?: string; dateStrs?: string[]; offTodayOnly?: boolean }
  | { kind: 'extra_add'; meal: 'lunch' | 'dinner'; item: string; dateOffset: number; dateStr?: string }
  | { kind: 'extra_remove'; meal: 'lunch' | 'dinner'; item: string; dateOffset: number; dateStr?: string }
  | { kind: 'extra_meal_add'; meal: 'lunch' | 'dinner'; quantity: number; items: string[]; dateOffset: number; dateStr?: string }
  | { kind: 'extra_meal_remove'; meal: 'lunch' | 'dinner'; quantity: number | null; dateOffset: number; dateStr?: string }
  | { kind: 'clarify'; question: string; options: ClarifyOption[] }
  | { kind: 'status'; dateOffset: number; dateStr?: string }
  | { kind: 'due' }
  | { kind: 'cutoff' }
  | { kind: 'counts'; dateOffset: number }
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
  egg_fry: { label: 'ডিম ভাজি', group: 'egg_fry' },
  egg_poach: { label: 'ডিম পোচ', group: 'egg_fry' },
};

export const EXCLUSION_GROUPS: Record<string, string[]> = {
  meat: ['beef', 'mutton', 'chicken'],
  egg_fish: ['egg_fish_fry', 'egg_fish_poach', 'egg_fry', 'egg_poach'],
  egg_chicken: ['egg_chicken_fry', 'egg_chicken_poach', 'egg_fry', 'egg_poach'],
  egg_fry: ['egg_fish_fry', 'egg_fish_poach', 'egg_chicken_fry', 'egg_chicken_poach', 'egg_fry', 'egg_poach'],
};

/**
 * Extra-meal item hierarchy (alex, 2026-12-15): গরু / খাসি /
 * গরু-খাসির পরিবর্তে মুরগি are the MAIN extra items, presented
 * first and prominent, never pre-selected. Egg items are secondary.
 */
export const PRIMARY_EXTRA_ITEMS = ['beef', 'mutton', 'chicken'];
export const SECONDARY_EXTRA_ITEMS = ['egg_fry', 'egg_poach'];
export const CHIP_ITEMS = [...PRIMARY_EXTRA_ITEMS, ...SECONDARY_EXTRA_ITEMS];

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[০-৯]/g, d => String(BN_DIGITS.indexOf(d)))
    .replace(/[।!?:'"()[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const has = (t: string, words: string[]) => words.some(w => t.includes(w));

const fmtDate = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const addDaysLocal = (base: Date, n: number) => {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  d.setDate(d.getDate() + n);
  return d;
};

const WEEKDAYS: Record<string, number> = {
  'রবিবার': 0, 'robibar': 0, 'sunday': 0,
  'সোমবার': 1, 'sombar': 1, 'monday': 1,
  'মঙ্গলবার': 2, 'mongolbar': 2, 'tuesday': 2,
  'বুধবার': 3, 'budhbar': 3, 'wednesday': 3,
  'বৃহস্পতিবার': 4, 'brihoshpotibar': 4, 'thursday': 4,
  'শুক্রবার': 5, 'shukrobar': 5, 'sukrobar': 5, 'friday': 5,
  'শনিবার': 6, 'shonibar': 6, 'sonibar': 6, 'saturday': 6,
};

function findWeekday(t: string): number | null {
  for (const [name, day] of Object.entries(WEEKDAYS)) {
    if (t.includes(name)) return day;
  }
  return null;
}

/** Next occurrence of weekday strictly after today (meal dates are future). */
function nextWeekdayOffset(now: Date, weekday: number): number {
  let diff = (weekday - now.getDay() + 7) % 7;
  if (diff === 0) diff = 7;
  return diff;
}

type DateInfo = { dateOffset: number; dateStr?: string; dateStrs?: string[]; explicit: boolean };

function parseDate(t: string, now: Date, allowToday = false): DateInfo {
  // Range: "৩ দিন" / "3 din" / "আগামী ৩ দিন" (not "৩ দিনের জন্য"? same thing)
  const rangeDays = t.match(/(\d{1,2})\s*(?:দিন|din|days?)(?=$|\s|,)/);
  const until = has(t, ['পর্যন্ত', 'porjonto', 'till', 'until']);
  const weekday = findWeekday(t);
  if (until && weekday !== null) {
    const end = nextWeekdayOffset(now, weekday);
    const dates: string[] = [];
    for (let i = 1; i <= end; i++) dates.push(fmtDate(addDaysLocal(now, i)));
    return { dateOffset: 1, dateStrs: dates, explicit: true };
  }
  if (rangeDays && has(t, ['বন্ধ', 'off', 'চালু', 'on', 'থাকবো না', 'thakbo na', 'খাবো না', 'khabo na', 'ছুটি', 'chuti', 'বাড়ি', 'bari'])) {
    const n = Math.min(14, Math.max(1, Number(rangeDays[1])));
    const dates: string[] = [];
    for (let i = 1; i <= n; i++) dates.push(fmtDate(addDaysLocal(now, i)));
    return { dateOffset: 1, dateStrs: dates, explicit: true };
  }
  // Explicit dd/mm or dd-mm (optional year)
  const m = t.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    let year = m[3] ? Number(m[3]) : now.getFullYear();
    if (year < 100) year += 2000;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      const pad = (n: number) => String(n).padStart(2, '0');
      return { dateOffset: 1, dateStr: `${year}-${pad(month)}-${pad(day)}`, explicit: true };
    }
  }
  if (weekday !== null && !has(t, ['আজ', 'ajke', 'today'])) {
    return { dateOffset: nextWeekdayOffset(now, weekday), explicit: true };
  }
  if (has(t, ['পরশু', 'porshu', 'porso', 'day after'])) return { dateOffset: 2, explicit: true };
  if (has(t, ['আগামীকাল', 'কালকে', 'কাল', 'agami kal', 'agamikal', 'kalke', 'tomorrow'])) return { dateOffset: 1, explicit: true };
  if (allowToday && has(t, ['আজকে', 'আজ', 'ajke', 'aj', 'today'])) return { dateOffset: 0, explicit: true };
  return { dateOffset: 1, explicit: false };
}

function parseMeal(t: string): MealKind | null {
  const lunch = has(t, ['লাঞ্চ', 'লান্চ', 'দুপুর', 'lunch', 'lanch', 'dupur']);
  const dinner = has(t, ['ডিনার', 'রাতের', 'রাতে', 'dinner', 'diner', 'rater', 'rate ']);
  if (has(t, ['দুটোই', 'দুইটাই', 'দুটাই', 'both', 'dutoi', 'duitai', 'সব মিল', 'sob meal'])) return 'both';
  if (lunch && dinner) return 'both';
  if (lunch) return 'lunch';
  if (dinner) return 'dinner';
  return null;
}

function parseExtraItem(t: string): string | null {
  const eggFry = has(t, ['ডিম ভাজি', 'dim vaji', 'dim bhaji', 'dim baji', 'egg fry', 'dim fry']);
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

const QTY_WORDS: Record<string, number> = {
  'একটা': 1, 'একটি': 1, 'ekta': 1, 'ekti': 1, 'one': 1,
  'দুইটা': 2, 'দুটা': 2, 'দুইটি': 2, 'duita': 2, 'duta': 2, 'two': 2,
  'তিনটা': 3, 'তিনটি': 3, 'tinta': 3, 'three': 3,
  'চারটা': 4, 'charta': 4, 'four': 4,
  'পাঁচটা': 5, 'pachta': 5, 'five': 5,
};

/** Explicit quantity like "২টা", "2 ta", "দুইটা"; null when not stated. */
function parseQuantity(t: string): number | null {
  const m = t.match(/(\d{1,2})\s*(?:টা|টি|ta|ti|serving|পিস|piece|pc)(?=$|\s|,)/);
  if (m) return Math.min(10, Math.max(1, Number(m[1])));
  for (const [w, n] of Object.entries(QTY_WORDS)) {
    if (t.includes(w)) return n;
  }
  return null;
}

const OFF_WORDS = ['বন্ধ', 'bondho', 'bondo', ' off', 'off ', 'off kore', 'অফ', 'বাতিল', 'batil', 'খাবো না', 'khabo na', 'খাব না', 'আসবো না', 'asbo na', 'থাকবো না', 'thakbo na', 'বাদ', 'bad dao', 'সরাও', 'sorao', 'remove', 'কমাও', 'komao', 'চাই না', 'chai na', 'লাগবে না', 'lagbe na'];
const ON_WORDS = ['চালু', 'chalu', 'chalo', ' on', 'on ', 'on kore', 'অন করো', 'খোলো', 'kholo', 'খাবো', 'khabo', 'আসবো', 'asbo', 'থাকবো', 'thakbo'];
const ADD_WORDS = ['যোগ', 'jog', 'add', 'চাই', 'chai', 'দাও', 'dao', 'নিবো', 'nibo', 'রাখো', 'rakho', 'বাড়াও', 'barao', 'লাগবে', 'lagbe'];

function itemChips(meal: 'lunch' | 'dinner', quantity: number, date: DateInfo): ClarifyOption[] {
  return CHIP_ITEMS.map(item => ({
    label: EXTRA_ITEMS[item].label,
    primary: PRIMARY_EXTRA_ITEMS.includes(item),
    intent: {
      kind: 'extra_meal_add', meal, quantity,
      items: Array.from({ length: quantity }, () => item),
      dateOffset: date.dateOffset, dateStr: date.dateStr,
    } as SmcIntent,
  }));
}

/**
 * Custom extra item: "extra lunch-এ চিংড়ি দাও" / "custom: চিংড়ি".
 * Returns a custom:<text> token when the named item is unlisted.
 */
function parseCustomItem(t: string): string | null {
  const explicit = t.match(/custom\s*[:：]\s*(.+)$/);
  if (explicit) return makeCustomToken(explicit[1].replace(/\s*(দাও|dao|চাই|chai|যোগ করো|add করো)\s*$/, ''));
  const m = t.match(/(?:extra|এক্সট্রা|ekstra)\s*(?:lunch|dinner|লাঞ্চ|ডিনার)(?:-এ|-তে|ে|তে|e|te)?\s+(.+?)\s+(?:দাও|dao|চাই|chai|যোগ|jog|add)(?:\s|$)/);
  if (!m) return null;
  const candidate = m[1]
    .replace(/^(একটা|একটি|দুইটা|দুটা|তিনটা|\d+\s*(?:টা|টি|ta|ti)?)\s+/, '')
    .trim();
  if (!candidate || candidate.length < 2) return null;
  if (/^(চালু|বন্ধ|chalu|bondho|on|off)$/.test(candidate)) return null;
  if (/(চালু|বন্ধ|chalu|bondho|করে|করো|kore|koro|\bon\b|\boff\b)/.test(candidate)) return null;
  if (parseExtraItem(candidate)) return null;
  return makeCustomToken(candidate);
}

function parseClause(t: string, now: Date, shared: DateInfo): SmcIntent {
  const own = parseDate(t, now);
  const date: DateInfo = own.explicit ? own : shared;
  const meal = parseMeal(t);
  const item = parseExtraItem(t) || parseCustomItem(t);
  const qty = parseQuantity(t);
  const extraWord = has(t, ['extra', 'এক্সট্রা', 'ekstra', 'অতিরিক্ত', 'otirikto']);
  const off = has(t, OFF_WORDS);
  const on = has(t, ON_WORDS);
  const add = has(t, ADD_WORDS);
  const dateFields = { dateOffset: date.dateOffset, dateStr: date.dateStr };

  // --- Extra meal servings: "extra lunch চালু/বন্ধ", "extra dinner-এ ডিম ভাজি" ---
  // Adjacency matters: "লাঞ্চে extra ডিম ভাজি" is the regular meal's
  // extra option, while "extra lunch" is an extra serving.
  const extraMealPhrase =
    /(?:extra|এক্সট্রা|ekstra|অতিরিক্ত)\s*(?:lunch|dinner|লাঞ্চ|ডিনার)/.test(t) ||
    /(?:lunch|dinner|লাঞ্চ|ডিনার)\s*(?:extra|এক্সট্রা|ekstra)(?:\s|$|,)/.test(t);
  if (extraMealPhrase && (meal === 'lunch' || meal === 'dinner')) {
    if (off) {
      return { kind: 'extra_meal_remove', meal, quantity: qty, ...dateFields };
    }
    if (on || add || item) {
      const quantity = qty ?? 1;
      if (!item) {
        // Compulsory গরু/খাসি choice: nothing selected => গরু
        // automatically (default, always recorded).
        return {
          kind: 'extra_meal_add', meal, quantity,
          items: Array.from({ length: quantity }, () => DEFAULT_EXTRA_ITEM),
          ...dateFields,
        };
      }
      return {
        kind: 'extra_meal_add', meal, quantity,
        items: Array.from({ length: quantity }, () => item),
        ...dateFields,
      };
    }
    // "extra lunch কী আছে" — status question
    return { kind: 'status', ...dateFields };
  }

  // --- Extra with quantity but no meal: "২টা ডিম ভাজি দাও" ---
  if (item && qty !== null && meal !== 'lunch' && meal !== 'dinner') {
    return {
      kind: 'clarify',
      question: `🍽️ ${qty}টা ${EXTRA_ITEMS[item].label} extra — কোন মিলে দেব?`,
      options: (['lunch', 'dinner'] as const).map(m => ({
        label: m === 'lunch' ? '☀️ Extra lunch' : '🌙 Extra dinner',
        intent: {
          kind: 'extra_meal_add', meal: m, quantity: qty,
          items: Array.from({ length: qty }, () => item),
          ...dateFields,
        } as SmcIntent,
      })),
    };
  }

  // --- Extra item with quantity for a named meal: "lunch-এ ২টা ডিম ভাজি" ---
  if (item && qty !== null && qty > 1 && (meal === 'lunch' || meal === 'dinner')) {
    return {
      kind: 'extra_meal_add', meal, quantity: qty,
      items: Array.from({ length: qty }, () => item),
      ...dateFields,
    };
  }

  // --- Named item add/remove without serving phrase: "extra গরু বাদ দাও" ---
  const wantsRemoveEarly = has(t, ['বাদ', 'bad dao', 'সরাও', 'sorao', 'remove', 'কেটে', 'kete', 'চাই না', 'chai na', 'lagbe na', 'লাগবে না']);
  if (item && qty === null && (add || wantsRemoveEarly)) {
    return {
      kind: wantsRemoveEarly ? 'extra_remove' : 'extra_add',
      meal: meal === 'dinner' ? 'dinner' : 'lunch',
      item,
      ...dateFields,
    };
  }

  // --- "extra চালু/বন্ধ করো" with no meal named ---
  if (extraWord && !meal && (on || off || add)) {
    if (off) {
      return {
        kind: 'clarify',
        question: 'কোন মিলের extra বন্ধ করব?',
        options: (['lunch', 'dinner'] as const).map(m => ({
          label: m === 'lunch' ? '☀️ Extra lunch বন্ধ' : '🌙 Extra dinner বন্ধ',
          intent: { kind: 'extra_meal_remove', meal: m, quantity: null, ...dateFields } as SmcIntent,
        })),
      };
    }
    return {
      kind: 'clarify',
      question: 'কোন মিলে extra চালু করব? (আইটেম না বাছলে গরু default)',
      options: (['lunch', 'dinner'] as const).map(m => ({
        label: m === 'lunch' ? '☀️ Extra lunch (গরু)' : '🌙 Extra dinner (গরু)',
        intent: {
          kind: 'extra_meal_add', meal: m, quantity: qty ?? 1,
          items: Array.from({ length: qty ?? 1 }, () => DEFAULT_EXTRA_ITEM),
          ...dateFields,
        } as SmcIntent,
      })),
    };
  }

  // --- Regular meal extra option: "লাঞ্চে extra ডিম ভাজি দাও" ---
  const wantsRemove = has(t, ['বাদ', 'bad dao', 'সরাও', 'sorao', 'remove', 'কেটে', 'kete', 'চাই না', 'chai na', 'lagbe na', 'লাগবে না']);
  if (item && (add || wantsRemove || extraWord)) {
    return {
      kind: wantsRemove ? 'extra_remove' : 'extra_add',
      meal: meal === 'dinner' ? 'dinner' : 'lunch',
      item,
      ...dateFields,
    };
  }

  // --- Meal ON/OFF (incl. ranges) ---
  const mealWord = has(t, ['মিল', 'meal', 'লাঞ্চ', 'ডিনার', 'lunch', 'dinner', 'দুপুর', 'রাতের', 'ছুটি', 'chuti']);
  if ((off || on) && (meal || mealWord)) {
    return {
      kind: 'meal_toggle',
      meal: meal ?? 'both',
      on: on && !off,
      offTodayOnly: has(t, ['শুধু কাল', 'শুধু আগামীকাল', 'sudhu kal', 'only tomorrow', 'একদিন', 'ekdin']) && !date.dateStrs,
      dateOffset: date.dateOffset,
      dateStr: date.dateStr,
      dateStrs: date.dateStrs,
    };
  }

  if (has(t, ['স্ট্যাটাস', 'status', 'আমার মিল', 'amar meal', 'মিল চালু আছে', 'meal chalu ache', 'কী অবস্থা', 'ki obostha', 'extra কী', 'extra ki', 'আমার extra', 'amar extra'])) {
    const d = parseDate(t, now, true);
    return { kind: 'status', dateOffset: d.dateOffset, dateStr: d.dateStr };
  }

  return { kind: 'unknown' };
}

/** Follow-up / correction handling against the last write intent. */
function parseFollowUp(t: string, last: SmcIntent | null): SmcIntent[] | null {
  if (!last) return null;
  const writeKinds = ['meal_toggle', 'extra_add', 'extra_remove', 'extra_meal_add', 'extra_meal_remove'];
  if (!writeKinds.includes(last.kind)) return null;

  // Correction: "না, off না, on করো" / "on না, off করো"
  if (last.kind === 'meal_toggle' && has(t, ['না', 'na,', 'na '])) {
    if (has(t, ['off না', 'off na', 'বন্ধ না', 'bondho na']) && has(t, ON_WORDS)) {
      return [{ ...last, on: true }];
    }
    if (has(t, ['on না', 'on na', 'চালু না', 'chalu na']) && has(t, OFF_WORDS)) {
      return [{ ...last, on: false }];
    }
  }

  // "কালকেও একই করো" / "পরশুও একই" — same thing, next day
  if (has(t, ['একই করো', 'একইটা', 'ekoi koro', 'ekoi', 'same', 'ওটাই আবার', 'otai abar'])) {
    const bump = has(t, ['পরশু', 'porshu']) ? 2 : 1;
    const l = last as Extract<SmcIntent, { dateOffset: number }>;
    if ('dateOffset' in l) {
      return [{ ...l, dateOffset: Math.min(14, l.dateOffset + bump), dateStr: undefined, dateStrs: undefined } as SmcIntent];
    }
  }

  // "ওটাই dinner-এও দাও" / "lunch-এও দাও" — same thing for the other meal
  const meal = parseMeal(t);
  if (meal && meal !== 'both' && has(t, ['ওটাই', 'otai', 'একই', 'ekoi', 'এও', 'eo '])) {
    if (last.kind === 'extra_meal_add' || last.kind === 'extra_meal_remove' || last.kind === 'extra_add' || last.kind === 'extra_remove') {
      return [{ ...last, meal }];
    }
    if (last.kind === 'meal_toggle') return [{ ...last, meal }];
  }

  // "আরেকটা বাড়াও" — one more serving of the same
  if (has(t, ['আরেকটা', 'arekta', 'আরও একটা', 'aro ekta', 'one more']) && has(t, ['বাড়াও', 'barao', 'দাও', 'dao', 'add', 'যোগ'])) {
    if (last.kind === 'extra_meal_add') {
      return [{ ...last, quantity: 1, items: [last.items[0] || 'egg_fry'] }];
    }
    if (last.kind === 'extra_add') {
      return [{
        kind: 'extra_meal_add', meal: last.meal, quantity: 1, items: [last.item],
        dateOffset: last.dateOffset, dateStr: last.dateStr,
      }];
    }
  }

  // "একটা কমাও" — one serving less
  if (has(t, ['কমাও', 'komao']) && last.kind === 'extra_meal_add') {
    return [{ kind: 'extra_meal_remove', meal: last.meal, quantity: 1, dateOffset: last.dateOffset, dateStr: last.dateStr }];
  }

  return null;
}

/**
 * Parse a full message into one or more intents (multi-command).
 * `last` = last write intent in this chat session, for follow-ups.
 */
export function parseIntents(raw: string, now: Date = new Date(), last: SmcIntent | null = null): SmcIntent[] {
  const t = normalize(raw);
  if (!t) return [{ kind: 'unknown' }];

  const follow = parseFollowUp(t, last);
  if (follow) return follow;

  if (has(t, ['সাহায্য', 'help', 'কী কী পারো', 'ki ki paro', 'কি কি পারো', 'কমান্ড', 'command'])) {
    return [{ kind: 'help' }];
  }
  if (['হাই', 'হ্যালো', 'আসসালামু', 'সালাম', 'hi', 'hello', 'hey', 'assalamu', 'salam'].some(g => t === g || t.startsWith(g + ' ')) && t.length < 30) {
    return [{ kind: 'greeting' }];
  }

  // Manager / admin questions first (they contain meal words too).
  if (has(t, ['আপডেট দেয়নি', 'আপডেট দেয়নি', 'update deyni', 'update dey ni', 'কে কে দেয়নি', 'কারা দেয়নি', 'not updated', 'আপডেট বাকি'])) {
    return [{ kind: 'not_updated' }];
  }
  if (has(t, ['extra কয়টা', 'extra koyta', 'এক্সট্রা কয়টা', 'extra count', 'এক্সট্রা হিসাব', 'extra hisab'])) {
    return [{ kind: 'extra_counts' }];
  }
  if (has(t, ['কয়টা মিল', 'koyta meal', 'কতজন', 'kotojon', 'কয়জন', 'মোট মিল', 'mot meal', 'count', 'হিসাব দাও', 'আজকের হিসাব', 'ajker hisab', 'summary দাও']) &&
      !has(t, ['আমার', 'amar', 'my'])) {
    const d = parseDate(t, now, true);
    return [{ kind: 'counts', dateOffset: d.explicit ? d.dateOffset : 1 }];
  }
  if (has(t, ['মাসের হিসাব', 'maser hisab', 'month summary', 'মাসিক হিসাব', 'মাসের summary'])) {
    return [{ kind: 'month_summary' }];
  }
  const noticeMatch = t.match(/(?:নোটিশ|notice|ঘোষণা|announcement)\s*(?:লেখো|লিখো|বানাও|দাও|lekho|banao|dao)?\s*[:\-]?\s*(.*)$/);
  if (noticeMatch && has(t, ['নোটিশ', 'notice', 'ঘোষণা', 'announcement'])) {
    return [{ kind: 'notice', topic: (noticeMatch[1] || '').trim() }];
  }
  const rollMatch = t.match(/(?:রোল|roll)\s*(?:নম্বর|number|no)?\s*(\d{1,6})/);
  if (rollMatch && has(t, ['রোল', 'roll'])) {
    return [{ kind: 'member_lookup', query: rollMatch[1] }];
  }
  if (has(t, ['এর মিল', 'er meal', 'এর স্ট্যাটাস', 'er status']) && !has(t, ['আমার', 'amar'])) {
    const q = t.replace(/(এর মিল|er meal|এর স্ট্যাটাস|er status|কেমন|কী|ki|status|স্ট্যাটাস)/g, '').trim();
    if (q.length >= 2) return [{ kind: 'member_lookup', query: q }];
  }
  if (has(t, ['কাটঅফ', 'cutoff', 'cut off', 'কখন পর্যন্ত', 'kokhon porjonto', 'সময় শেষ', 'last time'])) {
    return [{ kind: 'cutoff' }];
  }
  if (has(t, ['বকেয়া', 'bokeya', 'due', 'ব্যালান্স', 'balance', 'কত টাকা', 'koto taka', 'পেমেন্ট', 'payment', 'জমা', 'joma', 'বিল', 'bill'])) {
    return [{ kind: 'due' }];
  }

  // Multi-command: split clauses, shared date from the whole message.
  const shared = parseDate(t, now);
  const clauses = t
    .replace(/\s+(?:আর|এবং|and|তারপর|tarpor)\s+/g, ',')
    .split(',')
    .map(c => c.trim())
    .filter(c => c.length >= 2);
  if (clauses.length > 1) {
    const intents = clauses.map(c => parseClause(c, now, shared)).filter(i => i.kind !== 'unknown');
    if (intents.length > 1) return intents.slice(0, 6);
    if (intents.length === 1) return intents;
  }
  return [parseClause(t, now, shared)];
}

/** Back-compat single-intent parse (first intent). */
export function parseIntent(raw: string, now: Date = new Date()): SmcIntent {
  return parseIntents(raw, now)[0] || { kind: 'unknown' };
}

/** Validate an LLM-returned intent against the allowlist. */
export function validateIntent(value: unknown, depth = 0): SmcIntent | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const kinds = ['meal_toggle', 'extra_add', 'extra_remove', 'extra_meal_add', 'extra_meal_remove', 'clarify', 'status', 'due', 'cutoff', 'counts', 'not_updated', 'extra_counts', 'member_lookup', 'notice', 'month_summary', 'help', 'greeting'];
  if (typeof v.kind !== 'string' || !kinds.includes(v.kind)) return null;
  const dateOffset = typeof v.dateOffset === 'number' && v.dateOffset >= 0 && v.dateOffset <= 14 ? Math.floor(v.dateOffset) : 1;
  const dateStr = typeof v.dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.dateStr) ? v.dateStr : undefined;
  const dateStrs = Array.isArray(v.dateStrs)
    ? v.dateStrs.filter((s): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)).slice(0, 14)
    : undefined;
  switch (v.kind) {
    case 'meal_toggle': {
      const meal = v.meal === 'lunch' || v.meal === 'dinner' || v.meal === 'both' ? v.meal : null;
      if (!meal || typeof v.on !== 'boolean') return null;
      return { kind: 'meal_toggle', meal, on: v.on, dateOffset, dateStr, dateStrs: dateStrs?.length ? dateStrs : undefined, offTodayOnly: v.offTodayOnly === true };
    }
    case 'extra_add':
    case 'extra_remove': {
      const meal = v.meal === 'dinner' ? 'dinner' : 'lunch';
      if (typeof v.item !== 'string') return null;
      if (isCustomExtra(v.item)) {
        const token = makeCustomToken(sanitizeCustomExtra(v.item.slice('custom:'.length)));
        return token ? { kind: v.kind, meal, item: token, dateOffset, dateStr } : null;
      }
      if (!(v.item in EXTRA_ITEMS)) return null;
      return { kind: v.kind, meal, item: v.item, dateOffset, dateStr };
    }
    case 'extra_meal_add': {
      const meal = v.meal === 'dinner' ? 'dinner' : 'lunch';
      const quantity = typeof v.quantity === 'number' ? Math.min(10, Math.max(1, Math.floor(v.quantity))) : 1;
      const items = Array.isArray(v.items)
        ? v.items
            .filter((i): i is string => typeof i === 'string' && (i in EXTRA_ITEMS || isCustomExtra(i)))
            .map(i => (isCustomExtra(i) ? makeCustomToken(i.slice('custom:'.length)) || DEFAULT_EXTRA_ITEM : i))
        : [];
      if (!items.length) return null;
      while (items.length < quantity) items.push(items[items.length - 1]);
      return { kind: 'extra_meal_add', meal, quantity, items: items.slice(0, quantity), dateOffset, dateStr };
    }
    case 'extra_meal_remove': {
      const meal = v.meal === 'dinner' ? 'dinner' : 'lunch';
      const quantity = typeof v.quantity === 'number' ? Math.min(10, Math.max(1, Math.floor(v.quantity))) : null;
      return { kind: 'extra_meal_remove', meal, quantity, dateOffset, dateStr };
    }
    case 'clarify': {
      if (depth > 1 || typeof v.question !== 'string' || !Array.isArray(v.options)) return null;
      const options: ClarifyOption[] = [];
      for (const o of v.options.slice(0, 6)) {
        if (!o || typeof o !== 'object') continue;
        const opt = o as Record<string, unknown>;
        const intent = validateIntent(opt.intent, depth + 1);
        if (typeof opt.label === 'string' && intent) {
          options.push({ label: opt.label.slice(0, 60), intent, primary: opt.primary === true });
        }
      }
      return options.length ? { kind: 'clarify', question: v.question.slice(0, 300), options } : null;
    }
    case 'status':
      return { kind: 'status', dateOffset, dateStr };
    case 'counts':
      return { kind: 'counts', dateOffset };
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

/** Validate an LLM-returned intent list (multi-command). */
export function validateIntents(value: unknown): SmcIntent[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list
    .map(v => validateIntent(v))
    .filter((i): i is SmcIntent => i !== null)
    .slice(0, 6);
}
