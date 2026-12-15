import { format, addDays } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import { fetchResolvedMealMonth, getMealMonthDateRange } from '@/lib/mealMonth';
import { getExtraMealEquivalent } from '@/lib/feastDay';
import { sendTelegramMealNotification, escapeHtml } from '@/lib/notify';
import { EXTRA_ITEMS, EXCLUSION_GROUPS, type SmcIntent } from './intent';

/**
 * SMC AI actions — all reads/writes go through the logged-in user's
 * own Supabase session, so existing RLS + month-scope rules apply
 * exactly as in the dashboards. No service-role, no bypass.
 * Writes are only called after the chat UI confirm step.
 */

export type AiContext = {
  userId: string;
  name: string;
  roll: string;
  isPrivileged: boolean; // manager / admin / historical manager
};

export function resolveDate(intent: { dateOffset: number; dateStr?: string }): string {
  if (intent.dateStr) return intent.dateStr;
  return format(addDays(new Date(), intent.dateOffset), 'yyyy-MM-dd');
}

export function prettyDate(dateStr: string): string {
  return format(new Date(dateStr + 'T00:00:00'), 'dd MMM yyyy');
}

export async function fetchCutoff(): Promise<{ hour: number; minute: number }> {
  try {
    const { data } = await supabase
      .from('app_settings' as any)
      .select('meal_cutoff_hour, meal_cutoff_minute')
      .eq('id', 1)
      .single();
    return {
      hour: (data as any)?.meal_cutoff_hour ?? 22,
      minute: (data as any)?.meal_cutoff_minute ?? 0,
    };
  } catch {
    return { hour: 22, minute: 0 };
  }
}

/** Editable until cutoff time on the day BEFORE the meal date. */
export function isEditable(dateStr: string, cutoff: { hour: number; minute: number }): boolean {
  const mealDay = new Date(dateStr + 'T00:00:00');
  const deadline = addDays(mealDay, -1);
  deadline.setHours(cutoff.hour, cutoff.minute, 0, 0);
  return new Date() < deadline;
}

const mealLabel = (m: string) => (m === 'lunch' ? 'লাঞ্চ' : m === 'dinner' ? 'ডিনার' : 'লাঞ্চ + ডিনার');

export function describeWrite(intent: SmcIntent): string | null {
  if (intent.kind === 'meal_toggle') {
    const dateStr = resolveDate(intent);
    return `${prettyDate(dateStr)} তারিখের ${mealLabel(intent.meal)} ${intent.on ? 'চালু ✅' : 'বন্ধ ❌'}${!intent.on && intent.offTodayOnly ? ' (শুধু ওই দিনের জন্য)' : ''}${!intent.on ? '\n⚠️ বন্ধ করলে ওই মিলের extra item-ও বন্ধ হয়ে যাবে।' : ''}`;
  }
  if (intent.kind === 'extra_add' || intent.kind === 'extra_remove') {
    const dateStr = resolveDate(intent);
    return `${prettyDate(dateStr)} তারিখের ${mealLabel(intent.meal)} extra: ${EXTRA_ITEMS[intent.item]?.label || intent.item} ${intent.kind === 'extra_add' ? 'যোগ ➕' : 'বাদ ➖'}`;
  }
  return null;
}

async function getOrCreateRow(userId: string, dateStr: string) {
  const { data } = await supabase
    .from('daily_meals')
    .select('*')
    .eq('user_id', userId)
    .eq('meal_date', dateStr)
    .maybeSingle();
  return data as any | null;
}

export async function executeWrite(ctx: AiContext, intent: SmcIntent): Promise<string> {
  const cutoff = await fetchCutoff();

  if (intent.kind === 'meal_toggle') {
    const dateStr = resolveDate(intent);
    if (!isEditable(dateStr, cutoff)) {
      return `⏰ ${prettyDate(dateStr)}-এর মিল আপডেটের কাটঅফ (${cutoff.hour}:${String(cutoff.minute).padStart(2, '0')}) পার হয়ে গেছে, তাই এখন আর পরিবর্তন করা যাবে না।`;
    }
    const meals = intent.meal === 'both' ? (['lunch', 'dinner'] as const) : [intent.meal];
    const row = await getOrCreateRow(ctx.userId, dateStr);
    const payload: Record<string, unknown> = {};
    for (const m of meals) {
      payload[m] = intent.on;
      payload[`${m}_off_today_only`] = intent.on ? false : !!intent.offTodayOnly;
      if (!intent.on) payload[`${m}_extra_option`] = null;
    }
    const { error } = row
      ? await supabase.from('daily_meals').update(payload).eq('id', row.id)
      : await supabase.from('daily_meals').insert({ user_id: ctx.userId, meal_date: dateStr, ...payload });
    if (error) return `❌ আপডেট ব্যর্থ: ${error.message}`;

    if (!intent.on) {
      for (const m of meals) {
        await supabase.from('extra_meals').delete()
          .eq('user_id', ctx.userId).eq('meal_date', dateStr).eq('meal_type', m);
      }
    }
    void sendTelegramMealNotification({
      userId: ctx.userId,
      roll: ctx.roll,
      name: ctx.name,
      message: `${intent.on ? '✅' : '❌'} <b>${mealLabel(intent.meal)} ${intent.on ? 'চালু' : 'বন্ধ'} হয়েছে</b> (SMC AI)\n📅 ${prettyDate(dateStr)}\n👤 <b>${escapeHtml(ctx.name)}</b> · রোল <b>${escapeHtml(ctx.roll)}</b>`,
    });
    return `✅ হয়ে গেছে! ${prettyDate(dateStr)}-এর ${mealLabel(intent.meal)} ${intent.on ? 'চালু' : 'বন্ধ'} করা হয়েছে।`;
  }

  if (intent.kind === 'extra_add' || intent.kind === 'extra_remove') {
    const dateStr = resolveDate(intent);
    if (!isEditable(dateStr, cutoff)) {
      return `⏰ কাটঅফ পার হয়ে গেছে, ${prettyDate(dateStr)}-এর extra এখন আর পরিবর্তন করা যাবে না।`;
    }
    const row = await getOrCreateRow(ctx.userId, dateStr);
    const field = `${intent.meal}_extra_option`;
    let current: string[] = String(row?.[field] || '').split(',').map(s => s.trim()).filter(Boolean);
    if (intent.kind === 'extra_add') {
      const group = EXTRA_ITEMS[intent.item]?.group;
      if (group && EXCLUSION_GROUPS[group]) {
        current = current.filter(v => !EXCLUSION_GROUPS[group].includes(v));
      }
      if (!current.includes(intent.item)) current.push(intent.item);
    } else {
      current = current.filter(v => v !== intent.item);
    }
    const stored = current.length ? current.join(',') : null;
    const { error } = row
      ? await supabase.from('daily_meals').update({ [field]: stored }).eq('id', row.id)
      : await supabase.from('daily_meals').insert({ user_id: ctx.userId, meal_date: dateStr, [field]: stored });
    if (error) return `❌ আপডেট ব্যর্থ: ${error.message}`;

    const labels = current.map(v => EXTRA_ITEMS[v]?.label || v).join(', ');
    void sendTelegramMealNotification({
      userId: ctx.userId,
      roll: ctx.roll,
      name: ctx.name,
      message: `🍳 <b>${mealLabel(intent.meal)} Extra item আপডেট হয়েছে</b> (SMC AI)\n📅 ${prettyDate(dateStr)}\n👤 <b>${escapeHtml(ctx.name)}</b> · রোল <b>${escapeHtml(ctx.roll)}</b>${labels ? `\n🍖 ${escapeHtml(labels)}` : '\n🍖 কোনো আইটেম নেই'}`,
    });
    return `✅ হয়ে গেছে! ${prettyDate(dateStr)}-এর ${mealLabel(intent.meal)} extra এখন: ${labels || 'কোনো আইটেম নেই'}।`;
  }

  return 'এই কাজটা আমি সরাসরি করতে পারি না।';
}

const onOff = (v: unknown) => (v ? 'চালু ✅' : 'বন্ধ ❌');
const extraLabels = (raw: unknown) =>
  String(raw || '').split(',').map(s => s.trim()).filter(Boolean)
    .map(v => EXTRA_ITEMS[v]?.label || v).join(', ') || 'নেই';

export async function executeRead(ctx: AiContext, intent: SmcIntent): Promise<string> {
  switch (intent.kind) {
    case 'greeting':
      return `আসসালামু আলাইকুম ${ctx.name ? ctx.name.split(' ')[0] : ''}! 👋 আমি SMC AI। মিল চালু/বন্ধ, extra item, বকেয়া, কাটঅফ — বাংলায় বা Banglish-এ বললেই করে দেব। "সাহায্য" লিখলে সব কমান্ড দেখতে পাবেন।`;
    case 'help':
      return [
        '🤖 SMC AI — যা যা বলতে পারেন:',
        '• "কালকে লাঞ্চ বন্ধ করো" / "kalke dinner off koro"',
        '• "আগামীকাল দুটোই চালু করো"',
        '• "লাঞ্চে extra ডিম ভাজি দাও" / "extra গরু বাদ দাও"',
        '• "আমার মিলের স্ট্যাটাস কী?"',
        '• "আমার বকেয়া কত?"',
        '• "কাটঅফ কখন?"',
        ...(ctx.isPrivileged
          ? ['• "আজকে কয়টা মিল?" (ম্যানেজার)', '• "কে কে আপডেট দেয়নি?"', '• "রোল ১২৩-এর মিল কী?"', '• "নোটিশ লেখো: কাল ছুটি"']
          : []),
        'প্রতিটা পরিবর্তনের আগে আমি confirm চাইব, ভুল হবে না ইনশাআল্লাহ।',
      ].join('\n');
    case 'cutoff': {
      const c = await fetchCutoff();
      const tomorrow = format(addDays(new Date(), 1), 'yyyy-MM-dd');
      const open = isEditable(tomorrow, c);
      return `⏰ মিল আপডেটের কাটঅফ প্রতিদিন রাত ${c.hour}:${String(c.minute).padStart(2, '0')}। আগামীকাল (${prettyDate(tomorrow)})-এর মিল আপডেট এখন ${open ? 'চালু আছে ✅' : 'বন্ধ হয়ে গেছে ❌'}।`;
    }
    case 'status': {
      const dateStr = resolveDate(intent);
      const row = await getOrCreateRow(ctx.userId, dateStr);
      if (!row) return `📅 ${prettyDate(dateStr)}: এখনো কোনো আপডেট দেননি (ডিফল্ট অনুযায়ী মিল চালু ধরা হয়)।`;
      return [
        `📅 ${prettyDate(dateStr)} — আপনার মিল:`,
        `☀️ লাঞ্চ: ${onOff(row.lunch)}${row.lunch_off_today_only ? ' (শুধু ওই দিন)' : ''} · Extra: ${extraLabels(row.lunch_extra_option)}`,
        `🌙 ডিনার: ${onOff(row.dinner)}${row.dinner_off_today_only ? ' (শুধু ওই দিন)' : ''} · Extra: ${extraLabels(row.dinner_extra_option)}`,
      ].join('\n');
    }
    case 'due': {
      const now = new Date();
      const { data: mealMonth } = await fetchResolvedMealMonth(now);
      const { start, end } = getMealMonthDateRange(mealMonth, now);
      const [mealsRes, extraRes] = await Promise.all([
        supabase.from('daily_meals').select('lunch, dinner').eq('user_id', ctx.userId).gte('meal_date', start).lte('meal_date', end),
        supabase.from('extra_meals').select('quantity, meal_count_equivalent').eq('user_id', ctx.userId).gte('meal_date', start).lte('meal_date', end),
      ]);
      let totalMeals = (mealsRes.data || []).reduce((a, m) => a + (m.lunch ? 1 : 0) + (m.dinner ? 1 : 0), 0)
        + (extraRes.data || []).reduce((a, e) => a + (Number(e.quantity) || 0) * getExtraMealEquivalent(e), 0);
      let paid = 0;
      let carry = 0;
      if (mealMonth) {
        const [payRes, balRes] = await Promise.all([
          supabase.from('payments').select('amount').eq('user_id', ctx.userId).eq('month_id', mealMonth.id),
          supabase.from('member_balances').select('carry_forward, meal_count_override').eq('user_id', ctx.userId).eq('month_id', mealMonth.id).maybeSingle(),
        ]);
        paid = (payRes.data || []).reduce((a, p) => a + Number(p.amount), 0);
        carry = balRes.data ? Number(balRes.data.carry_forward) : 0;
        const ov = (balRes.data as any)?.meal_count_override;
        if (ov !== null && ov !== undefined) totalMeals = Number(ov);
      }
      const minMeals = mealMonth ? Number((mealMonth as any).min_meals ?? 0) : 0;
      const effective = minMeals > 0 && totalMeals < minMeals ? minMeals : totalMeals;
      const rate = mealMonth ? Number(mealMonth.meal_rate) || 0 : 0;
      const extraCharge = mealMonth ? Number((mealMonth as any).extra_charge ?? 0) : 0;
      const due = effective * rate + extraCharge + carry - paid;
      return [
        '💰 এই মাসের হিসাব:',
        `🍽️ মোট মিল: ${effective} · রেট: ৳${rate}`,
        `💵 জমা দিয়েছেন: ৳${paid.toFixed(0)}${carry ? ` · আগের বকেয়া/জমা: ৳${carry.toFixed(0)}` : ''}`,
        due > 0 ? `🔴 বকেয়া: ৳${due.toFixed(0)}` : `🟢 পাবেন/অগ্রিম: ৳${Math.abs(due).toFixed(0)}`,
        rate === 0 ? '(মিল রেট এখনো সেট হয়নি, তাই হিসাবটা প্রাথমিক)' : '',
      ].filter(Boolean).join('\n');
    }
    case 'counts':
    case 'not_updated':
    case 'extra_counts': {
      if (!ctx.isPrivileged) return '🔒 এই তথ্য শুধু ম্যানেজার/অ্যাডমিন দেখতে পারেন।';
      const dateStr = format(addDays(new Date(), 1), 'yyyy-MM-dd');
      const [mealsRes, profilesRes, extrasRes] = await Promise.all([
        supabase.from('daily_meals').select('user_id, lunch, dinner, lunch_extra_option, dinner_extra_option').eq('meal_date', dateStr),
        supabase.from('profiles').select('user_id, full_name, roll_number, is_active').eq('is_active', true),
        supabase.from('extra_meals').select('meal_type, quantity, extra_option').eq('meal_date', dateStr),
      ]);
      const meals = mealsRes.data || [];
      const profiles = profilesRes.data || [];
      if (intent.kind === 'counts') {
        const lunchOn = meals.filter(m => m.lunch).length;
        const dinnerOn = meals.filter(m => m.dinner).length;
        return [
          `📊 আগামীকাল (${prettyDate(dateStr)})-এর হিসাব:`,
          `☀️ লাঞ্চ চালু: ${lunchOn} জন · বন্ধ: ${meals.length - lunchOn} জন`,
          `🌙 ডিনার চালু: ${dinnerOn} জন · বন্ধ: ${meals.length - dinnerOn} জন`,
          `👥 আপডেট দিয়েছেন: ${meals.length}/${profiles.length} জন`,
        ].join('\n');
      }
      if (intent.kind === 'not_updated') {
        const updated = new Set(meals.map(m => m.user_id));
        const missing = profiles.filter(p => !updated.has(p.user_id));
        if (!missing.length) return `🎉 আগামীকাল (${prettyDate(dateStr)})-এর জন্য সবাই আপডেট দিয়েছেন!`;
        const list = missing.slice(0, 30).map(p => `• ${p.full_name} (রোল ${p.roll_number || '-'})`).join('\n');
        return `🔴 আগামীকালের আপডেট দেননি ${missing.length} জন:\n${list}${missing.length > 30 ? `\n…আরও ${missing.length - 30} জন` : ''}`;
      }
      const tally = new Map<string, number>();
      for (const m of meals) {
        for (const raw of [m.lunch_extra_option, m.dinner_extra_option]) {
          String(raw || '').split(',').map(s => s.trim()).filter(Boolean)
            .forEach(v => tally.set(v, (tally.get(v) || 0) + 1));
        }
      }
      for (const e of extrasRes.data || []) {
        String(e.extra_option || '').split(',').map(s => s.trim()).filter(Boolean)
          .forEach(v => tally.set(v, (tally.get(v) || 0) + 1));
      }
      if (!tally.size) return `🍳 আগামীকাল (${prettyDate(dateStr)}) কোনো extra item নেই।`;
      const lines = [...tally.entries()].sort((a, b) => b[1] - a[1])
        .map(([k, n]) => `• ${EXTRA_ITEMS[k]?.label || k}: ${n}টা`).join('\n');
      return `🍳 আগামীকাল (${prettyDate(dateStr)})-এর extra item:\n${lines}`;
    }
    case 'member_lookup': {
      if (!ctx.isPrivileged) return '🔒 অন্য সদস্যের তথ্য শুধু ম্যানেজার/অ্যাডমিন দেখতে পারেন।';
      const q = intent.query.trim();
      const isRoll = /^\d+$/.test(q);
      const { data: found } = isRoll
        ? await supabase.from('profiles').select('user_id, full_name, roll_number').eq('roll_number', q).limit(5)
        : await supabase.from('profiles').select('user_id, full_name, roll_number').ilike('full_name', `%${q}%`).limit(5);
      if (!found?.length) return `🔍 "${q}" দিয়ে কোনো সদস্য পাওয়া যায়নি।`;
      const dateStr = format(addDays(new Date(), 1), 'yyyy-MM-dd');
      const out: string[] = [];
      for (const p of found) {
        const row = await getOrCreateRow(p.user_id, dateStr);
        out.push(row
          ? `👤 ${p.full_name} (রোল ${p.roll_number || '-'}) — আগামীকাল: লাঞ্চ ${onOff(row.lunch)}, ডিনার ${onOff(row.dinner)} · Extra: ${extraLabels(row.lunch_extra_option)} / ${extraLabels(row.dinner_extra_option)}`
          : `👤 ${p.full_name} (রোল ${p.roll_number || '-'}) — আগামীকালের আপডেট দেননি।`);
      }
      return out.join('\n');
    }
    case 'month_summary': {
      if (!ctx.isPrivileged) return '🔒 মাসের সারসংক্ষেপ শুধু ম্যানেজার/অ্যাডমিন দেখতে পারেন।';
      const now = new Date();
      const { data: mealMonth } = await fetchResolvedMealMonth(now);
      if (!mealMonth) return 'এখন কোনো সক্রিয় মিল মাস নেই।';
      const { start, end } = getMealMonthDateRange(mealMonth, now);
      const [mealsRes, payRes] = await Promise.all([
        supabase.from('daily_meals').select('lunch, dinner').gte('meal_date', start).lte('meal_date', end),
        supabase.from('payments').select('amount').eq('month_id', mealMonth.id),
      ]);
      const totalMeals = (mealsRes.data || []).reduce((a, m) => a + (m.lunch ? 1 : 0) + (m.dinner ? 1 : 0), 0);
      const collected = (payRes.data || []).reduce((a, p) => a + Number(p.amount), 0);
      return [
        `📅 চলতি মিল মাস (${start} → ${end}):`,
        `🍽️ মোট মিল: ${totalMeals} · রেট: ৳${Number(mealMonth.meal_rate) || 0}`,
        `💵 মোট জমা: ৳${collected.toFixed(0)}`,
      ].join('\n');
    }
    case 'notice': {
      const topic = intent.topic || 'মিল আপডেট';
      return [
        '📢 নোটিশের খসড়া (copy করে গ্রুপে দিতে পারেন):',
        '```',
        '╔══════════════════════════╗',
        '║      📢 জরুরি নোটিশ      ║',
        '╠══════════════════════════╣',
        `║ ${topic}`,
        '║                          ║',
        '║ সবাইকে কাটঅফের আগেই     ║',
        '║ meal আপডেট দেওয়ার       ║',
        '║ অনুরোধ করা হলো।          ║',
        '║ — মিল ম্যানেজার          ║',
        '╚══════════════════════════╝',
        '```',
      ].join('\n');
    }
    default:
      return 'বুঝতে পারিনি 🤔 "সাহায্য" লিখলে আমি যা যা করতে পারি দেখতে পাবেন। যেমন: "কালকে লাঞ্চ বন্ধ করো"।';
  }
}
