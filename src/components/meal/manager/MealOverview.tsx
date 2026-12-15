import { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { format, addDays, getDay } from 'date-fns';
import { Calendar, Search, Plus, Minus, Edit2, RefreshCw, Check } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import AnimatedNumber from '@/components/AnimatedNumber';
import ScrollReveal from '@/components/ScrollReveal';
import { fetchResolvedMealMonth, getMealMonthDateRange, getMonthAccess, findMonthForDate } from '@/lib/mealMonth';
import { extraItemLabel, fillDefaultExtraItems, makeCustomToken } from '@/lib/extraItems';
import { sortByRoll } from '@/lib/sortMembers';
import { getExtraMealEquivalent, isDefaultFeastDay } from '@/lib/feastDay';
import { sendTelegramMealNotification, escapeHtml } from '@/lib/notify';

const MONTH_QUERY_LIMIT = 10000;

const EXTRA_OPTIONS_MAP: Record<string, string> = {
  beef: 'গরু',
  mutton: 'খাসি',
  chicken: 'গরু/খাসির পরিবর্তে মুরগি',
  egg_fish_fry: 'ডিম ভাজি(মাছ)',
  egg_fish_poach: 'ডিম পোচ(মাছ)',
  egg_chicken_fry: 'ডিম ভাজি(পোল্ট্রি)',
  egg_chicken_poach: 'ডিম পোচ(পোল্ট্রি)',
  // Legacy keys for backward compat
  egg_instead_of_fish: 'ডিম(মাছ)',
  egg_instead_of_chicken: 'ডিম(পোল্ট্রি)',
  egg_fry: 'ডিম ভাজি',
  egg_poach: 'ডিম পোচ',
};

const ALL_EXTRA_OPTIONS = [
  { value: 'beef', label: 'গরু' },
  { value: 'mutton', label: 'খাসি' },
  { value: 'chicken', label: 'গরু/খাসির পরিবর্তে মুরগি' },
  { value: 'egg_fish_fry', label: 'ডিম ভাজি (মাছ)', group: 'egg_fish' },
  { value: 'egg_fish_poach', label: 'ডিম পোচ (মাছ)', group: 'egg_fish' },
  { value: 'egg_chicken_fry', label: 'ডিম ভাজি (পোল্ট্রি)', group: 'egg_chicken' },
  { value: 'egg_chicken_poach', label: 'ডিম পোচ (পোল্ট্রি)', group: 'egg_chicken' },
];

const EGG_GROUPS: Record<string, string[]> = {
  egg_fish: ['egg_fish_fry', 'egg_fish_poach'],
  egg_chicken: ['egg_chicken_fry', 'egg_chicken_poach'],
};

const parseOptionLabels = (raw?: string | null): string[] =>
  (raw ?? '')
    .split(',')
    .map(v => v.trim())
    .filter(Boolean)
    .map(v => extraItemLabel(v));

export default function MealOverview() {
  const { user, isManager, isAdmin, isHistoricalManager } = useAuth();
  const isOnlyHistoricalManager = isHistoricalManager && !isManager && !isAdmin;
  const [stats, setStats] = useState({ totalLunch: 0, totalDinner: 0, totalMembers: 0, monthTotalMeals: 0 });
  const [selectedDate, setSelectedDate] = useState(format(addDays(new Date(), 1), 'yyyy-MM-dd'));
  const [dateMeals, setDateMeals] = useState<any[]>([]);
  const [dateExtras, setDateExtras] = useState<any[]>([]);
  const [profiles, setProfiles] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [syncing, setSyncing] = useState(false);
  // Extra-ON popup: turning an extra meal on (or adding a serving) asks
  // what item they want in the extra before saving.
  const [extraDialog, setExtraDialog] = useState<{
    userId: string; mealType: 'lunch' | 'dinner'; existingId: string | null; quantity: number;
  } | null>(null);
  const [pendingExtraItems, setPendingExtraItems] = useState<string[]>([]);
  const [customExtraText, setCustomExtraText] = useState('');
  const [months, setMonths] = useState<any[]>([]);
  // One-time landing: a past manager opens on his latest own month
  // instead of tomorrow (which is outside his months).
  const dateAutoPicked = useRef(false);

  useEffect(() => {
    supabase.from('meal_months').select('id,is_active,manager_user_id,start_date,end_date').then(({ data }) => setMonths(data || []));
  }, []);

  // Which month does the selected date belong to, and may this user
  // edit it? Owner of the month: edit. Current manager on an old
  // month: view-only. Past manager on someone else's month: nothing.
  const dateMonth = useMemo(() => findMonthForDate(months, selectedDate), [months, selectedDate]);
  const canEdit = useMemo(() => {
    // While the months list is still loading, fall back to the old
    // role check so the switches don't flash hidden for the manager.
    if (months.length === 0) return isManager || isAdmin;
    return getMonthAccess({ month: dateMonth, userId: user?.id, isAdmin, isManager, isHistoricalManager }).canEdit;
  }, [months, dateMonth, user, isAdmin, isManager, isHistoricalManager]);
  // Past managers have no access at all to other months — not even view.
  const inScope = months.length === 0 || !isOnlyHistoricalManager || (dateMonth?.manager_user_id === user?.id ?? false);

  // Clamp the date picker to the past manager's own months.
  const ownMonths = useMemo(
    () => (isOnlyHistoricalManager ? months.filter(m => m.manager_user_id === user?.id) : []),
    [months, isOnlyHistoricalManager, user]
  );
  const ownDateRange = useMemo(() => {
    if (!ownMonths.length) return null;
    const starts = ownMonths.map(m => m.start_date).filter(Boolean).sort();
    const ends = ownMonths.map(m => m.end_date).filter(Boolean).sort();
    return { min: starts[0] || undefined, max: ends[ends.length - 1] || undefined };
  }, [ownMonths]);

  useEffect(() => {
    if (!dateAutoPicked.current && isOnlyHistoricalManager && ownMonths.length > 0) {
      dateAutoPicked.current = true;
      if (!findMonthForDate(ownMonths, selectedDate)) {
        const latest = [...ownMonths].sort((a, b) => (b.end_date || '').localeCompare(a.end_date || ''))[0];
        if (latest?.end_date) setSelectedDate(latest.end_date);
      }
    }
  }, [ownMonths, isOnlyHistoricalManager, selectedDate]);

  const fetchStats = async () => {
    // A past manager looking outside his own months sees nothing.
    if (isOnlyHistoricalManager && !inScope) {
      setStats({ totalLunch: 0, totalDinner: 0, totalMembers: 0, monthTotalMeals: 0 });
      return;
    }
    const now = new Date();
    // The month total follows the month of the selected date, so a
    // manager viewing an old month sees that month's total.
    const mm = dateMonth ?? (await fetchResolvedMealMonth(now)).data;
    const { start: startOfMonth, end: endOfMonth } = getMealMonthDateRange(mm, now);

    const [mealsRes, membersRes, monthMealsRes, monthExtrasRes] = await Promise.all([
      supabase.from('daily_meals').select('lunch, dinner').eq('meal_date', selectedDate),
      supabase.from('profiles').select('id', { count: 'exact' }).eq('is_active', true),
      supabase.from('daily_meals').select('lunch, dinner, meal_date').gte('meal_date', startOfMonth).lte('meal_date', endOfMonth).limit(MONTH_QUERY_LIMIT),
      supabase.from('extra_meals').select('quantity, meal_count_equivalent').gte('meal_date', startOfMonth).lte('meal_date', endOfMonth).limit(MONTH_QUERY_LIMIT),
    ]);

    const meals = mealsRes.data || [];
    const totalLunch = meals.filter(m => m.lunch).length;
    const totalDinner = meals.filter(m => m.dinner).length;
    const regularMeals = (monthMealsRes.data || []).reduce((a, m) => a + (m.lunch ? 1 : 0) + (m.dinner ? 1 : 0), 0);
    const extraMeals = (monthExtrasRes.data || []).reduce((a, e) => a + (Number(e.quantity) || 0) * getExtraMealEquivalent(e), 0);

    setStats({ totalLunch, totalDinner, totalMembers: membersRes.count || 0, monthTotalMeals: regularMeals + extraMeals });
  };

  const fetchDateMeals = async () => {
    const [{ data: meals }, { data: profs }, { data: extras }] = await Promise.all([
      supabase.from('daily_meals').select('*').eq('meal_date', selectedDate),
      supabase.from('profiles').select('user_id, full_name, year, roll_number, phone').eq('is_active', true).order('full_name'),
      supabase.from('extra_meals').select('*').eq('meal_date', selectedDate),
    ]);
    setDateMeals(meals || []);
    setProfiles(profs || []);
    setDateExtras(extras || []);
  };

  const handleSyncMeals = async () => {
    setSyncing(true);
    try {
      const todayStr = format(new Date(), 'yyyy-MM-dd');
      const { data, error } = await supabase.functions.invoke('auto-carry-meals', {
        body: {
          source_date: todayStr,
          target_date: selectedDate,
          triggered_by: 'manual',
        }
      });
      if (error) throw error;
      toast.success(data?.message || 'মিল সিঙ্ক সম্পন্ন হয়েছে');
      fetchStats();
      fetchDateMeals();
    } catch (err: any) {
      toast.error('সিঙ্ক ব্যর্থ: ' + err.message);
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => { fetchStats(); fetchDateMeals(); }, [selectedDate, months]);

  // Realtime updates
  useEffect(() => {
    const channel = supabase
      .channel('overview-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'daily_meals' }, () => { fetchStats(); fetchDateMeals(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'extra_meals' }, () => { fetchStats(); fetchDateMeals(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meal_months' }, () => { fetchStats(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => { fetchDateMeals(); })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [selectedDate, months]);

  // Telegram DM (+ group mention) to the affected student for every
  // manager-side update — same notify path the student toggle uses.
  // Fire-and-forget: never blocks the update.
  const notifyStudentTelegram = (userId: string, message: string) => {
    const studentProfile = profiles.find(p => p.user_id === userId);
    void sendTelegramMealNotification({
      userId,
      roll: studentProfile?.roll_number || '',
      name: studentProfile?.full_name || '',
      message,
    });
  };

  const managerToggleMeal = async (userId: string, mealDate: string, type: 'lunch' | 'dinner', value: boolean) => {
    if (!canEdit) return;
    const existing = dateMeals.find(m => m.user_id === userId);
    const updatePayload = type === 'lunch'
      ? { lunch: value, ...(value ? {} : { lunch_extra_option: null }) }
      : { dinner: value, ...(value ? {} : { dinner_extra_option: null }) };
    if (existing) {
      await supabase.from('daily_meals').update(updatePayload).eq('id', existing.id);
    } else {
      const insertPayload = type === 'lunch'
        ? { user_id: userId, meal_date: mealDate, lunch: value, lunch_extra_option: null }
        : { user_id: userId, meal_date: mealDate, dinner: value, dinner_extra_option: null };
      await supabase.from('daily_meals').insert(insertPayload);
    }
    if (!value) {
      // Meal OFF => its extra servings turn off too.
      await supabase.from('extra_meals').delete()
        .eq('user_id', userId).eq('meal_date', mealDate).eq('meal_type', type);
    }
    // WhatsApp auto-message to the student (fire-and-forget — never blocks
    // the toast or the refetch below). Skipped silently when the student
    // has no phone saved, or when WhatsApp is not configured server-side
    // (the edge function then returns { skipped: true }).
    const studentProfile = profiles.find(p => p.user_id === userId);
    if (studentProfile?.phone) {
      const dateLabel = format(new Date(mealDate + 'T00:00:00'), 'dd MMMM yyyy');
      void supabase.functions.invoke('send-whatsapp-message', {
        body: {
          phone: studentProfile.phone,
          mealType: type,
          action: value ? 'ON' : 'OFF',
          mealDate: dateLabel,
          name: studentProfile.full_name,
        },
      }).catch(() => { /* best-effort only — meal update already succeeded */ });
    }
    {
      const label = type === 'lunch' ? 'লাঞ্চ' : 'ডিনার';
      const mealIcon = type === 'lunch' ? '☀️' : '🌙';
      const dateDisplay = format(new Date(mealDate + 'T00:00:00'), 'dd MMM yyyy');
      notifyStudentTelegram(userId,
        value
          ? `${mealIcon} <b>${label} চালু হয়েছে</b> <i>(ম্যানেজার আপডেট করেছেন)</i>\n📅 ${dateDisplay}\n👤 <b>${escapeHtml(studentProfile?.full_name || '')}</b> · রোল <b>${escapeHtml(studentProfile?.roll_number || '')}</b>`
          : `❌ <b>${label} বন্ধ হয়েছে</b> <i>(ম্যানেজার আপডেট করেছেন)</i>\n📅 ${dateDisplay}\n👤 <b>${escapeHtml(studentProfile?.full_name || '')}</b> · রোল <b>${escapeHtml(studentProfile?.roll_number || '')}</b>`);
    }
    toast.success('মিল আপডেট হয়েছে');
    fetchDateMeals();
    fetchStats();
  };

  const isFeastDay = (dateStr: string) => {
    return isDefaultFeastDay(dateStr);
  };

  const openExtraDialog = (userId: string, mealType: 'lunch' | 'dinner') => {
    if (!canEdit) return;
    const meal = dateMeals.find(m => m.user_id === userId);
    if (meal && !meal[mealType]) {
      toast.error(`${mealType === 'lunch' ? 'লাঞ্চ' : 'ডিনার'} বন্ধ আছে — extra item নিতে আগে মিল চালু করুন`);
      return;
    }
    const existing = dateExtras.find(e => e.user_id === userId && e.meal_type === mealType);
    if (existing) {
      setExtraDialog({ userId, mealType, existingId: existing.id, quantity: existing.quantity + 1 });
      setPendingExtraItems((existing.extra_option || '').split(',').map((v: string) => v.trim()).filter(Boolean));
    } else {
      setExtraDialog({ userId, mealType, existingId: null, quantity: 1 });
      setPendingExtraItems([]); // nothing selected => গরু default on confirm
    }
  };

  const incPendingItem = (value: string) => {
    if (!extraDialog) return;
    if (pendingExtraItems.length >= extraDialog.quantity) {
      toast.error(`সর্বোচ্চ ${extraDialog.quantity}টি item নেওয়া যাবে`);
      return;
    }
    setPendingExtraItems(prev => [...prev, value]);
  };

  const decPendingItem = (value: string) => {
    setPendingExtraItems(prev => {
      const idx = prev.lastIndexOf(value);
      if (idx === -1) return prev;
      const next = [...prev];
      next.splice(idx, 1);
      return next;
    });
  };

  const confirmExtraDialog = async () => {
    if (!user || !canEdit || !extraDialog) return;
    const { userId, mealType, existingId, quantity } = extraDialog;
    // Compulsory choice: unselected servings get গরু default.
    const finalItems = fillDefaultExtraItems(pendingExtraItems, quantity);
    const feast = isFeastDay(selectedDate);
    const extraOptionStr = finalItems.join(',');
    const { error } = existingId
      ? await supabase.from('extra_meals').update({
          quantity,
          extra_option: extraOptionStr,
          is_feast_day: feast,
          meal_count_equivalent: feast ? 3 : 1,
        } as any).eq('id', existingId)
      : await supabase.from('extra_meals').insert({
          user_id: userId,
          meal_date: selectedDate,
          meal_type: mealType,
          quantity,
          reason: 'guest',
          is_feast_day: feast,
          meal_count_equivalent: feast ? 3 : 1,
          added_by: user.id,
          extra_option: extraOptionStr,
        });
    if (error) { toast.error(error.message); return; }
    const label = mealType === 'lunch' ? 'লাঞ্চ' : 'ডিনার';
    const itemLabels = finalItems.map(v => extraItemLabel(v)).join(', ');
    notifyStudentTelegram(userId, `${existingId ? '✏️' : '➕'} <b>Extra ${label} ${existingId ? 'আপডেট হয়েছে' : 'যোগ হয়েছে'}</b> <i>(ম্যানেজার আপডেট করেছেন)</i>\n📅 ${format(new Date(selectedDate + 'T00:00:00'), 'dd MMM yyyy')}\n🍽️ পরিমাণ: <b>${quantity}</b>${feast ? ' · Feast Day — ১টি = ৩ মিল' : ''}\n🍖 ${escapeHtml(itemLabels)}`);
    toast.success('Extra মিল যোগ হয়েছে');
    setExtraDialog(null);
    setPendingExtraItems([]);
    fetchDateMeals();
    fetchStats();
  };

  const updateExtraQuantity = async (extraId: string, newQty: number) => {
    if (!canEdit) return;
    const extraRow = dateExtras.find(e => e.id === extraId);
    if (newQty < 1) {
      const { error } = await supabase.from('extra_meals').delete().eq('id', extraId);
      if (error) toast.error(error.message);
      else {
        if (extraRow) {
          const label = extraRow.meal_type === 'lunch' ? 'লাঞ্চ' : 'ডিনার';
          notifyStudentTelegram(extraRow.user_id, `🗑️ <b>Extra ${label} বাতিল হয়েছে</b> <i>(ম্যানেজার আপডেট করেছেন)</i>\n📅 ${format(new Date(selectedDate + 'T00:00:00'), 'dd MMM yyyy')}`);
        }
        toast.success('Extra মিল মুছে ফেলা হয়েছে');
        fetchDateMeals();
        fetchStats();
      }
      return;
    }

    const feast = isFeastDay(selectedDate);
    const items = fillDefaultExtraItems(
      (extraRow?.extra_option || '').split(',').map((v: string) => v.trim()).filter(Boolean), newQty);
    const { error } = await supabase.from('extra_meals').update({
      quantity: newQty,
      extra_option: items.join(',') || null,
      is_feast_day: feast,
      meal_count_equivalent: feast ? 3 : 1,
    } as any).eq('id', extraId);
    if (error) toast.error(error.message);
    else {
      if (extraRow) {
        const label = extraRow.meal_type === 'lunch' ? 'লাঞ্চ' : 'ডিনার';
        notifyStudentTelegram(extraRow.user_id, `✏️ <b>Extra ${label} আপডেট হয়েছে</b> <i>(ম্যানেজার আপডেট করেছেন)</i>\n📅 ${format(new Date(selectedDate + 'T00:00:00'), 'dd MMM yyyy')}\n🍽️ পরিমাণ: <b>${newQty}</b>${feast ? ' · Feast Day — ১টি = ৩ মিল' : ''}`);
      }
      toast.success('আপডেট হয়েছে');
      fetchDateMeals();
      fetchStats();
    }
  };

  const mealMap = new Map(dateMeals.map(m => [m.user_id, m]));

  const extrasMap = new Map<string, any[]>();
  dateExtras.forEach(e => {
    const list = extrasMap.get(e.user_id) || [];
    list.push(e);
    extrasMap.set(e.user_id, list);
  });

  const filteredProfiles = sortByRoll(profiles.filter(p => !searchQuery || p.full_name.toLowerCase().includes(searchQuery.toLowerCase())));

  const managerToggleExtra = async (userId: string, mealType: 'lunch' | 'dinner', optionValue: string, checked: boolean) => {
    if (!canEdit) return;
    const existing = dateMeals.find(m => m.user_id === userId);
    if (checked && existing && !existing[mealType]) {
      toast.error(`${mealType === 'lunch' ? 'লাঞ্চ' : 'ডিনার'} বন্ধ আছে — extra item নিতে আগে মিল চালু করুন`);
      return;
    }
    let currentExtras: string[] = [];
    if (mealType === 'lunch') {
      currentExtras = existing?.lunch_extra_option ? Array.from(new Set(existing.lunch_extra_option.split(',').map((s: string) => s.trim()).filter(Boolean))) : [];
    } else {
      currentExtras = existing?.dinner_extra_option ? Array.from(new Set(existing.dinner_extra_option.split(',').map((s: string) => s.trim()).filter(Boolean))) : [];
    }

    if (checked) {
      const eggGroup = Object.entries(EGG_GROUPS).find(([_, values]) => values.includes(optionValue));
      if (eggGroup) {
        currentExtras = currentExtras.filter(v => !eggGroup[1].includes(v));
      }
      currentExtras.push(optionValue);
    } else {
      currentExtras = currentExtras.filter(v => v !== optionValue);
    }

    const newOptionStr = currentExtras.length > 0 ? currentExtras.join(',') : null;
    const updatePayload = mealType === 'lunch' ? { lunch_extra_option: newOptionStr } : { dinner_extra_option: newOptionStr };
    const insertPayload = mealType === 'lunch'
      ? { user_id: userId, meal_date: selectedDate, lunch_extra_option: newOptionStr }
      : { user_id: userId, meal_date: selectedDate, dinner_extra_option: newOptionStr };

    if (existing) {
      await supabase.from('daily_meals').update(updatePayload).eq('id', existing.id);
    } else {
      await supabase.from('daily_meals').insert(insertPayload);
    }
    {
      const label = mealType === 'lunch' ? 'লাঞ্চ' : 'ডিনার';
      const itemLabels = currentExtras.map(v => extraItemLabel(v)).join(', ');
      notifyStudentTelegram(userId, `🍳 <b>${label} Extra item আপডেট হয়েছে</b> <i>(ম্যানেজার আপডেট করেছেন)</i>\n📅 ${format(new Date(selectedDate + 'T00:00:00'), 'dd MMM yyyy')}${itemLabels ? `\n🍖 ${escapeHtml(itemLabels)}` : '\n🍖 কোনো আইটেম নেই'}`);
    }
    toast.success('Extra item আপডেট হয়েছে');
    fetchDateMeals();
    fetchStats();
  };

  return (
    <div className="space-y-6 animate-fade-up">
      <h2 className="text-gradient text-xl font-bold font-bengali">সারসংক্ষেপ</h2>

      <div className="flex items-center gap-3 flex-wrap">
        <Calendar className="h-5 w-5 text-brand-700" />
        <Input type="date" value={selectedDate} onChange={e => setSelectedDate(e.target.value)} min={ownDateRange?.min} max={ownDateRange?.max} className="w-auto min-h-[44px]" />
        <Badge variant="outline" className="font-bengali">{format(new Date(selectedDate), 'dd MMMM yyyy')}</Badge>
        {isFeastDay(selectedDate) && <Badge variant="destructive" className="font-bengali">Feast Day</Badge>}
        {canEdit && (
          <Button
            size="sm"
            variant="outline"
            onClick={handleSyncMeals}
            disabled={syncing}
            className="font-bengali text-xs gap-1.5 ml-auto"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'সিঙ্ক হচ্ছে...' : 'মিল সিঙ্ক করুন'}
          </Button>
        )}
      </div>

      {/* Stripe-pattern KPIs: big number / small label / one delta line */}
      <ScrollReveal>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <Card className="lift border-hairline shadow-xs">
          <CardContent className="p-4 sm:p-5">
            <p className="text-3xl font-bold tabular"><AnimatedNumber value={stats.totalLunch} /></p>
            <p className="mt-1 text-[13px] font-medium text-ink-secondary font-bengali">লাঞ্চ ({format(new Date(selectedDate), 'dd/MM')})</p>
            <p className="mt-0.5 text-xs text-ink-muted font-bengali">সদস্যের {stats.totalMembers > 0 ? Math.round((stats.totalLunch / stats.totalMembers) * 100) : 0}%</p>
          </CardContent>
        </Card>
        <Card className="lift border-hairline shadow-xs">
          <CardContent className="p-4 sm:p-5">
            <p className="text-3xl font-bold tabular"><AnimatedNumber value={stats.totalDinner} /></p>
            <p className="mt-1 text-[13px] font-medium text-ink-secondary font-bengali">ডিনার ({format(new Date(selectedDate), 'dd/MM')})</p>
            <p className="mt-0.5 text-xs text-ink-muted font-bengali">সদস্যের {stats.totalMembers > 0 ? Math.round((stats.totalDinner / stats.totalMembers) * 100) : 0}%</p>
          </CardContent>
        </Card>
        <Card className="lift border-hairline shadow-xs">
          <CardContent className="p-4 sm:p-5">
            <p className="text-3xl font-bold tabular"><AnimatedNumber value={stats.monthTotalMeals} /></p>
            <p className="mt-1 text-[13px] font-medium text-ink-secondary font-bengali">এই মাসে মোট মিল</p>
            <p className="mt-0.5 text-xs text-ink-muted font-bengali">নিয়মিত + এক্সট্রা মিল</p>
          </CardContent>
        </Card>
        <Card className="lift border-hairline shadow-xs">
          <CardContent className="p-4 sm:p-5">
            <p className="text-3xl font-bold tabular"><AnimatedNumber value={stats.totalMembers} /></p>
            <p className="mt-1 text-[13px] font-medium text-ink-secondary font-bengali">মোট সদস্য</p>
            <p className="mt-0.5 text-xs text-ink-muted font-bengali">সক্রিয় প্রোফাইল</p>
          </CardContent>
        </Card>
      </div>
      </ScrollReveal>

      {inScope ? (
      <ScrollReveal>
      <Card className="border-hairline shadow-xs animate-fade-up overflow-hidden">
        <CardHeader>
          <CardTitle className="font-bengali text-lg text-ink">
            {format(new Date(selectedDate), 'dd MMMM yyyy')} — সদস্যদের মিল
          </CardTitle>
          {canEdit && (
            <p className="text-xs text-muted-foreground font-bengali">মিল চালু/বন্ধ ও Extra মিল যোগ/এডিট করতে পারবেন</p>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input placeholder="নাম খুঁজুন..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="pl-9 min-h-[44px]" />
          </div>

          {/* Phone: no inner vertical scroll box — the page itself scrolls
              (one smooth scroll, no fight with the page). The box only
              scrolls sideways for the wide table. Desktop keeps the
              capped inner scroll so the long member list stays compact. */}
          <div className="smooth-scroll-box rounded-lg border border-hairline overflow-x-auto sm:overflow-auto sm:max-h-[500px]">
            <Table className="min-w-[640px]">
              <TableHeader className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-sunken">
                <TableRow>
                  <TableHead className="font-bengali">নাম</TableHead>
                  <TableHead className="font-bengali text-center">Batch</TableHead>
                  <TableHead className="font-bengali text-center">লাঞ্চ</TableHead>
                  <TableHead className="font-bengali text-center">ডিনার</TableHead>
                  <TableHead className="font-bengali text-center">Extra L</TableHead>
                  <TableHead className="font-bengali text-center">Extra D</TableHead>
                  <TableHead className="font-bengali text-center">মোট</TableHead>
                </TableRow>
              </TableHeader>

              <TableBody>
                {filteredProfiles.map(p => {
                  const meal = mealMap.get(p.user_id);
                  const userExtras = extrasMap.get(p.user_id) || [];
                  const lunchExtras = userExtras.filter(e => e.meal_type === 'lunch');
                  const dinnerExtras = userExtras.filter(e => e.meal_type === 'dinner');
                  const extraLunchQty = meal?.lunch ? lunchExtras.reduce((s, e) => s + e.quantity, 0) : 0;
                  const extraDinnerQty = meal?.dinner ? dinnerExtras.reduce((s, e) => s + e.quantity, 0) : 0;
                  const extraMealEquiv = userExtras
                    .filter(e => (e.meal_type === 'lunch' ? meal?.lunch : meal?.dinner))
                    .reduce((s, e) => s + (Number(e.quantity) || 0) * getExtraMealEquivalent(e), 0);
                  const totalMeals = (meal?.lunch ? 1 : 0) + (meal?.dinner ? 1 : 0) + extraMealEquiv;
                  const lunchOptionLabels = meal?.lunch ? parseOptionLabels(meal?.lunch_extra_option) : [];
                  const dinnerOptionLabels = meal?.dinner ? parseOptionLabels(meal?.dinner_extra_option) : [];

                  return (
                    <TableRow key={p.user_id} className="h-[52px] transition-colors hover:bg-brand-50/50 dark:hover:bg-white/[0.04]">
                      <TableCell className="font-bengali text-sm">
                        <div className="space-y-1">
                          <p className="text-sm font-semibold text-ink">{p.full_name}</p>
                          {p.roll_number && <p className="text-xs text-ink-muted tabular">রোল {p.roll_number}</p>}
                          {canEdit ? (
                            <Popover>
                              <PopoverTrigger asChild>
                                <Button variant="ghost" size="sm" className="h-auto p-1 text-xs font-bengali gap-1">
                                  <Edit2 className="h-3 w-3" />
                                  {lunchOptionLabels.length > 0 ? lunchOptionLabels.join(', ') : 'Extra Item'}
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent className="w-56 p-3">
                                <p className="text-xs font-bengali font-semibold mb-2">Extra Item নির্বাচন:</p>
                                <div className="space-y-2">
                                  {ALL_EXTRA_OPTIONS.map(o => {
                                    const currentExtras = meal?.lunch_extra_option ? Array.from(new Set(meal.lunch_extra_option.split(',').map((s: string) => s.trim()).filter(Boolean))) : [];
                                    return (
                                      <label key={o.value} className="flex items-center gap-2 text-sm font-bengali cursor-pointer">
                                        <Checkbox
                                          checked={currentExtras.includes(o.value)}
                                          onCheckedChange={(checked) => managerToggleExtra(p.user_id, 'lunch', o.value, !!checked)}
                                        />
                                        {o.label}
                                      </label>
                                    );
                                  })}
                                </div>
                              </PopoverContent>
                            </Popover>
                          ) : lunchOptionLabels.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {lunchOptionLabels.map((label, idx) => (
                                <span
                                  key={`l-${p.user_id}-${idx}`}
                                  className="inline-flex items-center rounded-full border border-hairline bg-secondary px-2 py-0.5 text-[10px] text-secondary-foreground"
                                >
                                  {label}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </TableCell>

                      <TableCell className="text-center text-sm tabular">{p.year}</TableCell>

                      <TableCell className="text-center">
                        {canEdit ? (
                          <div className="flex flex-col items-center gap-1 py-1">
                            <Switch
                              checked={meal?.lunch || false}
                              onCheckedChange={v => managerToggleMeal(p.user_id, selectedDate, 'lunch', v)}
                              className="scale-125 touch-manipulation"
                              aria-label={`লাঞ্চ ${meal?.lunch ? 'বন্ধ করুন' : 'চালু করুন'}`}
                            />
                            <span className={`text-[10px] leading-none font-bengali font-semibold ${meal?.lunch ? 'text-brand-700' : 'text-muted-foreground'}`}>
                              {meal?.lunch ? 'চালু' : 'বন্ধ'}
                            </span>
                          </div>
                        ) : (
                          <span className="inline-flex min-w-6 items-center justify-center rounded-full border border-hairline px-2 py-0.5 text-xs tabular text-foreground">
                            {meal?.lunch ? 'L' : '—'}
                          </span>
                        )}
                      </TableCell>

                      <TableCell className="text-center">
                        {canEdit ? (
                          <div className="flex flex-col items-center gap-1 py-1">
                            <Switch
                              checked={meal?.dinner || false}
                              onCheckedChange={v => managerToggleMeal(p.user_id, selectedDate, 'dinner', v)}
                              className="scale-125 touch-manipulation"
                              aria-label={`ডিনার ${meal?.dinner ? 'বন্ধ করুন' : 'চালু করুন'}`}
                            />
                            <span className={`text-[10px] leading-none font-bengali font-semibold ${meal?.dinner ? 'text-brand-700' : 'text-muted-foreground'}`}>
                              {meal?.dinner ? 'চালু' : 'বন্ধ'}
                            </span>
                          </div>
                        ) : (
                          <span className="inline-flex min-w-6 items-center justify-center rounded-full border border-hairline px-2 py-0.5 text-xs tabular text-foreground">
                            {meal?.dinner ? 'D' : '—'}
                          </span>
                        )}
                      </TableCell>

                      <TableCell className="text-center">
                        {canEdit ? (
                          <div className="flex items-center justify-center gap-1">
                            {lunchExtras.length > 0 ? (
                              <>
                                <Button size="icon" variant="ghost" className="h-11 w-11 sm:h-7 sm:w-7" onClick={() => updateExtraQuantity(lunchExtras[0].id, lunchExtras[0].quantity - 1)}>
                                  <Minus className="h-3 w-3" />
                                </Button>
                                <span className="text-sm font-medium tabular w-5 text-center">{extraLunchQty}</span>
                                <Button size="icon" variant="ghost" className="h-11 w-11 sm:h-7 sm:w-7" onClick={() => openExtraDialog(p.user_id, 'lunch')}>
                                  <Plus className="h-3 w-3" />
                                </Button>
                              </>
                            ) : (
                              <Button size="icon" variant="ghost" className="h-11 w-11 sm:h-7 sm:w-7" onClick={() => openExtraDialog(p.user_id, 'lunch')}>
                                <Plus className="h-3 w-3 text-muted-foreground" />
                              </Button>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs tabular text-muted-foreground">{extraLunchQty > 0 ? `+${extraLunchQty}` : '—'}</span>
                        )}
                      </TableCell>

                      <TableCell className="text-center">
                        {canEdit ? (
                          <div className="flex items-center justify-center gap-1">
                            {dinnerExtras.length > 0 ? (
                              <>
                                <Button size="icon" variant="ghost" className="h-11 w-11 sm:h-7 sm:w-7" onClick={() => updateExtraQuantity(dinnerExtras[0].id, dinnerExtras[0].quantity - 1)}>
                                  <Minus className="h-3 w-3" />
                                </Button>
                                <span className="text-sm font-medium tabular w-5 text-center">{extraDinnerQty}</span>
                                <Button size="icon" variant="ghost" className="h-11 w-11 sm:h-7 sm:w-7" onClick={() => openExtraDialog(p.user_id, 'dinner')}>
                                  <Plus className="h-3 w-3" />
                                </Button>
                              </>
                            ) : (
                              <Button size="icon" variant="ghost" className="h-11 w-11 sm:h-7 sm:w-7" onClick={() => openExtraDialog(p.user_id, 'dinner')}>
                                <Plus className="h-3 w-3 text-muted-foreground" />
                              </Button>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs tabular text-muted-foreground">{extraDinnerQty > 0 ? `+${extraDinnerQty}` : '—'}</span>
                        )}
                      </TableCell>

                      <TableCell className="text-center">
                        <span className={`inline-flex min-w-8 items-center justify-center gap-1.5 rounded-full border border-hairline px-2 py-0.5 text-xs font-semibold tabular ${totalMeals > 0 ? 'bg-brand-50 text-brand-700' : 'bg-sunken text-ink-muted'}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${totalMeals > 0 ? 'bg-brand-600' : 'bg-ink-muted'}`} />
                          {totalMeals}
                        </span>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
      </ScrollReveal>
      ) : (
        <ScrollReveal>
        <Card className="border-hairline shadow-xs animate-fade-up overflow-hidden">
          <CardContent className="py-10 text-center">
            <p className="font-bengali text-muted-foreground">এই তারিখটি আপনার পরিচালিত মাসের মধ্যে নয়।</p>
          </CardContent>
        </Card>
        </ScrollReveal>
      )}

      {/* Extra-ON popup: what item do they want in the extra? */}
      <Dialog open={!!extraDialog} onOpenChange={(open) => { if (!open) { setExtraDialog(null); setPendingExtraItems([]); } }}>
        <DialogContent className="max-w-sm border-hairline rounded-[20px] shadow-md">
          <DialogHeader>
            <DialogTitle className="font-bengali text-ink">
              🍳 এক্সট্রা {extraDialog?.mealType === 'dinner' ? 'ডিনার' : 'লাঞ্চ'} — আইটেম বাছুন
            </DialogTitle>
            <DialogDescription className="font-bengali text-xs text-ink-muted">
              {profiles.find(p => p.user_id === extraDialog?.userId)?.full_name || ''} · এক্সট্রা × {extraDialog?.quantity ?? 1} serving — গরু / খাসি / মুরগি বাছুন; না বাছলে গরু (default) দেওয়া হবে
            </DialogDescription>
          </DialogHeader>
          {/* Main extra items: গরু / খাসি / গরু-খাসির পরিবর্তে মুরগি — nothing pre-selected */}
          <div className="space-y-2">
            <p className="font-bengali text-xs font-bold text-ink-secondary">🍖 মূল আইটেম বাছুন (না বাছলে গরু)</p>
            {ALL_EXTRA_OPTIONS.filter(o => !o.group).map(o => {
              const count = pendingExtraItems.filter(v => v === o.value).length;
              return (
                <div key={o.value} className={`press flex items-center justify-between gap-2 p-3 rounded-xl border-2 ${count > 0 ? 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300' : 'border-rose-400/40 bg-gradient-to-r from-rose-500/5 to-amber-500/5 hover:border-rose-400'}`}>
                  <span className="font-bengali text-base font-bold">🍖 {o.label}</span>
                  <div className="flex items-center gap-2">
                    <Button type="button" size="icon" variant="outline" className="h-11 w-11 rounded-full" onClick={() => decPendingItem(o.value)} disabled={count === 0}>−</Button>
                    <span className="w-6 text-center font-bold font-data tabular text-sm">{count}</span>
                    <Button type="button" size="icon" variant="outline" className="h-11 w-11 rounded-full" onClick={() => incPendingItem(o.value)}>+</Button>
                  </div>
                </div>
              );
            })}
            <p className="font-bengali text-[11px] text-ink-muted pt-1">অন্যান্য (ডিম)</p>
            {ALL_EXTRA_OPTIONS.filter(o => o.group).map(o => {
              const count = pendingExtraItems.filter(v => v === o.value).length;
              return (
                <div key={o.value} className={`press flex items-center justify-between gap-2 p-2 rounded-lg border ${count > 0 ? 'border-brand-700 bg-brand-100 text-brand-700' : 'border-hairline hover:border-border-strong hover:bg-sunken'}`}>
                  <span className="font-bengali text-xs text-ink-secondary">🍳 {o.label}</span>
                  <div className="flex items-center gap-2">
                    <Button type="button" size="icon" variant="outline" className="h-9 w-9 rounded-full" onClick={() => decPendingItem(o.value)} disabled={count === 0}>−</Button>
                    <span className="w-5 text-center font-bold font-data tabular text-xs">{count}</span>
                    <Button type="button" size="icon" variant="outline" className="h-9 w-9 rounded-full" onClick={() => incPendingItem(o.value)}>+</Button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <input
              value={customExtraText}
              onChange={e => setCustomExtraText(e.target.value.slice(0, 40))}
              placeholder="তুমি কি চাও extra item-এ? নিজের item লিখুন"
              className="min-h-[44px] flex-1 rounded-lg border border-hairline bg-sunken px-3 font-bengali text-sm"
            />
            <Button type="button" variant="outline" className="font-bengali" disabled={!customExtraText.trim()}
              onClick={() => { const t = makeCustomToken(customExtraText); if (t) { incPendingItem(t); setCustomExtraText(''); } }}>
              Custom যোগ
            </Button>
          </div>
          {pendingExtraItems.some(v => v.startsWith('custom:')) && (
            <p className="font-bengali text-xs text-ink-secondary">
              Custom: {pendingExtraItems.filter(v => v.startsWith('custom:')).map(v => extraItemLabel(v)).join(', ')}
            </p>
          )}
          {extraDialog && (
            <div className="text-xs font-bengali p-2 rounded-md border bg-brand-50 border-brand-700/30 text-brand-700">
              নির্বাচিত: {pendingExtraItems.length}টি / {extraDialog.quantity}টি
              {pendingExtraItems.length < extraDialog.quantity ? ` — বাকি ${extraDialog.quantity - pendingExtraItems.length}টি গরু (default)` : ' ✓'}
            </div>
          )}
          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="flex-1 font-bengali" onClick={() => { setExtraDialog(null); setPendingExtraItems([]); }}>বাতিল</Button>
            <Button className="flex-1 font-bengali" onClick={confirmExtraDialog} disabled={!extraDialog}>
              <Check className="h-4 w-4 mr-1" /> নিশ্চিত
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
