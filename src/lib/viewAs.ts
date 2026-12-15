// View-as (guest read-only preview) — live data + guards.
// Alex explicitly chose REAL live data in view mode (2026-12-15), served
// sanitized by the view-as-data edge function (SELECT-only, RLS untouched).
// Contact identifiers (phone/telegram/email/auth ids) are never included,
// and sanitizeViewPayload strips them again client-side as defence in depth.
// Demo data below is only the labelled fallback if the live fetch fails.
// No write path exists in this mode.

export const VIEW_ONLY_TOAST = "এটা শুধু দেখার mode — change করতে login করুন";
export const VIEW_ONLY_BANNER = "👀 View-only mode — live data, শুধু দেখা যাবে, কিছু change করা যাবে না";
export const VIEW_ONLY_BANNER_DEMO = "👀 View-only mode — শুধু দেখা যাবে, কিছু change করা যাবে না (demo data)";

export interface ViewMember {
  name: string;
  roll: string;
  lunch: boolean;
  dinner: boolean;
  updated: boolean;
  extra: string | null;
  extraItems: string[];
  monthMeals: number;
  due: number;
}

export interface ViewPayload {
  live: true;
  date: string;
  monthLabel: string | null;
  mealRate: number;
  stats: { lunchOn: number; dinnerOn: number; members: number; notUpdated: number; monthMeals: number };
  extraCounts: { label: string; count: number }[];
  members: ViewMember[];
}

const FORBIDDEN_KEYS = new Set([
  "phone", "telegram_chat_id", "telegram", "email", "user_id", "userId",
  "id", "auth_id", "password", "token", "access_token", "refresh_token",
]);

/** Recursively strip contact/auth identifiers from any payload. */
export function sanitizeViewPayload<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => sanitizeViewPayload(v)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      out[k] = sanitizeViewPayload(v);
    }
    return out as T;
  }
  return value;
}

export function isViewPayload(data: unknown): data is ViewPayload {
  const d = data as ViewPayload | null;
  return Boolean(d && d.live === true && Array.isArray(d.members) && d.stats && typeof d.date === "string");
}

export interface DemoMember {
  name: string;
  roll: string;
  lunch: boolean;
  dinner: boolean;
  extra: string | null;
  updated: boolean;
}

export const DEMO_MEMBERS: DemoMember[] = [
  { name: "ডেমো ছাত্র ১", roll: "১০১", lunch: true, dinner: true, extra: "গরু", updated: true },
  { name: "ডেমো ছাত্র ২", roll: "১০২", lunch: true, dinner: false, extra: "খাসি", updated: true },
  { name: "ডেমো ছাত্র ৩", roll: "১০৩", lunch: false, dinner: true, extra: "গরু-খাসির পরিবর্তে মুরগি", updated: true },
  { name: "ডেমো ছাত্র ৪", roll: "১০৪", lunch: true, dinner: true, extra: "ডিম ভাজি", updated: true },
  { name: "ডেমো ছাত্র ৫", roll: "১০৫", lunch: false, dinner: false, extra: null, updated: false },
  { name: "ডেমো ছাত্র ৬", roll: "১০৬", lunch: true, dinner: true, extra: null, updated: true },
];

export const DEMO_STATS = {
  lunchOn: DEMO_MEMBERS.filter((m) => m.lunch).length,
  dinnerOn: DEMO_MEMBERS.filter((m) => m.dinner).length,
  members: DEMO_MEMBERS.length,
  notUpdated: DEMO_MEMBERS.filter((m) => !m.updated).length,
  monthMeals: 732,
  due: "৳১,২৫০",
};

export const DEMO_EXTRA_ITEMS = [
  { label: "গরু", note: "মূল আইটেম — না বাছলে গরু", emoji: "🍖" },
  { label: "খাসি", note: "মূল আইটেম", emoji: "🍖" },
  { label: "গরু-খাসির পরিবর্তে মুরগি", note: "মূল আইটেম", emoji: "🍗" },
  { label: "ডিম ভাজি", note: "অন্যান্য (ডিম)", emoji: "🍳" },
  { label: "ডিম পোচ", note: "অন্যান্য (ডিম)", emoji: "🥚" },
  { label: "Custom item", note: "তুমি কি চাও extra item-এ?", emoji: "✍️" },
];

/** Every mutating action in view mode is blocked. */
export function viewModeAllowsWrite(): false {
  return false;
}

const MEAL_ACTION_RE =
  /(lunch|dinner|মিল|meal|extra|এক্সট্রা).*(on|off|চালু|বন্ধ|করো|করে দাও|দাও|যোগ|add|remove|বাদ)/i;

/** Guest AI: meal commands need login; general questions get a local demo answer. */
export function guestAiReply(text: string): { blocked: boolean; reply: string } {
  const t = text.trim();
  if (MEAL_ACTION_RE.test(t)) {
    return {
      blocked: true,
      reply: "এটা শুধু দেখার mode — মিল চালু/বন্ধ বা extra item change করতে আগে login করুন। 👀",
    };
  }
  if (/রুটিন|routine/i.test(t)) {
    return {
      blocked: false,
      reply:
        "পড়ার রুটিন (demo):\n• সকাল ৬–৮টা: আগের দিনের revision\n• ক্লাসের পর ৪–৬টা: আজকের lecture note\n• রাত ৮–১০টা: নতুন topic + viva প্রশ্ন\n• ঘুমানোর আগে ১৫ মিনিট: flashcard\n\nLogin করলে SMC AI তোমার class-এর সময় অনুযায়ী পুরো সাপ্তাহিক রুটিন table বানিয়ে দেবে।",
    };
  }
  if (/বুঝিয়ে|explain|topic|পড়া|study/i.test(t)) {
    return {
      blocked: false,
      reply:
        "Login করলে SMC AI যেকোনো topic ধাপে ধাপে বুঝিয়ে দেবে — যেমন brachial plexus, Krebs cycle, viva প্রশ্ন। View mode-এ এটা শুধু demo উত্তর।",
    };
  }
  return {
    blocked: false,
    reply:
      "আমি SMC AI (demo)। View mode-এ শুধু দেখা যাবে — login করলে মিল চালু/বন্ধ, extra item, বকেয়া, পড়ার রুটিন আর যেকোনো প্রশ্নের উত্তর পাবে।",
  };
}
