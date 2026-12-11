import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const EXTRA_LABEL_MAP: Record<string, string> = {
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

function getFormattedDate(date: Date): string {
  const days = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];
  const dayName = days[date.getDay()];
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}-${month}-${year} (${dayName})`;
}

// Escape user-supplied text before putting it inside a Telegram HTML message.
// Telegram rejects the whole message if a stray <, > or & breaks the markup,
// so every name goes through this first.
function escapeHtml(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// ---- Boxed messages (phone-friendly) -------------------------------------
// Telegram renders normal message text in a PROPORTIONAL font, so bare
// box-drawing characters (│ ═ ╔) never line up on phones. Telegram's
// <pre> tag renders in a MONOSPACE font, where the borders align exactly —
// so every box below is wrapped in <pre>. No HTML tags are allowed inside
// <pre>, so box lines are plain text (dynamic values escaped first).
// visualWidth counts display cells: combining marks (Bengali vowel signs,
// VS16) take no cell, emoji take two cells.
function visualWidth(s: string): number {
  let w = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0;
    if (/\p{M}/u.test(ch)) continue;
    if (/\p{Extended_Pictographic}/u.test(ch) || cp > 0xffff) w += 2;
    else w += 1;
  }
  return w;
}

// Cut a line to max cells (with …) so a box never gets wider than a phone.
function truncateCells(s: string, max: number): string {
  if (visualWidth(s) <= max) return s;
  let out = '';
  let w = 0;
  for (const ch of s) {
    const cw = /\p{M}/u.test(ch)
      ? 0
      : (/\p{Extended_Pictographic}/u.test(ch) || (ch.codePointAt(0) ?? 0) > 0xffff ? 2 : 1);
    if (w + cw > max - 1) break;
    out += ch;
    w += cw;
  }
  return out + '…';
}

// Build a ╔═╗ box around plain-text lines, sized to the longest line.
function tgBox(lines: string[], maxWidth = 38): string {
  const clean = lines.map((l) => truncateCells(l, maxWidth));
  const width = Math.max(0, ...clean.map(visualWidth));
  const top = '╔' + '═'.repeat(width + 2) + '╗';
  const mid = clean
    .map((l) => '║ ' + l + ' '.repeat(width - visualWidth(l)) + ' ║')
    .join('\n');
  const bottom = '╚' + '═'.repeat(width + 2) + '╝';
  return `<pre>${top}\n${mid}\n${bottom}</pre>`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN');
    if (!BOT_TOKEN) throw new Error('TELEGRAM_BOT_TOKEN is not configured');

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const { data: settings } = await supabase
      .from('app_settings')
      .select('telegram_chat_id, telegram_enabled, telegram_last_summary_message_id')
      .eq('id', 1)
      .single();

    if (settings && (settings as any).telegram_enabled === false) {
      return new Response(JSON.stringify({ ok: true, skipped: true, reason: 'Telegram bot disabled' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    let chatId = settings?.telegram_chat_id;
    if (!chatId) {
      return new Response(JSON.stringify({ error: 'Telegram chat ID not configured' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Delete previous summary message if any
    if (settings?.telegram_last_summary_message_id) {
      try {
        await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/deleteMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            message_id: parseInt(settings.telegram_last_summary_message_id, 10),
          }),
        });
      } catch (e) {
        console.warn('Delete previous reminder failed:', e);
      }
    }

    const now = new Date();
    // Use Bangladesh time (UTC+6) for all date calculations to match frontend
    const bdNow = new Date(now.getTime() + 6 * 60 * 60 * 1000);
    const todayStr = bdNow.toISOString().split('T')[0];
    const bdTomorrow = new Date(bdNow.getTime() + 24 * 60 * 60 * 1000);
    const tomorrowStr = bdTomorrow.toISOString().split('T')[0];
    // Create a proper Date object for tomorrow in BD timezone for display
    const tomorrow = new Date(tomorrowStr + 'T00:00:00');

    const { data: profiles } = await supabase
      .from('profiles')
      .select('user_id, full_name, year, roll_number')
      .eq('is_active', true)
      .order('roll_number', { ascending: true, nullsFirst: false });

    if (!profiles || profiles.length === 0) {
      return new Response(JSON.stringify({ ok: true, message: 'No active profiles' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    profiles.sort((a: any, b: any) => {
      const ra = a.roll_number ? parseInt(a.roll_number, 10) : Infinity;
      const rb = b.roll_number ? parseInt(b.roll_number, 10) : Infinity;
      if (isNaN(ra) && isNaN(rb)) return (a.roll_number || '').localeCompare(b.roll_number || '');
      if (isNaN(ra)) return 1;
      if (isNaN(rb)) return -1;
      return ra - rb;
    });

    const { data: tomorrowMeals } = await supabase
      .from('daily_meals')
      .select('user_id, lunch, dinner, lunch_extra_option, dinner_extra_option')
      .eq('meal_date', tomorrowStr);

    const { data: todayMeals } = await supabase
      .from('daily_meals')
      .select('user_id, lunch, dinner')
      .eq('meal_date', todayStr);

    const { data: extraMealsData } = await supabase
      .from('extra_meals')
      .select('user_id, meal_type, quantity, extra_option, is_feast_day')
      .eq('meal_date', tomorrowStr);

    const { data: feastConfig } = await supabase
      .from('feast_day_config')
      .select('feast_date')
      .eq('feast_date', tomorrowStr);
    const dayOfWeek = new Date(tomorrowStr + 'T00:00:00').getDay();
    const isDefaultFeast = dayOfWeek === 1 || dayOfWeek === 5;
    const isFeastDay = Boolean((feastConfig && feastConfig.length > 0) || isDefaultFeast);

    const { data: specialItems } = await supabase
      .from('special_day_items')
      .select('id, item_name')
      .eq('item_date', tomorrowStr);

    const { data: specialResponses } = await supabase
      .from('special_day_responses')
      .select('user_id, item_id, opted_in');

    const tomorrowMap = new Map<string, any>();
    (tomorrowMeals || []).forEach((m: any) => tomorrowMap.set(m.user_id, m));

    const todayMap = new Map<string, any>();
    (todayMeals || []).forEach((m: any) => todayMap.set(m.user_id, m));

    // Self-healing: If any active profiles are missing tomorrow's meal record in daily_meals
    const missingProfiles = profiles.filter((p: any) => !tomorrowMap.has(p.user_id));
    if (missingProfiles.length > 0) {
      const { data: offPeriods } = await supabase
        .from('meal_off_periods')
        .select('user_id, start_date, end_date')
        .lte('start_date', tomorrowStr)
        .gte('end_date', todayStr);

      const offList = offPeriods || [];
      const rowsToInsert: any[] = [];

      for (const p of missingProfiles) {
        const todayMeal = todayMap.get(p.user_id);
        const isTargetOff = offList.some(
          (op: any) => op.user_id === p.user_id && tomorrowStr >= op.start_date && tomorrowStr <= op.end_date
        );
        const isSourceOff = offList.some(
          (op: any) => op.user_id === p.user_id && todayStr >= op.start_date && todayStr <= op.end_date
        );

        let carriedLunch = true;
        let carriedDinner = true;

        if (isTargetOff) {
          carriedLunch = false;
          carriedDinner = false;
        } else if (isSourceOff) {
          carriedLunch = true;
          carriedDinner = true;
        } else if (todayMeal) {
          carriedLunch = todayMeal.lunch_off_today_only ? true : todayMeal.lunch;
          carriedDinner = todayMeal.dinner_off_today_only ? true : todayMeal.dinner;
        }

        const newRow = {
          user_id: p.user_id,
          meal_date: tomorrowStr,
          lunch: carriedLunch,
          dinner: carriedDinner,
          lunch_extra_option: todayMeal?.lunch_extra_option || null,
          dinner_extra_option: todayMeal?.dinner_extra_option || null,
          lunch_off_today_only: false,
          dinner_off_today_only: false,
        };

        rowsToInsert.push(newRow);
        tomorrowMap.set(p.user_id, newRow);
      }

      if (rowsToInsert.length > 0) {
        await supabase.from('daily_meals').insert(rowsToInsert);
      }
    }

    const extraMap = new Map<string, { extraLunch: number; extraDinner: number }>();
    const extraOptionMap = new Map<string, string[]>();
    (extraMealsData || []).forEach((em: any) => {
      const cur = extraMap.get(em.user_id) || { extraLunch: 0, extraDinner: 0 };
      if (em.meal_type === 'lunch') cur.extraLunch += em.quantity;
      else cur.extraDinner += em.quantity;
      extraMap.set(em.user_id, cur);

      if (em.extra_option) {
        const opts = em.extra_option.split(',').map((v: string) => v.trim()).filter(Boolean);
        const existing = extraOptionMap.get(em.user_id) || [];
        existing.push(...opts);
        extraOptionMap.set(em.user_id, existing);
      }
    });

    const specialItemMap = new Map<string, string>();
    (specialItems || []).forEach((si: any) => specialItemMap.set(si.id, si.item_name));

    const userSpecialMap = new Map<string, string[]>();
    (specialResponses || []).forEach((sr: any) => {
      if (sr.opted_in && specialItemMap.has(sr.item_id)) {
        const existing = userSpecialMap.get(sr.user_id) || [];
        existing.push(specialItemMap.get(sr.item_id)!);
        userSpecialMap.set(sr.user_id, existing);
      }
    });

    const extraCounts: Record<string, number> = {};
    Object.keys(EXTRA_LABEL_MAP).forEach((key) => {
      extraCounts[key] = 0;
    });

    const YEAR_ORDER = ['5th', '4th', '3rd', '2nd', '1st', 'extra'];
    const YEAR_LABELS: Record<string, string> = {
      '5th': '৫ম বর্ষ (5th Year)',
      '4th': '৪র্থ বর্ষ (4th Year)',
      '3rd': '৩য় বর্ষ (3rd Year)',
      '2nd': '২য় বর্ষ (2nd Year)',
      '1st': '১ম বর্ষ (1st Year)',
      'extra': 'অতিরিক্ত (Extra)',
    };

    const groupedLines = new Map<string, string[]>();
    YEAR_ORDER.forEach(y => groupedLines.set(y, []));

    const warnings: string[] = [];
    let updatedCount = 0;
    let notUpdatedCount = 0;
    let totalLunch = 0;
    let totalDinner = 0;
    let totalExtraLunch = 0;
    let totalExtraDinner = 0;

    profiles.forEach((p: any) => {
      const meal = tomorrowMap.get(p.user_id);
      const todayMeal = todayMap.get(p.user_id);
      const extra = extraMap.get(p.user_id);
      const rollLabel = p.roll_number || '—';
      const shortName = p.full_name.split(' ').slice(0, 2).join(' ');

      const userYear = p.year || 'extra';
      const yearLines = groupedLines.get(userYear) || [];

      if (meal) {
        updatedCount++;
        const extraL = extra?.extraLunch || 0;
        const extraD = extra?.extraDinner || 0;
        const lunchCount = (meal.lunch ? 1 : 0) + extraL;
        const dinnerCount = (meal.dinner ? 1 : 0) + extraD;
        totalLunch += lunchCount;
        totalDinner += dinnerCount;
        totalExtraLunch += extraL;
        totalExtraDinner += extraD;

        // Lunch/Dinner status
        const lunchIcon = meal.lunch ? '✅' : '❌';
        const dinnerIcon = meal.dinner ? '✅' : '❌';
        let lunchStr = lunchIcon;
        if (extraL > 0) lunchStr += `+${extraL}`;
        let dinnerStr = dinnerIcon;
        if (extraD > 0) dinnerStr += `+${extraD}`;

        // Extra options
        const rawExtraKeys = [
          ...(meal.lunch_extra_option || '').split(',').map((v: string) => v.trim()).filter(Boolean),
          ...(meal.dinner_extra_option || '').split(',').map((v: string) => v.trim()).filter(Boolean),
        ];
        const extraMealKeys = extraOptionMap.get(p.user_id) || [];
        const allRawKeys = [...rawExtraKeys, ...extraMealKeys];
        const displayKeys = isFeastDay ? allRawKeys : allRawKeys.filter((k: string) => k !== 'chicken');

        displayKeys.forEach((key: string) => {
          if (extraCounts[key] !== undefined) {
            extraCounts[key] += 1;
          }
        });

        const keyCounts = new Map<string, number>();
        for (const key of displayKeys) {
          keyCounts.set(key, (keyCounts.get(key) || 0) + 1);
        }

        const specialLabels = userSpecialMap.get(p.user_id) || [];
        const countedLabels = Array.from(keyCounts.entries()).map(([key, count]) => {
          const label = EXTRA_LABEL_MAP[key] || key;
          return count > 1 ? `${count}×${label}` : label;
        });
        const allExtra = [...countedLabels, ...specialLabels.map(escapeHtml)];
        const extraText = allExtra.length > 0 ? ` (🍖 ${allExtra.join(' · ')})` : '';

        // Build member line in table format
        yearLines.push(
          `  • [${rollLabel}] <b>${escapeHtml(shortName)}</b> — ☀️ ${lunchStr} · 🌙 ${dinnerStr}${extraText}`
        );
      } else {
        notUpdatedCount++;
        let extraInfo = '';
        if (todayMeal) {
          const wasLunchOn = todayMeal.lunch;
          const wasDinnerOn = todayMeal.dinner;
          if (wasLunchOn && wasDinnerOn) {
            extraInfo = ' (আজ L✅ D✅)';
          } else if (wasLunchOn) {
            extraInfo = ' (আজ L✅)';
          } else if (wasDinnerOn) {
            extraInfo = ' (আজ D✅)';
          } else {
            extraInfo = ' (আজও বন্ধ)';
            // Today meals were off, and user did not update for tomorrow
            warnings.push(p.full_name);
          }
        } else {
          warnings.push(p.full_name);
        }

        yearLines.push(
          `  • [${rollLabel}] 🔴 <b>${escapeHtml(shortName)}</b> — আপডেট দেয়নি${extraInfo}`
        );
      }
      groupedLines.set(userYear, yearLines);
    });

    // ──── Build the beautiful message ────

    const hours = bdNow.getUTCHours();
    const minutes = bdNow.getUTCMinutes();
    const timeStr = `${hours}:${String(minutes).padStart(2, '0')}`;
    const remainingMinutes = Math.max(0, (22 * 60) - (hours * 60 + minutes));

    let message = '';
    // Header box (monospace <pre> so the borders line up on phones)
    message += tgBox([
      '🍽️ মিল রিপোর্ট',
      `📅 ${getFormattedDate(tomorrow)}`,
      `🕐 রিপোর্ট ${timeStr} · ⏳ বাকি ${remainingMinutes} মিনিট`,
    ]);
    message += '\n\n';

    // ── Summary Stats box ──
    const statLines = [`🟢 আপডেট দিয়েছে: ${updatedCount}/${profiles.length} জন`];
    if (notUpdatedCount > 0) {
      statLines.push(`🔴 বাকি আছে: ${notUpdatedCount} জন`);
    }
    statLines.push('');
    statLines.push(`☀️ মোট লাঞ্চ: ${totalLunch} টি`);
    statLines.push(`🌙 মোট ডিনার: ${totalDinner} টি`);
    statLines.push(`📈 সর্বমোট: ${totalLunch + totalDinner} টি মিল`);
    if (totalExtraLunch > 0 || totalExtraDinner > 0) {
      statLines.push(`🧾 অতিরিক্ত — লাঞ্চ: ${totalExtraLunch} · ডিনার: ${totalExtraDinner}`);
    }
    message += `📊 <b>সারসংক্ষেপ</b>\n`;
    message += tgBox(statLines);
    message += '\n';

    // ── Extra Options Summary ──
    const EXTRA_SUMMARY_ORDER = [
      'beef', 'mutton', 'chicken',
      'egg_fish_fry', 'egg_fish_poach',
      'egg_chicken_fry', 'egg_chicken_poach',
      'egg_instead_of_fish', 'egg_instead_of_chicken',
      'egg_fry', 'egg_poach',
    ];

    const extraItems: string[] = [];
    EXTRA_SUMMARY_ORDER.forEach((key) => {
      const count = extraCounts[key] || 0;
      if (count > 0) {
        const label = EXTRA_LABEL_MAP[key];
        extraItems.push(`${label}: ${count} জন`);
      }
    });

    if (extraItems.length > 0) {
      message += `\n🍳 <b>অতিরিক্ত অপশন</b>\n`;
      message += tgBox(extraItems);
      message += `\n`;
    }

    // Build the grouped member list section
    let memberListMessage = '';
    YEAR_ORDER.forEach((year) => {
      const yearLines = groupedLines.get(year) || [];
      if (yearLines.length > 0) {
        memberListMessage += `\n🎓 <b>${YEAR_LABELS[year]}:</b>\n`;
        memberListMessage += yearLines.join('\n') + '\n';
      }
    });

    message += `\n━━━━━━━━━━━━━━━━━━━━\n`;
    message += `👥 <b>সদস্য তালিকা</b> <i>(ব্যাচ অনুযায়ী)</i>\n`;
    message += memberListMessage;

    if (warnings.length > 0) {
      message += `\n🚨 <b>সতর্কতা</b>\n`;
      message += `আজ OFF ছিল কিন্তু আগামীকালের আপডেট দেয়নি:\n`;
      warnings.forEach((name) => { message += `⚠️ ${escapeHtml(name)}\n`; });
    }

    message += `\n━━━━━━━━━━━━━━━━━━━━\n`;
    if (notUpdatedCount > 0) {
      message += `⚠️ <i>মিল আপডেট দিন — রাত ১০টার পর বন্ধ হয়ে যাবে।</i>`;
    } else {
      message += `🎉 <i>সবাই সফলভাবে মিল আপডেট সম্পন্ন করেছেন!</i>`;
    }

    const sendMessage = async (targetChatId: string) => {
      const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: targetChatId, text: message, parse_mode: 'HTML' }),
      });

      const data = await response.json();
      return { response, data };
    };

    let { response, data } = await sendMessage(chatId);

    const migratedChatId = data?.parameters?.migrate_to_chat_id;
    if (!response.ok && migratedChatId) {
      chatId = String(migratedChatId);
      const { error: updateError } = await supabase
        .from('app_settings')
        .update({ telegram_chat_id: chatId })
        .eq('id', 1);

      if (updateError) {
        throw new Error(`Failed to store migrated Telegram chat ID: ${updateError.message}`);
      }

      ({ response, data } = await sendMessage(chatId));
    }

    if (!response.ok) {
      throw new Error(`Telegram API failed [${response.status}]: ${JSON.stringify(data)}`);
    }

    const newSentMessageId = data?.result?.message_id;
    if (newSentMessageId) {
      try {
        // 1. Unpin previous pinned messages in the chat
        await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/unpinAllChatMessages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId }),
        });

        // 2. Pin the new latest reminder message
        await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/pinChatMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            message_id: newSentMessageId,
            disable_notification: true,
          }),
        });

        // 3. Save to app_settings for next auto-deletion
        await supabase
          .from('app_settings')
          .update({ telegram_last_summary_message_id: String(newSentMessageId) })
          .eq('id', 1);
      } catch (pinError) {
        console.warn('Auto pin/unpin failed (bot might need pin permission):', pinError);
      }
    }

    return new Response(JSON.stringify({ ok: true, updated: updatedCount, notUpdated: notUpdatedCount, warnings: warnings.length, chat_id: chatId, pinned_message_id: newSentMessageId }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error: unknown) {
    console.error('Error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return new Response(JSON.stringify({ error: errorMessage }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});