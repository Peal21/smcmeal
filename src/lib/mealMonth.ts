import { format, addDays } from 'date-fns';

import { supabase } from '@/integrations/supabase/client';

type MealMonthRecord = {
  id: string;
  month: number;
  year: number;
  is_active: boolean;
  start_date: string | null;
  end_date: string | null;
  meal_rate?: number | null;
  total_expense?: number | null;
  manager_user_id?: string | null;
  next_manager_user_id?: string | null;
  created_at?: string;
  updated_at?: string;
};

/**
 * Month-scoped access (user-confirmed rules):
 * - super_admin: edit + view everything.
 * - The month's OWNER (manager_user_id): edit + view that month,
 *   whether it is the active month or one of his past months.
 * - The current manager (meal_manager role) who does NOT own this
 *   month: view-only (old months are read-only for him).
 * - Anyone else (incl. a past manager looking at someone else's
 *   month): no view, no edit.
 */
export function getMonthAccess(args: {
  month: { id: string; is_active: boolean; manager_user_id?: string | null } | null | undefined;
  userId?: string | null;
  isAdmin: boolean;
  isManager: boolean;
  isHistoricalManager: boolean;
}): { canEdit: boolean; canView: boolean } {
  const { month, userId, isAdmin, isManager } = args;
  if (!month) return { canEdit: false, canView: false };
  if (isAdmin) return { canEdit: true, canView: true };
  if (userId && month.manager_user_id === userId) return { canEdit: true, canView: true };
  if (isManager) return { canEdit: false, canView: true };
  return { canEdit: false, canView: false };
}

/** The meal month whose date range contains `dateStr` (yyyy-MM-dd). */
export function findMonthForDate(months: MealMonthRecord[], dateStr: string): MealMonthRecord | null {
  return (
    months.find((m) => m.start_date && m.end_date && m.start_date <= dateStr && m.end_date >= dateStr) ||
    months.find((m) => {
      const [y, mo] = dateStr.split('-').map(Number);
      return m.year === y && m.month === mo;
    }) ||
    null
  );
}

const toDateKey = (date: Date) => format(date, 'yyyy-MM-dd');

export function pickResolvedMealMonth(mealMonths: MealMonthRecord[], referenceDate = new Date()) {
  if (!mealMonths.length) return null;

  const today = toDateKey(referenceDate);
  const currentMonth = referenceDate.getMonth() + 1;
  const currentYear = referenceDate.getFullYear();

  return (
    mealMonths.find((month) => month.start_date && month.end_date && month.start_date <= today && month.end_date >= today) ||
    mealMonths.find((month) => month.is_active) ||
    mealMonths.find((month) => month.month === currentMonth && month.year === currentYear) ||
    mealMonths[0] ||
    null
  );
}

export async function fetchResolvedMealMonth(referenceDate = new Date()) {
  const { data, error } = await supabase
    .from('meal_months')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    return { data: null, error };
  }

  const months = (data || []) as MealMonthRecord[];
  let resolved = pickResolvedMealMonth(months, referenceDate);

  if (resolved && resolved.is_active && resolved.end_date) {
    const todayStr = format(referenceDate, 'yyyy-MM-dd');
    if (todayStr > resolved.end_date) {
      // The active month has ended. Let's calculate next month start and end dates.
      const prevEnd = new Date(resolved.end_date + 'T00:00:00');
      const nextStart = addDays(prevEnd, 1);
      const nextMonthNum = nextStart.getMonth() + 1;
      const nextYearNum = nextStart.getFullYear();
      
      const nextEnd = new Date(nextYearNum, nextMonthNum, 0);
      const startStr = format(nextStart, 'yyyy-MM-dd');
      const endStr = format(nextEnd, 'yyyy-MM-dd');

      // Deactivate previous active month
      await supabase.from('meal_months').update({ is_active: false } as any).eq('is_active', true);

      // Create new active month. Its owner is the NEXT manager selected
      // in advance (next_manager_user_id) — never the old manager by
      // default. Only when nobody was selected does the current
      // manager carry over (he is still the manager then).
      const nextOwner = (resolved as MealMonthRecord).next_manager_user_id ?? resolved.manager_user_id;
      const { data: inserted, error: insertErr } = await supabase
        .from('meal_months')
        .insert({
          month: nextMonthNum,
          year: nextYearNum,
          total_expense: 0,
          meal_rate: 0,
          extra_charge: 0,
          is_active: true,
          manager_user_id: nextOwner,
          start_date: startStr,
          end_date: endStr,
        } as any)
        .select()
        .maybeSingle();

      if (!insertErr && inserted) {
        resolved = inserted as MealMonthRecord;
      } else {
        const { data: refetched } = await supabase
          .from('meal_months')
          .select('*')
          .order('created_at', { ascending: false });
        if (refetched) {
          resolved = pickResolvedMealMonth(refetched as MealMonthRecord[], referenceDate);
        }
      }
    }
  }

  return {
    data: resolved,
    error: null,
  };
}

export function getMealMonthDateRange(mealMonth: MealMonthRecord | null | undefined, fallbackDate = new Date()) {
  const baseYear = mealMonth?.year ?? fallbackDate.getFullYear();
  const baseMonthIndex = (mealMonth?.month ?? fallbackDate.getMonth() + 1) - 1;

  return {
    start: mealMonth?.start_date || format(new Date(baseYear, baseMonthIndex, 1), 'yyyy-MM-dd'),
    end: mealMonth?.end_date || format(new Date(baseYear, baseMonthIndex + 1, 0), 'yyyy-MM-dd'),
  };
}

export function getMealMonthLabel(mealMonth: MealMonthRecord | null | undefined, fallbackDate = new Date()) {
  if (!mealMonth) {
    return format(fallbackDate, 'MMMM yyyy');
  }

  if (mealMonth.start_date && mealMonth.end_date) {
    return `${mealMonth.start_date} → ${mealMonth.end_date}`;
  }

  return `${mealMonth.year}-${String(mealMonth.month).padStart(2, '0')}`;
}