// view-as-data v2 replica — public READ-ONLY live payload for the guest "View as"
// mode (alex explicitly chose real live data in view mode, 2026-12-15).
// Marker: view-as-live-data-v2-replica
//
// Safety contract:
// - SELECTs only. No write path exists in this function.
// - Table RLS is NOT weakened: anonymous clients never query tables
//   directly; this function uses the service role server-side and
//   returns a sanitized payload.
// - Contact identifiers are NEVER included: no phone, no
//   telegram_chat_id, no email, no auth/user ids, no tokens.
// - 60s in-memory cache + basic per-IP rate limit protect the DB.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

const EXTRA_LABELS: Record<string, string> = {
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

function extraLabel(token: string): string {
  if (token.startsWith('custom:')) return token.slice('custom:'.length);
  return EXTRA_LABELS[token] || token;
}
function parseTokens(raw: unknown): string[] {
  return String(raw || '').split(',').map((s) => s.trim()).filter(Boolean);
}
function dhakaToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
}
function extraEquivalent(e: any): number {
  const explicit = Number(e?.meal_count_equivalent);
  if (explicit > 1) return explicit;
  const d = e?.meal_date ? new Date(`${e.meal_date}T00:00:00Z`) : null;
  const feast = e?.is_feast_day || (d ? [1, 5].includes(d.getUTCDay()) : false);
  return feast ? 3 : 1;
}

let cache: { at: number; body: string } | null = null;
const hits = new Map<string, { count: number; resetAt: number }>();

async function buildPayload(supabase: any) {
  const today = dhakaToday();
  const [profilesRes, todayMealsRes, todayExtrasRes, monthsRes] = await Promise.all([
    supabase.from('profiles').select('user_id, full_name, roll_number').eq('is_active', true),
    supabase.from('daily_meals').select('user_id, lunch, dinner, lunch_extra_option, dinner_extra_option').eq('meal_date', today),
    supabase.from('extra_meals').select('user_id, meal_type, quantity, extra_option').eq('meal_date', today),
    supabase.from('meal_months').select('id, month, year, is_active, start_date, end_date, meal_rate, extra_charge, min_meals').order('created_at', { ascending: false }),
  ]);
  for (const r of [profilesRes, todayMealsRes, todayExtrasRes, monthsRes]) {
    if (r.error) throw r.error;
  }
  const profiles = profilesRes.data || [];
  const todayMeals = new Map((todayMealsRes.data || []).map((m: any) => [m.user_id, m]));
  const months = monthsRes.data || [];
  const [y, mo] = today.split('-').map(Number);
  const mealMonth =
    months.find((m: any) => m.start_date && m.end_date && m.start_date <= today && m.end_date >= today) ||
    months.find((m: any) => m.is_active) ||
    months.find((m: any) => m.month === mo && m.year === y) ||
    months[0] || null;
  const start = mealMonth?.start_date || `${y}-${String(mo).padStart(2, '0')}-01`;
  const end = mealMonth?.end_date || today;

  const [monthMealsRes, monthExtrasRes, paymentsRes, balancesRes] = await Promise.all([
    supabase.from('daily_meals').select('user_id, meal_date, lunch, dinner').gte('meal_date', start).lte('meal_date', end),
    supabase.from('extra_meals').select('user_id, meal_date, meal_type, quantity, meal_count_equivalent, is_feast_day').gte('meal_date', start).lte('meal_date', end),
    mealMonth ? supabase.from('payments').select('user_id, amount').eq('month_id', mealMonth.id) : Promise.resolve({ data: [], error: null }),
    mealMonth ? supabase.from('member_balances').select('user_id, carry_forward, meal_count_override').eq('month_id', mealMonth.id) : Promise.resolve({ data: [], error: null }),
  ]);
  for (const r of [monthMealsRes, monthExtrasRes, paymentsRes, balancesRes]) {
    if (r.error) throw r.error;
  }

  const mealByUserDate = new Map<string, any>();
  const monthMealCount = new Map<string, number>();
  let monthMealsTotal = 0;
  for (const m of monthMealsRes.data || []) {
    mealByUserDate.set(`${m.user_id}|${m.meal_date}`, m);
    const c = (m.lunch ? 1 : 0) + (m.dinner ? 1 : 0);
    monthMealCount.set(m.user_id, (monthMealCount.get(m.user_id) || 0) + c);
    monthMealsTotal += c;
  }
  const isOn = (userId: string, date: string, type: string) => {
    const m = mealByUserDate.get(`${userId}|${date}`);
    if (!m) return true; // missing row = default ON (existing rule)
    return type === 'dinner' ? m.dinner !== false : m.lunch !== false;
  };
  for (const e of monthExtrasRes.data || []) {
    if (!isOn(e.user_id, e.meal_date, e.meal_type)) continue; // orphan extra never counts
    const c = (Number(e.quantity) || 0) * extraEquivalent(e);
    monthMealCount.set(e.user_id, (monthMealCount.get(e.user_id) || 0) + c);
    monthMealsTotal += c;
  }
  const paidByUser = new Map<string, number>();
  for (const p of paymentsRes.data || []) paidByUser.set(p.user_id, (paidByUser.get(p.user_id) || 0) + Number(p.amount || 0));
  const balanceByUser = new Map((balancesRes.data || []).map((b: any) => [b.user_id, b]));

  // Today's extra items per member (servings first, regular option fallback),
  // only for meals that are ON.
  const extraByUser = new Map<string, string[]>();
  const extraCounts = new Map<string, number>();
  const servedKeys = new Set<string>();
  for (const e of todayExtrasRes.data || []) {
    const meal = todayMeals.get(e.user_id);
    const on = !meal || (e.meal_type === 'dinner' ? meal.dinner !== false : meal.lunch !== false);
    if (!on) continue;
    servedKeys.add(`${e.user_id}|${e.meal_type}`);
    const tokens = parseTokens(e.extra_option);
    const qty = Number(e.quantity) || tokens.length || 1;
    const items = tokens.length ? tokens : ['beef'];
    for (let i = 0; i < qty; i++) {
      const label = extraLabel(items[Math.min(i, items.length - 1)]);
      extraByUser.set(e.user_id, [...(extraByUser.get(e.user_id) || []), label]);
      extraCounts.set(label, (extraCounts.get(label) || 0) + 1);
    }
  }
  for (const [userId, meal] of todayMeals) {
    for (const type of ['lunch', 'dinner'] as const) {
      if (meal[type] === false || servedKeys.has(`${userId}|${type}`)) continue;
      for (const token of parseTokens(meal[`${type}_extra_option`])) {
        const label = extraLabel(token);
        extraByUser.set(userId, [...(extraByUser.get(userId) || []), label]);
        extraCounts.set(label, (extraCounts.get(label) || 0) + 1);
      }
    }
  }

  const rate = mealMonth ? Number(mealMonth.meal_rate) || 0 : 0;
  const extraCharge = mealMonth ? Number(mealMonth.extra_charge ?? 0) : 0;
  const minMeals = mealMonth ? Number(mealMonth.min_meals ?? 0) : 0;

  const members = profiles
    .map((p: any) => {
      const meal = todayMeals.get(p.user_id);
      let totalMeals = monthMealCount.get(p.user_id) || 0;
      const bal = balanceByUser.get(p.user_id);
      if (bal && bal.meal_count_override !== null && bal.meal_count_override !== undefined) {
        totalMeals = Number(bal.meal_count_override);
      }
      const effective = minMeals > 0 && totalMeals < minMeals ? minMeals : totalMeals;
      const due = effective * rate + extraCharge + Number(bal?.carry_forward || 0) - (paidByUser.get(p.user_id) || 0);
      const extras = extraByUser.get(p.user_id) || [];
      return {
        name: p.full_name || 'সদস্য',
        roll: p.roll_number ? String(p.roll_number) : '',
        lunch: meal ? meal.lunch !== false : true,
        dinner: meal ? meal.dinner !== false : true,
        updated: Boolean(meal),
        extra: extras.length ? extras.join(', ') : null,
        extraItems: extras,
        monthMeals: effective,
        due: Math.round(due),
      };
    })
    .sort((a: any, b: any) => (parseInt(a.roll) || 9999) - (parseInt(b.roll) || 9999) || a.name.localeCompare(b.name));

  return {
    live: true,
    date: today,
    monthLabel: mealMonth ? `${mealMonth.month}/${mealMonth.year}` : null,
    mealRate: rate,
    stats: {
      lunchOn: members.filter((m: any) => m.lunch).length,
      dinnerOn: members.filter((m: any) => m.dinner).length,
      members: members.length,
      notUpdated: members.filter((m: any) => !m.updated).length,
      monthMeals: Math.round(monthMealsTotal),
    },
    extraCounts: [...extraCounts.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count),
    members,
  };
}


// Replica tables for the exact-component View-as mode. User ids are
// anonymized to stable u1/u2... (join keys only), row/month ids likewise.
// phone/telegram/email/auth ids/notes/verified_by never leave the server.
async function buildTables(supabase: any, today: string) {
  const since = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
  const q = (t: string, cols: string) => supabase.from(t).select(cols);
  const [profiles, roles, months, daily, extra, payments, balances, settings, feast, specialItems, specialResp, offPeriods, carry] =
    await Promise.all([
      q('profiles', 'id, user_id, full_name, roll_number, year, gender, is_active, created_at, updated_at'),
      q('user_roles', 'user_id, role'),
      q('meal_months', 'id, month, year, is_active, start_date, end_date, meal_rate, extra_charge, min_meals, total_expense, manager_user_id, next_manager_user_id, created_at, updated_at'),
      q('daily_meals', 'id, user_id, meal_date, lunch, dinner, lunch_extra_option, dinner_extra_option, lunch_off_today_only, dinner_off_today_only, created_at, updated_at').gte('meal_date', since),
      q('extra_meals', 'id, user_id, meal_date, meal_type, quantity, extra_option, meal_count_equivalent, is_feast_day, reason, created_at').gte('meal_date', since),
      q('payments', 'id, user_id, month_id, amount, payment_date, payment_method, is_verified, created_at'),
      q('member_balances', 'id, user_id, month_id, carry_forward, meal_count_override, total_amount, total_meals, total_paid, created_at, updated_at'),
      q('app_settings', 'id, meal_cutoff_hour, meal_cutoff_minute, signup_enabled, telegram_enabled, telegram_schedule_times, updated_at'),
      q('feast_day_config', 'id, feast_date, meal_type, meal_count_equivalent, note, created_at'),
      q('special_day_items', 'id, item_date, item_name, created_at'),
      q('special_day_responses', 'id, item_id, user_id, opted_in, created_at'),
      q('meal_off_periods', 'id, user_id, start_date, end_date, created_at'),
      q('carry_logs', 'id, source_date, target_date, inserted_count, skipped_count, total_active_users, updated_count, created_at'),
    ]);
  const uid = new Map<string, string>();
  const anonUser = (id: unknown) => {
    if (!id) return null;
    const k = String(id);
    if (!uid.has(k)) uid.set(k, `u${uid.size + 1}`);
    return uid.get(k);
  };
  const mid = new Map<string, string>();
  const anonMonth = (id: unknown) => {
    if (!id) return null;
    const k = String(id);
    if (!mid.has(k)) mid.set(k, `m${mid.size + 1}`);
    return mid.get(k);
  };
  let rowSeq = 0;
  const scrub = (rows: any[] | null, opts: { user?: boolean; month?: boolean } = {}) =>
    (rows || []).map((r: any) => {
      const out: Record<string, unknown> = { ...r };
      if ('id' in out) out.id = `r${++rowSeq}`;
      if (opts.user && 'user_id' in out) out.user_id = anonUser(out.user_id);
      if (opts.month && 'month_id' in out) out.month_id = anonMonth(out.month_id);
      return out;
    });
  const monthRows = (months.data || []).map((m: any) => ({
    ...m,
    id: anonMonth(m.id),
    manager_user_id: anonUser(m.manager_user_id),
    next_manager_user_id: anonUser(m.next_manager_user_id),
  }));
  // special_day_responses.item_id must match special_day_items.id
  const itemIds = new Map<string, string>();
  const specialItemRows = (specialItems.data || []).map((r: any) => {
    const nid = `r${++rowSeq}`;
    itemIds.set(String(r.id), nid);
    return { ...r, id: nid };
  });
  const specialRespRows = (specialResp.data || []).map((r: any) => ({
    ...r, id: `r${++rowSeq}`, item_id: itemIds.get(String(r.item_id)) || r.item_id,
    user_id: anonUser(r.user_id),
  }));
  return {
    profiles: scrub(profiles.data, { user: true }),
    user_roles: scrub(roles.data, { user: true }),
    meal_months: monthRows,
    daily_meals: scrub(daily.data, { user: true }),
    extra_meals: scrub(extra.data, { user: true }),
    payments: scrub(payments.data, { user: true, month: true }),
    member_balances: scrub(balances.data, { user: true, month: true }),
    app_settings: scrub(settings.data),
    feast_day_config: scrub(feast.data),
    special_day_items: specialItemRows,
    special_day_responses: specialRespRows,
    meal_off_periods: scrub(offPeriods.data, { user: true }),
    carry_logs: scrub(carry.data),
  };
}

async function generalAiReply(message: string, history: any[]) {
  const key = Deno.env.get('GEMINI_API_KEY');
  if (!key) return null;
  const prompt = `You are SMC AI, an intelligent general assistant for Satkhira Medical College hostel students. Answer in the user's language (Bangla/Banglish/English), helpful for study, routines, writing, math, general questions. This is view-only guest mode: never claim to change meals; if asked to change a meal, say login is needed.\n\nHistory:\n${(history || []).slice(-6).map((h: any) => `${h.role}: ${String(h.text || '').slice(0, 500)}`).join('\n')}\n\nUser: ${message.slice(0, 2000)}`;
  for (const model of ['gemini-3.5-flash-lite', 'gemini-2.5-flash-lite']) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { maxOutputTokens: 2048, temperature: 0.35 } }) },
      );
      if (!res.ok) continue;
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || '').join('').trim();
      if (text) return text.slice(0, 7000);
    } catch { /* try next model */ }
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'GET' && req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'read-only' }), {
      status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const now = Date.now();
  const hit = hits.get(ip);
  if (!hit || hit.resetAt < now) hits.set(ip, { count: 1, resetAt: now + 60_000 });
  else if (++hit.count > 60) {
    return new Response(JSON.stringify({ error: 'rate limited' }), {
      status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  if (req.method === 'POST') {
    try {
      const body = await req.clone().json().catch(() => null);
      if (body?.action === 'general') {
        const reply = await generalAiReply(String(body.message || ''), body.history || []);
        return new Response(JSON.stringify(reply ? { available: true, reply } : { available: false, reason: 'error' }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    } catch { /* fall through to payload */ }
  }
  if (cache && now - cache.at < 60_000) {
    return new Response(cache.body, {
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' },
    });
  }
  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );
    const payload = { ...(await buildPayload(supabase)), tables: await buildTables(supabase, dhakaToday()) };
    const body = JSON.stringify(payload);
    cache = { at: now, body };
    return new Response(body, {
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' },
    });
  } catch (err) {
    console.error('view-as-data error', err instanceof Error ? err.message : 'unknown');
    return new Response(JSON.stringify({ error: 'live data unavailable' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
