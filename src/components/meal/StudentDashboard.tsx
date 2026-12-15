import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { playToggleOnSound, playToggleOffSound, playSuccessSound, playClickSound } from '@/lib/sounds';
import { extraItemLabel, fillDefaultExtraItems, makeCustomToken, isMealOn } from '@/lib/extraItems';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Separator } from '@/components/ui/separator';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from 'sonner';
import { notifyUpdate, sendTelegramMealNotification, escapeHtml } from '@/lib/notify';
import { format, addDays, isAfter, set, getDay } from 'date-fns';
import { Sun, Moon, Clock, Plus, Minus, Trash2, Edit2, Check, ShieldAlert, History, GraduationCap, Image as ImageIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { fetchResolvedMealMonth, getMealMonthDateRange } from '@/lib/mealMonth';
import { getExtraMealEquivalent, isDefaultFeastDay } from '@/lib/feastDay';
import SpecialDayItems from './SpecialDayItems';
import AnimatedNumber from '@/components/AnimatedNumber';
import ScrollReveal from '@/components/ScrollReveal';

const DAY_NAMES_BN = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];

const EXTRA_LABEL_MAP: Record<string, string> = {
  beef: 'গরু', mutton: 'খাসি', chicken: 'গরু/খাসির পরিবর্তে মুরগি',
  egg_fish_fry: 'ডিম ভাজি(মাছ)', egg_fish_poach: 'ডিম পোচ(মাছ)',
  egg_chicken_fry: 'ডিম ভাজি(পোল্ট্রি)', egg_chicken_poach: 'ডিম পোচ(পোল্ট্রি)',
};

const EXTRA_OPTIONS = [
  { value: 'beef', label: 'গরু', group: 'meat' },
  { value: 'mutton', label: 'খাসি', group: 'meat' },
  { value: 'chicken', label: 'গরু/খাসির পরিবর্তে মুরগি', group: 'meat' },
  { value: 'egg_fish_fry', label: 'ডিম ভাজি (মাছ)', group: 'egg_fish' },
  { value: 'egg_fish_poach', label: 'ডিম পোচ (মাছ)', group: 'egg_fish' },
  { value: 'egg_chicken_fry', label: 'ডিম ভাজি (পোল্ট্রি)', group: 'egg_chicken' },
  { value: 'egg_chicken_poach', label: 'ডিম পোচ (পোল্ট্রি)', group: 'egg_chicken' },
];

const EXCLUSION_GROUPS: Record<string, string[]> = {
  meat: ['beef', 'mutton', 'chicken'],
  egg_fish: ['egg_fish_fry', 'egg_fish_poach'],
  egg_chicken: ['egg_chicken_fry', 'egg_chicken_poach'],
};

function getMealDate(): string {
  return format(addDays(new Date(), 1), 'yyyy-MM-dd');
}

type CutoffPhase = 'open' | 'countdown' | 'locked';

type CutoffTime = { hour: number; minute: number };

function getCutoffPhase(cutoff: CutoffTime): CutoffPhase {
  const now = new Date();
  const countdownStart = set(now, { hours: cutoff.hour - 1, minutes: cutoff.minute, seconds: 0, milliseconds: 0 });
  const lockTime = set(now, { hours: cutoff.hour, minutes: cutoff.minute, seconds: 0, milliseconds: 0 });
  if (isAfter(now, lockTime)) return 'locked';
  if (isAfter(now, countdownStart)) return 'countdown';
  return 'open';
}

function getCountdownRemaining(cutoff: CutoffTime): { minutes: number; seconds: number; text: string; progress: number } {
  const now = new Date();
  const target = set(now, { hours: cutoff.hour, minutes: cutoff.minute, seconds: 0, milliseconds: 0 });
  const diff = target.getTime() - now.getTime();
  if (diff <= 0) return { minutes: 0, seconds: 0, text: '০০:০০', progress: 100 };
  const totalSeconds = Math.floor(diff / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  const toBangla = (n: number) => String(n).padStart(2, '0').replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[parseInt(d)]);
  const progress = ((3600 - totalSeconds) / 3600) * 100;
  return { minutes: mins, seconds: secs, text: `${toBangla(mins)}:${toBangla(secs)}`, progress };
}

function isCutoffPassed(cutoff: CutoffTime): boolean {
  return getCutoffPhase(cutoff) === 'locked';
}

// Mobile perf: the countdown chip owns its own 1s timer, so the whole
// dashboard no longer re-renders every second. It only renders during
// the countdown phase (last hour before cutoff); otherwise null.
// Calm chip: tabular numerals, neutral ink; amber only under 60 min.
function CountdownBanner({ cutoffTime }: { cutoffTime: CutoffTime }) {
  const [countdown, setCountdown] = useState(getCountdownRemaining(cutoffTime));

  useEffect(() => {
    const timer = setInterval(() => setCountdown(getCountdownRemaining(cutoffTime)), 1000);
    return () => clearInterval(timer);
  }, [cutoffTime]);

  if (getCutoffPhase(cutoffTime) !== 'countdown') return null;

  const underHour = countdown.minutes < 60;

  return (
    <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold font-bengali ${
      underHour
        ? 'countdown-urgent border-warning/40 bg-warning-bg text-warning'
        : 'border-hairline bg-surface text-ink-secondary'
    }`}>
      <Clock className="h-3.5 w-3.5 shrink-0" />
      <span>
        কাটঅফ সময় শেষ হতে বাকি: <span className="countdown-tick font-bold">{countdown.text}</span>
      </span>
    </span>
  );
}

// Large tappable meal toggle card (72px). ON: brand-50 fill + brand-700
// Sun/Moon icon + brand-700 "চালু" + a small "+N" chip when an extra
// meal is booked. OFF: sunken neutral surface + muted icon + "বন্ধ".
// Whole card is the tap target; press scale 0.97 via .press; the
// background + icon animate on state change (200ms).
function MealToggleCard({
  type, on, hasRow, offTodayOnly, extraQty, cutoff, onToggle, enterDelay = 0,
}: {
  type: 'lunch' | 'dinner';
  on: boolean;
  hasRow: boolean;
  offTodayOnly: boolean;
  extraQty: number;
  cutoff: boolean;
  onToggle: () => void;
  enterDelay?: number;
}) {
  const Icon = type === 'lunch' ? Sun : Moon;
  const title = type === 'lunch' ? 'লাঞ্চ (দুপুর)' : 'ডিনার (রাত)';
  const subtitle = type === 'lunch' ? 'দুপুরের খাবার' : 'রাতের খাবার';
  return (
    <div
      role="button"
      tabIndex={cutoff ? -1 : 0}
      aria-pressed={on}
      onClick={() => {
        if (!cutoff) onToggle();
      }}
      onKeyDown={(e) => {
        if (cutoff) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onToggle();
        }
      }}
      style={{ animationDelay: `${enterDelay}ms` }}
      className={`press lift animate-fade-up flex min-h-[72px] cursor-pointer items-center justify-between gap-3 rounded-lg border p-4 transition-colors duration-200 ${
        on
          ? 'border-transparent bg-gradient-to-br from-emerald-500 via-teal-500 to-sky-500 text-white shadow-[0_10px_28px_-8px_rgba(5,150,105,0.6)]'
          : 'border-hairline bg-sunken'
      } ${cutoff ? 'cursor-not-allowed opacity-60' : ''}`}
    >
      <div className="flex items-center gap-3">
        <Icon className={`h-5 w-5 shrink-0 transition-all duration-200 ${on ? 'scale-110 text-white' : 'text-ink-muted'}`} />
        <div>
          <p className={`font-bengali text-sm font-semibold sm:text-base ${on ? 'text-white' : 'text-ink-secondary'}`}>{title}</p>
          <p className={`font-bengali text-[11px] ${on ? 'text-white/80' : 'text-ink-muted'}`}>{subtitle}</p>
          {!on && hasRow && offTodayOnly && (
            <span className="mt-1 inline-flex items-center rounded-full border border-warning/40 bg-warning-bg px-1.5 py-0 text-[9px] font-semibold font-bengali text-warning">শুধু আগামীকালের জন্য বন্ধ</span>
          )}
          {!on && hasRow && !offTodayOnly && (
            <span className="mt-1 inline-flex items-center rounded-full border border-danger/40 bg-danger-bg px-1.5 py-0 text-[9px] font-semibold font-bengali text-danger">স্থায়ীভাবে বন্ধ</span>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2">
        {on && extraQty > 0 && (
          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-white/25 px-1.5 font-data text-[11px] font-bold tabular text-white">+{extraQty}</span>
        )}
        <span className={`font-bengali text-sm font-semibold ${on ? 'text-white' : 'text-ink-muted'}`}>{on ? 'চালু' : 'বন্ধ'}</span>
      </div>
    </div>
  );
}

export default function StudentDashboard() {
  const { user, profile, isManager, isAdmin } = useAuth();
  const privileged = isManager || isAdmin;
  const notify = (m: string) => notifyUpdate(m, privileged);
  const [todayMeal, setTodayMeal] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [monthStats, setMonthStats] = useState({ totalMeals: 0, totalPaid: 0, totalDue: 0, mealRate: 0, carryForward: 0 });
  const [extraQuantity, setExtraQuantity] = useState('0');
  const [extraMealType, setExtraMealType] = useState('lunch');
  const [extraReason, setExtraReason] = useState('');
  const [myExtraMeals, setMyExtraMeals] = useState<any[]>([]);
  const [offPeriods, setOffPeriods] = useState<any[]>([]);
  const [newOffStart, setNewOffStart] = useState<string>('');
  const [newOffEnd, setNewOffEnd] = useState<string>('');
  const [savingOffPeriod, setSavingOffPeriod] = useState(false);
  
  const [showExtraItemDialog, setShowExtraItemDialog] = useState(false);
  const [pendingExtraOption, setPendingExtraOption] = useState<string[]>([]);
  const [customExtraText, setCustomExtraText] = useState('');
  const [monthExtraTotal, setMonthExtraTotal] = useState(0);
  const [editingExtraMealId, setEditingExtraMealId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [historyMeals, setHistoryMeals] = useState<any[]>([]);
  const [historyExtras, setHistoryExtras] = useState<any[]>([]);
  const [historyStats, setHistoryStats] = useState({ paid: 0, carryForward: 0, rate: 0, mealMonth: null as any, mealCountOverride: null as number | null, minMeals: 0, extraCharge: 0 });
  const [allMonths, setAllMonths] = useState<any[]>([]);
  const [historyMonthId, setHistoryMonthId] = useState<string>('');
  const historyMonthIdRef = useRef<string>('');
  useEffect(() => { historyMonthIdRef.current = historyMonthId; }, [historyMonthId]);
  const mealDate = getMealDate();
  const tomorrowExtras = myExtraMeals.filter(em => em.meal_date === mealDate);
  const tomorrowExtraLunch = tomorrowExtras.find(em => em.meal_type === 'lunch');
  const tomorrowExtraDinner = tomorrowExtras.find(em => em.meal_type === 'dinner');
  // Extra-meal count (meal equivalents) this month, for the stat strip delta.
  const extraMealTotal = monthExtraTotal; // meal-ON-filtered in fetchMonthStats
  const notified9 = useRef(false);
  const notified945 = useRef(false);
  const [cutoffTime, setCutoffTime] = useState<CutoffTime>({ hour: 22, minute: 0 });
  const [offModeDialog, setOffModeDialog] = useState<{ open: boolean; type: 'lunch' | 'dinner' | null }>({ open: false, type: null });
  const [showGalleryDialog, setShowGalleryDialog] = useState(false);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);

  const smcPhotos = [
    { src: '/smc_1.jpg', title: 'সাতক্ষীরা মেডিকেল কলেজ মেইন ভবন', subtitle: 'প্রশাসনিক ও একাডেমিক কম্প্লেক্স' },
    { src: '/smc_2.jpg', title: 'ক্যাম্পাস প্রাঙ্গণ ও চত্বর', subtitle: 'সবুজ মনোরম পরিবেশ' },
    { src: '/smc_3.jpg', title: 'ডাইনিং হল ও মিল কর্নার', subtitle: 'ছাত্র হোস্টেল ও ক্যাফেটেরিয়া' },
    { src: '/smc_4.jpg', title: 'হোস্টেল চত্বর ও সড়ক', subtitle: 'মেডিকেল শিক্ষার্থীদের আবাসন' },
    { src: '/smc_5.jpg', title: 'গোধূলি আলোয় শান্ত ক্যাম্পাস', subtitle: 'সন্ধ্যায় দৃষ্টিনন্দন সাতক্ষীরা মেডিকেল কলেজ' },
  ];

  const getSelectedExtras = (mealType: 'lunch' | 'dinner' = 'lunch'): string[] => {
    const raw = mealType === 'dinner' ? todayMeal?.dinner_extra_option : todayMeal?.lunch_extra_option;
    if (!raw) return [];
    return Array.from(new Set(raw.split(',').map((s: string) => s.trim()).filter(Boolean)));
  };

  const fetchTodayMeal = async () => {
    if (!user) return;
    const { data } = await supabase
      .from('daily_meals').select('*')
      .eq('user_id', user.id).eq('meal_date', mealDate).maybeSingle();

    if (!data) {
      try {
        const { data: offData } = await supabase
          .from('meal_off_periods' as any)
          .select('*')
          .eq('user_id', user.id)
          .lte('start_date', mealDate)
          .gte('end_date', mealDate)
          .maybeSingle();

        const isOff = !!offData;
        const todayStr = format(new Date(), 'yyyy-MM-dd');
        const { data: todayRow } = await supabase
          .from('daily_meals')
          .select('*')
          .eq('user_id', user.id)
          .eq('meal_date', todayStr)
          .maybeSingle();

        let defaultLunch = true;
        let defaultDinner = true;
        if (isOff) {
          defaultLunch = false;
          defaultDinner = false;
        } else if (todayRow) {
          defaultLunch = todayRow.lunch_off_today_only ? true : todayRow.lunch;
          defaultDinner = todayRow.dinner_off_today_only ? true : todayRow.dinner;
        }

        const defaultMeal = {
          user_id: user.id,
          meal_date: mealDate,
          lunch: defaultLunch,
          dinner: defaultDinner,
          lunch_extra_option: defaultLunch ? (todayRow?.lunch_extra_option || null) : null,
          dinner_extra_option: defaultDinner ? (todayRow?.dinner_extra_option || null) : null,
          lunch_off_today_only: false,
          dinner_off_today_only: false,
        };

        const { data: inserted } = await supabase
          .from('daily_meals')
          .insert(defaultMeal)
          .select()
          .maybeSingle();

        setTodayMeal(inserted || defaultMeal);
      } catch (e) {
        console.error('Error auto-initializing meal:', e);
        setTodayMeal(null);
      } finally {
        setLoading(false);
      }
      return;
    }

    setTodayMeal(data);
    setLoading(false);
  };

  const fetchExtraMeals = async () => {
    if (!user) return;
    const now = new Date();
    const { data: mm } = await fetchResolvedMealMonth(now);
    const { start: startOfMonth, end: endOfMonth } = getMealMonthDateRange(mm, now);
    const { data } = await supabase
      .from('extra_meals').select('*')
      .eq('user_id', user.id).gte('meal_date', startOfMonth).lte('meal_date', endOfMonth)
      .order('created_at', { ascending: false });
    setMyExtraMeals(data || []);
  };

  const fetchOffPeriods = async () => {
    if (!user) return;
    const { data } = await supabase
      .from('meal_off_periods' as any)
      .select('*')
      .eq('user_id', user.id)
      .order('start_date', { ascending: true });
    setOffPeriods(data || []);
  };

  const addOffPeriod = async () => {
    if (!user || !newOffStart || !newOffEnd) {
      toast.error('শুরু এবং শেষ তারিখ সিলেক্ট করুন');
      return;
    }
    const start = new Date(newOffStart + 'T00:00:00');
    const end = new Date(newOffEnd + 'T00:00:00');
    if (end < start) {
      toast.error('শেষ তারিখ শুরু তারিখের আগে হতে পারবে না');
      return;
    }

    setSavingOffPeriod(true);
    const { error } = await supabase.from('meal_off_periods' as any).insert({
      user_id: user.id,
      start_date: newOffStart,
      end_date: newOffEnd,
    });

    if (error) {
      toast.error(error.message);
      setSavingOffPeriod(false);
      return;
    }

    const dates: string[] = [];
    let curr = new Date(start);
    while (curr <= end) {
      dates.push(format(curr, 'yyyy-MM-dd'));
      curr.setDate(curr.getDate() + 1);
    }

    for (const dateStr of dates) {
      const { data: existing } = await supabase
        .from('daily_meals')
        .select('id')
        .eq('user_id', user.id)
        .eq('meal_date', dateStr)
        .maybeSingle();

      if (existing) {
        await supabase
          .from('daily_meals')
          .update({ lunch: false, dinner: false, lunch_extra_option: null, dinner_extra_option: null })
          .eq('id', existing.id);
      } else {
        await supabase
          .from('daily_meals')
          .insert({ user_id: user.id, meal_date: dateStr, lunch: false, dinner: false, lunch_extra_option: null, dinner_extra_option: null });
      }
    }
    // Meal OFF => its extra servings turn off too (whole off range).
    await supabase.from('extra_meals').delete()
      .eq('user_id', user.id).gte('meal_date', dates[0]).lte('meal_date', dates[dates.length - 1]);

    const resumeDate = new Date(end);
    resumeDate.setDate(resumeDate.getDate() + 1);
    const resumeDateStr = format(resumeDate, 'yyyy-MM-dd');
    const { data: resumeExisting } = await supabase
      .from('daily_meals')
      .select('id')
      .eq('user_id', user.id)
      .eq('meal_date', resumeDateStr)
      .maybeSingle();

    if (resumeExisting) {
      await supabase
        .from('daily_meals')
        .update({ lunch: true, dinner: true })
        .eq('id', resumeExisting.id);
    } else {
      await supabase
        .from('daily_meals')
        .insert({ user_id: user.id, meal_date: resumeDateStr, lunch: true, dinner: true });
    }

    void sendMealUpdateEmail({
      action: 'HOLIDAY_START',
      startDate: format(new Date(newOffStart + 'T00:00:00'), 'dd MMM yyyy'),
      endDate: format(new Date(newOffEnd + 'T00:00:00'), 'dd MMM yyyy')
    });

    if (user) {
      void sendTelegramMealNotification({
        userId: user.id,
        roll: profile?.roll_number || '',
        name: profile?.full_name || '',
        message: `❌ <b>মিল বন্ধ হয়েছে (ছুটি)</b>\n📅 ${format(new Date(newOffStart + 'T00:00:00'), 'dd MMM yyyy')} — ${format(new Date(newOffEnd + 'T00:00:00'), 'dd MMM yyyy')}\n👤 <b>${escapeHtml(profile?.full_name || '')}</b> · রোল <b>${escapeHtml(profile?.roll_number || '')}</b>`,
      });
    }
    toast.success('ছুটি/অফ ডেট রেঞ্জ সফলভাবে যোগ হয়েছে');
    setNewOffStart('');
    setNewOffEnd('');
    fetchOffPeriods();
    fetchTodayMeal();
    fetchMonthStats();
    setSavingOffPeriod(false);
  };

  const deleteOffPeriod = async (id: string, startDateStr: string, endDateStr: string) => {
    const { error } = await supabase.from('meal_off_periods' as any).delete().eq('id', id);
    if (error) {
      toast.error(error.message);
      return;
    }

    const start = new Date(startDateStr + 'T00:00:00');
    const end = new Date(endDateStr + 'T00:00:00');
    const dates: string[] = [];
    let curr = new Date(start);
    while (curr <= end) {
      dates.push(format(curr, 'yyyy-MM-dd'));
      curr.setDate(curr.getDate() + 1);
    }

    for (const dateStr of dates) {
      const { data: existing } = await supabase
        .from('daily_meals')
        .select('id')
        .eq('user_id', user.id)
        .eq('meal_date', dateStr)
        .maybeSingle();

      if (existing) {
        await supabase
          .from('daily_meals')
          .update({ lunch: true, dinner: true })
          .eq('id', existing.id);
      } else {
        await supabase
          .from('daily_meals')
          .insert({ user_id: user.id, meal_date: dateStr, lunch: true, dinner: true });
      }
    }

    void sendMealUpdateEmail({
      action: 'HOLIDAY_CANCEL',
      startDate: format(new Date(startDateStr + 'T00:00:00'), 'dd MMM yyyy'),
      endDate: format(new Date(endDateStr + 'T00:00:00'), 'dd MMM yyyy')
    });

    if (user) {
      void sendTelegramMealNotification({
        userId: user.id,
        roll: profile?.roll_number || '',
        name: profile?.full_name || '',
        message: `✅ <b>ছুটি বাতিল — মিল আবার চালু</b>\n📅 ${format(new Date(startDateStr + 'T00:00:00'), 'dd MMM yyyy')} — ${format(new Date(endDateStr + 'T00:00:00'), 'dd MMM yyyy')}\n👤 <b>${escapeHtml(profile?.full_name || '')}</b> · রোল <b>${escapeHtml(profile?.roll_number || '')}</b>`,
      });
    }
    toast.success('ছুটি/অফ ডেট রেঞ্জ মুছে ফেলা হয়েছে');
    fetchOffPeriods();
    fetchTodayMeal();
    fetchMonthStats();
  };

  const fetchMonthStats = async () => {
    if (!user) return;
    const now = new Date();
    const { data: mealMonth } = await fetchResolvedMealMonth(now);
    const { start: startOfMonth, end: endOfMonth } = getMealMonthDateRange(mealMonth, now);

    const [mealsRes, extraRes] = await Promise.all([
      supabase.from('daily_meals').select('lunch, dinner, meal_date')
        .eq('user_id', user.id).gte('meal_date', startOfMonth).lte('meal_date', endOfMonth),
      supabase.from('extra_meals').select('meal_date, meal_type, quantity, meal_count_equivalent')
        .eq('user_id', user.id).gte('meal_date', startOfMonth).lte('meal_date', endOfMonth),
    ]);

    const regularMeals = (mealsRes.data || []).reduce((acc, m) => {
      return acc + (m.lunch ? 1 : 0) + (m.dinner ? 1 : 0);
    }, 0);
    const mealByDate = new Map((mealsRes.data || []).map(m => [m.meal_date, m]));
    const extraMealCount = (extraRes.data || [])
      .filter(e => isMealOn(mealByDate.get(e.meal_date), e.meal_type))
      .reduce((a, e) => a + (Number(e.quantity) || 0) * getExtraMealEquivalent(e), 0);
    setMonthExtraTotal(extraMealCount);
    let totalMeals = regularMeals + extraMealCount;

    let totalPaid = 0;
    let carryForward = 0;
    let mealCountOverride: number | null = null;
    if (mealMonth) {
      const [paymentsRes, balanceRes] = await Promise.all([
        supabase.from('payments').select('amount').eq('user_id', user.id).eq('month_id', mealMonth.id),
        supabase.from('member_balances').select('carry_forward, meal_count_override').eq('user_id', user.id).eq('month_id', mealMonth.id).maybeSingle(),
      ]);
      totalPaid = (paymentsRes.data || []).reduce((acc, p) => acc + Number(p.amount), 0);
      carryForward = balanceRes.data ? Number(balanceRes.data.carry_forward) : 0;
      const ov = (balanceRes.data as any)?.meal_count_override;
      if (ov !== null && ov !== undefined) mealCountOverride = Number(ov);
    }

    // Apply admin override if present
    if (mealCountOverride !== null) totalMeals = mealCountOverride;
    // Apply min_meals floor
    const minMeals = mealMonth ? Number((mealMonth as any).min_meals ?? 0) : 0;
    const effectiveMeals = minMeals > 0 && totalMeals < minMeals ? minMeals : totalMeals;
    const extraCharge = mealMonth ? Number((mealMonth as any).extra_charge ?? 0) : 0;

    const mealRate = mealMonth ? Number(mealMonth.meal_rate) : 0;
    const totalCost = effectiveMeals * mealRate + extraCharge;
    const totalDue = totalCost + carryForward - totalPaid;
    setMonthStats({ totalMeals: effectiveMeals, totalPaid, totalDue, mealRate, carryForward });
  };

  const fetchHistory = async (monthIdOverride?: string) => {
    if (!user) return;
    const now = new Date();
    let mm: any = null;
    const targetId = monthIdOverride ?? historyMonthIdRef.current ?? historyMonthId;
    if (targetId) {
      const { data } = await supabase.from('meal_months').select('*').eq('id', targetId).maybeSingle();
      mm = data;
    }
    if (!mm) {
      const res = await fetchResolvedMealMonth(now);
      mm = res.data;
    }
    const { start: startOfMonth, end: endOfMonth } = getMealMonthDateRange(mm, now);
    const [{ data: meals }, { data: extras }, { data: payments }, { data: balance }] = await Promise.all([
      supabase.from('daily_meals').select('meal_date, lunch, dinner, lunch_extra_option').eq('user_id', user.id).gte('meal_date', startOfMonth).lte('meal_date', endOfMonth).order('meal_date'),
      supabase.from('extra_meals').select('meal_date, meal_type, quantity, meal_count_equivalent, is_feast_day').eq('user_id', user.id).gte('meal_date', startOfMonth).lte('meal_date', endOfMonth),
      mm ? supabase.from('payments').select('amount').eq('user_id', user.id).eq('month_id', mm.id) : Promise.resolve({ data: [] as any[] }),
      mm ? supabase.from('member_balances').select('carry_forward, meal_count_override').eq('user_id', user.id).eq('month_id', mm.id).maybeSingle() : Promise.resolve({ data: null as any }),
    ]);
    setHistoryMeals(meals || []);
    setHistoryExtras(extras || []);
    const ov = (balance as any)?.meal_count_override;
    setHistoryStats({
      paid: (payments || []).reduce((a: number, p: any) => a + Number(p.amount), 0),
      carryForward: balance ? Number((balance as any).carry_forward) : 0,
      rate: mm ? Number(mm.meal_rate) || 0 : 0,
      mealMonth: mm,
      mealCountOverride: ov !== null && ov !== undefined ? Number(ov) : null,
      minMeals: mm ? Number((mm as any).min_meals ?? 0) : 0,
      extraCharge: mm ? Number((mm as any).extra_charge ?? 0) : 0,
    });
  };

  const fetchAllMonths = async () => {
    const { data } = await supabase.from('meal_months').select('*').order('start_date', { ascending: false, nullsFirst: false });
    const months = data || [];
    setAllMonths(months);
    if (!historyMonthId) {
      const active = months.find((m: any) => m.is_active) || months[0];
      if (active) setHistoryMonthId(active.id);
    }
  };

  // Fetch cutoff time from app_settings
  useEffect(() => {
    const fetchCutoff = async () => {
      const { data } = await supabase.from('app_settings' as any).select('meal_cutoff_hour, meal_cutoff_minute').eq('id', 1).single();
      if (data) {
        setCutoffTime({ hour: (data as any).meal_cutoff_hour ?? 22, minute: (data as any).meal_cutoff_minute ?? 0 });
      }
    };
    fetchCutoff();
  }, []);

  useEffect(() => {
    fetchTodayMeal();
    fetchMonthStats();
    fetchExtraMeals();
    fetchOffPeriods();
    fetchHistory();
    fetchAllMonths();
    const channel = supabase
      .channel('daily-meals-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'daily_meals', filter: `user_id=eq.${user?.id}` }, () => {
        fetchTodayMeal(); fetchMonthStats(); fetchHistory();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'extra_meals', filter: `user_id=eq.${user?.id}` }, () => {
        fetchExtraMeals(); fetchMonthStats(); fetchHistory();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meal_off_periods', filter: `user_id=eq.${user?.id}` }, () => {
        fetchOffPeriods(); fetchTodayMeal(); fetchMonthStats();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments', filter: `user_id=eq.${user?.id}` }, () => {
        fetchMonthStats();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'member_balances', filter: `user_id=eq.${user?.id}` }, () => {
        fetchMonthStats();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meal_months' }, () => {
        fetchExtraMeals(); fetchMonthStats(); fetchHistory();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'app_settings' }, () => {
        supabase.from('app_settings' as any).select('meal_cutoff_hour, meal_cutoff_minute').eq('id', 1).single().then(({ data }) => {
          if (data) setCutoffTime({ hour: (data as any).meal_cutoff_hour ?? 22, minute: (data as any).meal_cutoff_minute ?? 0 });
        });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user]);

  const [phase, setPhase] = useState<CutoffPhase>(getCutoffPhase(cutoffTime));

  // Request notification permission on mount
  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  }, []);

  // Phase only changes at cutoff boundaries, so a 30s check is enough here.
  // The per-second countdown lives in <CountdownBanner /> (its own timer).
  // A 30s interval still lands inside the 21:00 / 21:45 minutes, so the
  // local notifications below keep firing.
  useEffect(() => {
    const timer = setInterval(() => {
      const newPhase = getCutoffPhase(cutoffTime);
      setPhase(newPhase);

      // Send notifications at 9:00 PM and 9:45 PM
      const now = new Date();
      const hour = now.getHours();
      const min = now.getMinutes();

      if (hour === 21 && min === 0 && !notified9.current) {
        notified9.current = true;
        sendNotification('⏰ মিল আপডেট করুন!', 'দুরুতো meal update দিন — আর ১ ঘণ্টা বাকি আছে!');
      }
      if (hour === 21 && min === 45 && !notified945.current) {
        notified945.current = true;
        sendNotification('🚨 মিল আপডেটের সময় শেষ হচ্ছে!', 'আর মাত্র ১৫ মিনিট! এখনই meal update দিন!');
      }
    }, 30000);
    return () => clearInterval(timer);
  }, [cutoffTime]);

  const sendNotification = (title: string, body: string) => {
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(title, { body, icon: '/icons/icon-192x192.png', badge: '/icons/icon-192x192.png' });
    }
  };

  const cutoff = phase === 'locked';

  const toggleMeal = async (type: 'lunch' | 'dinner', value: boolean, offTodayOnly = false) => {
    if (cutoff) { toast.error('কাটঅফ টাইমের পর meal আপডেট করা যায় না!'); return; }
    if (!user) { toast.error('লগইন করুন'); return; }
    try {
      // When turning ON, always clear the off-today-only flag.
      // When turning OFF, set the flag based on user's choice.
      const flagValue = value ? false : offTodayOnly;
      const updatePayload: any = type === 'lunch'
        ? { lunch: value, lunch_off_today_only: flagValue, ...(value ? {} : { lunch_extra_option: null }) }
        : { dinner: value, dinner_off_today_only: flagValue, ...(value ? {} : { dinner_extra_option: null }) };
      if (todayMeal) {
        const { error } = await supabase.from('daily_meals').update(updatePayload).eq('id', todayMeal.id);
        if (error) { console.error('Update error:', error); toast.error('আপডেট ব্যর্থ: ' + error.message); return; }
      } else {
        const insertPayload: any = type === 'lunch'
          ? { user_id: user.id, meal_date: mealDate, lunch: value, lunch_off_today_only: flagValue, lunch_extra_option: null }
          : { user_id: user.id, meal_date: mealDate, dinner: value, dinner_off_today_only: flagValue, dinner_extra_option: null };
        const { error } = await supabase.from('daily_meals').insert(insertPayload);
        if (error) { console.error('Insert error:', error); toast.error('ইনসার্ট ব্যর্থ: ' + error.message); return; }
      }
      if (!value) {
        // Meal OFF => its extra servings turn off too.
        await supabase.from('extra_meals').delete()
          .eq('user_id', user.id).eq('meal_date', mealDate).eq('meal_type', type);
        fetchExtraMeals();
        fetchMonthStats();
      }
      await fetchTodayMeal();
      const label = type === 'lunch' ? 'লাঞ্চ' : 'ডিনার';
      const dateDisplay = format(new Date(mealDate + 'T00:00:00'), 'dd MMM yyyy');

      void sendMealUpdateEmail({
        mealType: type,
        action: value ? 'ON' : 'OFF',
        mealDate: format(new Date(mealDate + 'T00:00:00'), 'dd MMMM yyyy')
      });

      // Telegram notification (fire-and-forget)
      const mealIcon = type === 'lunch' ? '☀️' : '🌙';
      const safeName = escapeHtml(profile?.full_name || '');
      const safeRoll = escapeHtml(profile?.roll_number || '');
      void sendTelegramMealNotification({
        userId: user.id,
        roll: profile?.roll_number || '',
        name: profile?.full_name || '',
        message: value
          ? `${mealIcon} <b>${label} চালু হয়েছে</b>\n📅 ${dateDisplay}\n👤 <b>${safeName}</b> · রোল <b>${safeRoll}</b>`
          : offTodayOnly
            ? `❌ <b>${label} বন্ধ হয়েছে</b> <i>(শুধু আগামীকাল)</i>\n📅 ${dateDisplay}\n👤 <b>${safeName}</b> · রোল <b>${safeRoll}</b>`
            : `❌ <b>${label} বন্ধ হয়েছে</b>\n📅 ${dateDisplay}\n👤 <b>${safeName}</b> · রোল <b>${safeRoll}</b>`,
      });

      if (value) {
        playToggleOnSound();
        notify(`${label} চালু করা হয়েছে`);
      } else {
        playToggleOffSound();
        if (offTodayOnly) notify(`${label} শুধু আগামীকালের জন্য বন্ধ — পরের দিন আবার চালু হবে`);
        else notify(`${label} বন্ধ করা হয়েছে (যতক্ষণ না আপনি আবার চালু করেন)`);
      }
    } catch (err: any) {
      console.error('Toggle meal error:', err);
      toast.error('সমস্যা হয়েছে: ' + (err?.message || 'Unknown error'));
    }
  };

  const handleMealRowToggle = (type: 'lunch' | 'dinner') => {
    const currentValue = type === 'lunch' ? !!todayMeal?.lunch : !!todayMeal?.dinner;
    const nextValue = !currentValue;
    if (!nextValue) {
      // Turning OFF — ask user the off mode
      if (cutoff) { toast.error('কাটঅফ টাইমের পর meal আপডেট করা যায় না!'); return; }
      setOffModeDialog({ open: true, type });
      return;
    }
    void toggleMeal(type, nextValue);
  };

  const toggleExtra = async (value: string, checked: boolean) => {
    if (!user) return;
    if (checked && todayMeal && !todayMeal.lunch) {
      toast.error('লাঞ্চ বন্ধ আছে — extra item নিতে আগে লাঞ্চ চালু করুন');
      return;
    }
    if (isCutoffPassed(cutoffTime)) { toast.error('কাটঅফ টাইমের পর Extra item পরিবর্তন করা যাবে না'); return; }
    let current = getSelectedExtras();
    if (checked) {
      const option = EXTRA_OPTIONS.find(o => o.value === value);
      const group = option?.group;
      if (group && EXCLUSION_GROUPS[group]) {
        current = current.filter(v => !EXCLUSION_GROUPS[group].includes(v));
      }
      current = [...current, value];
    } else {
      current = current.filter(v => v !== value);
    }
    const stored = current.length > 0 ? current.join(',') : null;
    if (todayMeal) {
      await supabase.from('daily_meals').update({ lunch_extra_option: stored }).eq('id', todayMeal.id);
    } else {
      await supabase.from('daily_meals').insert({ user_id: user.id, meal_date: mealDate, lunch_extra_option: stored });
    }
    fetchTodayMeal();
    playClickSound();
    {
      const itemLabels = current.map(v => extraItemLabel(v)).join(', ');
      void sendTelegramMealNotification({
        userId: user.id,
        roll: profile?.roll_number || '',
        name: profile?.full_name || '',
        message: `🍳 <b>লাঞ্চ Extra item আপডেট হয়েছে</b>\n📅 ${format(new Date(mealDate + 'T00:00:00'), 'dd MMM yyyy')}\n👤 <b>${escapeHtml(profile?.full_name || '')}</b> · রোল <b>${escapeHtml(profile?.roll_number || '')}</b>${itemLabels ? `\n🍖 ${escapeHtml(itemLabels)}` : '\n🍖 কোনো আইটেম নেই'}`,
      });
    }
    notify('Extra option আপডেট হয়েছে');
  };

  const sendMealUpdateEmail = async (params: {
    mealType?: 'lunch' | 'dinner' | 'both';
    action: 'ON' | 'OFF' | 'HOLIDAY_START' | 'HOLIDAY_CANCEL' | 'EXTRA_MEAL_ADD' | 'EXTRA_MEAL_DELETE';
    mealDate?: string;
    startDate?: string;
    endDate?: string;
    quantity?: number;
    extraOption?: string;
    mealCountEquivalent?: number;
  }) => {
    if (!user || !user.email) return;
    try {
      await supabase.functions.invoke('send-meal-update-email', {
        body: {
          email: user.email,
          name: profile?.full_name || user.email,
          mealType: params.mealType,
          action: params.action,
          mealDate: params.mealDate,
          startDate: params.startDate,
          endDate: params.endDate,
          quantity: params.quantity,
          extraOption: params.extraOption,
          mealCountEquivalent: params.mealCountEquivalent,
        }
      });
    } catch (err) {
      console.error('Error invoking email function:', err);
    }
  };

  const canEditExtraMeal = (mealDateStr: string): boolean => {
    const now = new Date();
    const mealDay = new Date(mealDateStr + 'T00:00:00');
    const cutoffTime = new Date(mealDay);
    cutoffTime.setHours(22, 0, 0, 0);
    return now < cutoffTime;
  };

  const openExtraMealDialog = () => {
    if (!user) return;
    if (isCutoffPassed(cutoffTime)) { toast.error('কাটঅফ টাইমের পর Extra মিল যোগ করা যাবে না'); return; }
    const qty = parseInt(extraQuantity) || 0;
    if (qty < 1 || qty > 10) { toast.error('১ থেকে ১০ এর মধ্যে দিন'); return; }
    if (todayMeal && !todayMeal[extraMealType as 'lunch' | 'dinner']) {
      toast.error(`${extraMealType === 'lunch' ? 'লাঞ্চ' : 'ডিনার'} বন্ধ আছে — extra item নিতে আগে মিল চালু করুন`);
      return;
    }
    setEditingExtraMealId(null);
    // Nothing selected => গরু default on confirm.
    setPendingExtraOption([]);
    setShowExtraItemDialog(true);
  };

  const handleIncTomorrowExtra = (type: 'lunch' | 'dinner') => {
    if (isCutoffPassed(cutoffTime)) { toast.error('কাটঅফ টাইমের পর Extra মিল পরিবর্তন করা যাবে না'); return; }
    if (todayMeal && !todayMeal[type]) {
      toast.error(`${type === 'lunch' ? 'লাঞ্চ' : 'ডিনার'} বন্ধ আছে — extra item নিতে আগে মিল চালু করুন`);
      return;
    }
    const existing = type === 'lunch' ? tomorrowExtraLunch : tomorrowExtraDinner;
    if (existing) {
      setEditingExtraMealId(existing.id);
      setExtraMealType(type);
      setExtraQuantity(String(existing.quantity + 1));
      const opts = (existing.extra_option || '').split(',').map((s: string) => s.trim()).filter(Boolean);
      setPendingExtraOption(opts);
      setShowExtraItemDialog(true);
    } else {
      setEditingExtraMealId(null);
      setExtraMealType(type);
      setExtraQuantity('1');
      // Nothing selected => গরু default on confirm.
      setPendingExtraOption([]);
      setShowExtraItemDialog(true);
    }
  };

  const handleDecTomorrowExtra = async (type: 'lunch' | 'dinner') => {
    if (isCutoffPassed(cutoffTime)) { toast.error('কাটঅফ টাইমের পর Extra মিল পরিবর্তন করা যাবে না'); return; }
    const existing = type === 'lunch' ? tomorrowExtraLunch : tomorrowExtraDinner;
    if (!existing) return;

    if (existing.quantity <= 1) {
      await deleteExtraMeal(existing.id, mealDate);
    } else {
      const opts = (existing.extra_option || '').split(',').map((s: string) => s.trim()).filter(Boolean);
      if (opts.length > 0) opts.pop();
      const newOptsStr = opts.join(',');
      
      const { error } = await supabase.from('extra_meals').update({
        quantity: existing.quantity - 1,
        extra_option: newOptsStr,
      } as any).eq('id', existing.id);

      if (error) toast.error(error.message);
      else {
        if (user) {
          const label = type === 'lunch' ? 'লাঞ্চ' : 'ডিনার';
          void sendTelegramMealNotification({
            userId: user.id,
            roll: profile?.roll_number || '',
            name: profile?.full_name || '',
            message: `✏️ <b>Extra ${label} আপডেট হয়েছে</b>\n📅 ${format(new Date(mealDate + 'T00:00:00'), 'dd MMM yyyy')}\n👤 <b>${escapeHtml(profile?.full_name || '')}</b> · রোল <b>${escapeHtml(profile?.roll_number || '')}</b>\n🍽️ পরিমাণ: <b>${existing.quantity - 1}</b>`,
          });
        }
        notify('অতিরিক্ত মিল কমানো হয়েছে');
        fetchExtraMeals();
        fetchMonthStats();
      }
    }
  };

  const openEditExtraDialog = (em: any) => {
    if (!canEditExtraMeal(em.meal_date)) { toast.error('এই দিনের Extra মিল আর পরিবর্তন করা যাবে না'); return; }
    if (em.meal_date === mealDate && todayMeal && !todayMeal[em.meal_type]) {
      toast.error(`${em.meal_type === 'lunch' ? 'লাঞ্চ' : 'ডিনার'} বন্ধ আছে — extra item নিতে আগে মিল চালু করুন`);
      return;
    }
    setEditingExtraMealId(em.id);
    setExtraMealType(em.meal_type);
    setExtraQuantity(String(em.quantity));
    setExtraReason(em.reason || '');
    const opts = (em.extra_option || '').split(',').map((s: string) => s.trim()).filter(Boolean);
    setPendingExtraOption(opts);
    setShowExtraItemDialog(true);
  };

  const incExtraItem = (value: string) => {
    const qty = parseInt(extraQuantity) || 0;
    if (pendingExtraOption.length >= qty) {
      toast.error(`সর্বোচ্চ ${qty}টি item নেওয়া যাবে`);
      return;
    }
    setPendingExtraOption(prev => [...prev, value]);
  };

  const decExtraItem = (value: string) => {
    setPendingExtraOption(prev => {
      const idx = prev.lastIndexOf(value);
      if (idx === -1) return prev;
      const next = [...prev];
      next.splice(idx, 1);
      return next;
    });
  };

  const togglePendingExtraOption = (value: string, checked: boolean) => {
    if (checked) incExtraItem(value); else decExtraItem(value);
  };

  const confirmAddExtraMeal = async () => {
    if (!user) return;
    const qty = parseInt(extraQuantity) || 0;
    if (qty < 1) { toast.error('সংখ্যা কমপক্ষে ১ হতে হবে'); return; }
    // Compulsory choice: unselected servings get গরু default.
    const finalItems = fillDefaultExtraItems(pendingExtraOption, qty);
    const extraOptionStr = finalItems.join(',');
    const mealDateObj = new Date(mealDate + 'T00:00:00');
    const dayOfWeek = mealDateObj.getDay();
    const isFeast = dayOfWeek === 1 || dayOfWeek === 5;
    const mealCountEquivalent = isFeast ? 3 : 1;

    const dateDisplay = format(new Date(mealDate + 'T00:00:00'), 'dd MMM yyyy');
    const extraLabel = extraMealType === 'lunch' ? 'লাঞ্চ' : 'ডিনার';
    if (editingExtraMealId) {
      const { error } = await supabase.from('extra_meals').update({
        meal_type: extraMealType,
        quantity: qty,
        reason: extraReason || null,
        extra_option: extraOptionStr,
        is_feast_day: isFeast,
        meal_count_equivalent: mealCountEquivalent,
      } as any).eq('id', editingExtraMealId);
      if (error) { toast.error(error.message); return; }
      playSuccessSound();
      void sendMealUpdateEmail({
        action: 'EXTRA_MEAL_ADD',
        mealType: extraMealType as any,
        quantity: qty,
        extraOption: extraOptionStr,
        mealDate: format(new Date(mealDate + 'T00:00:00'), 'dd MMMM yyyy'),
        mealCountEquivalent: mealCountEquivalent
      });
      void sendTelegramMealNotification({
        userId: user.id,
        roll: profile?.roll_number || '',
        name: profile?.full_name || '',
        message: `✏️ <b>Extra ${extraLabel} আপডেট হয়েছে</b>\n📅 ${dateDisplay}\n👤 <b>${escapeHtml(profile?.full_name || '')}</b> · রোল <b>${escapeHtml(profile?.roll_number || '')}</b>\n🍽️ পরিমাণ: <b>${qty}</b>${isFeast ? ' · Feast Day — ১টি = ৩ মিল' : ''}\n🍖 ${escapeHtml(finalItems.map(v => extraItemLabel(v)).join(', '))}`,
      });
      notify('আপডেট হয়েছে');
    } else {
      const { error } = await supabase.from('extra_meals').insert({
        user_id: user.id,
        meal_date: mealDate,
        meal_type: extraMealType,
        quantity: qty,
        is_feast_day: isFeast,
        meal_count_equivalent: mealCountEquivalent,
        reason: extraReason || null,
        extra_option: extraOptionStr,
      } as any);

      if (error) { toast.error(error.message); return; }
      playSuccessSound();
      void sendMealUpdateEmail({
        action: 'EXTRA_MEAL_ADD',
        mealType: extraMealType as any,
        quantity: qty,
        extraOption: extraOptionStr,
        mealDate: format(new Date(mealDate + 'T00:00:00'), 'dd MMMM yyyy'),
        mealCountEquivalent: mealCountEquivalent
      });
      void sendTelegramMealNotification({
        userId: user.id,
        roll: profile?.roll_number || '',
        name: profile?.full_name || '',
        message: `➕ <b>Extra ${extraLabel} যোগ হয়েছে</b>\n📅 ${dateDisplay}\n👤 <b>${escapeHtml(profile?.full_name || '')}</b> · রোল <b>${escapeHtml(profile?.roll_number || '')}</b>\n🍽️ পরিমাণ: <b>${qty}</b>${isFeast ? ' · Feast Day — ১টি = ৩ মিল' : ''}\n🍖 ${escapeHtml(finalItems.map(v => extraItemLabel(v)).join(', '))}`,
      });
      notify(`${qty}টি অতিরিক্ত ${extraMealType === 'lunch' ? 'লাঞ্চ' : 'ডিনার'} যোগ হয়েছে${isFeast ? ' (Feast Day — ১টি = ৩ মিল)' : ''}`);
      setExtraQuantity('0');
      setExtraReason('');
    }
    setShowExtraItemDialog(false);
    setPendingExtraOption([]);
    setEditingExtraMealId(null);
    fetchExtraMeals();
    fetchMonthStats();
  };

  const deleteExtraMeal = async (id: string, mealDateStr: string) => {
    if (!canEditExtraMeal(mealDateStr)) { toast.error('এই দিনের Extra মিল আর পরিবর্তন করা যাবে না (রাত ১০:০০ পার)'); return; }
    const { data: em } = await supabase.from('extra_meals').select('meal_type').eq('id', id).maybeSingle();
    const { error } = await supabase.from('extra_meals').delete().eq('id', id);
    if (error) toast.error(error.message);
    else {
      playToggleOffSound();
      if (em) {
        void sendMealUpdateEmail({
          action: 'EXTRA_MEAL_DELETE',
          mealType: em.meal_type as any,
          mealDate: format(new Date(mealDateStr + 'T00:00:00'), 'dd MMMM yyyy')
        });
        const dLabel = em.meal_type === 'lunch' ? 'লাঞ্চ' : 'ডিনার';
        if (user) {
          void sendTelegramMealNotification({
            userId: user.id,
            roll: profile?.roll_number || '',
            name: profile?.full_name || '',
            message: `🗑️ <b>Extra ${dLabel} বাতিল হয়েছে</b>\n📅 ${format(new Date(mealDateStr + 'T00:00:00'), 'dd MMM yyyy')}\n👤 <b>${escapeHtml(profile?.full_name || '')}</b> · রোল <b>${escapeHtml(profile?.roll_number || '')}</b>`,
          });
        }
      }
      notify('অতিরিক্ত মিল মুছে ফেলা হয়েছে');
      fetchExtraMeals();
      fetchMonthStats();
    }
  };


  if (loading) return (
    <div className="space-y-4 pb-28 md:pb-6" aria-busy="true">
      <p className="sr-only font-bengali">লোড হচ্ছে...</p>
      <div className="skeleton h-[148px] w-full" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="skeleton h-[72px]" />
        <div className="skeleton h-[72px]" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="skeleton h-[104px]" />
        <div className="skeleton h-[104px]" />
        <div className="skeleton h-[104px]" />
        <div className="skeleton h-[104px]" />
      </div>
    </div>
  );

  const selectedExtras = getSelectedExtras();

  return (
    <div className="space-y-6 pb-28 md:pb-6">
      {/* ── Bento grid: hero tile + meal toggle cards ── */}
      <ScrollReveal>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Hero tile — profile + tomorrow's date + meal status + countdown */}
        <div className="glass-card md:col-span-2 border border-hairline rounded-lg shadow-xs animate-fade-up">
          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              {/* Student Profile Info */}
              <div className="flex items-center gap-3.5">
                <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                  <GraduationCap className="h-6 w-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap mb-0.5">
                    <span className="text-base sm:text-lg font-bold font-bengali text-ink">
                      {profile?.full_name || 'শিক্ষার্থী'}
                    </span>
                    {profile?.roll_number && (
                      <Badge variant="secondary" className="font-data text-[11px] px-2 py-0 tabular bg-sunken text-ink-secondary">
                        রোল: {profile.roll_number}
                      </Badge>
                    )}
                    {profile?.room_number && (
                      <Badge variant="outline" className="font-bengali text-[11px] px-2 py-0 border-hairline text-ink-secondary">
                        রুম {profile.room_number}
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-ink-muted font-bengali">
                    সাতক্ষীরা মেডিকেল কলেজ হোস্টেল • {format(new Date(), 'EEEE, dd MMMM yyyy')}
                  </p>
                </div>
              </div>

              {/* SMC Campus Photo Gallery Trigger */}
              <div className="flex items-center gap-2.5 self-start sm:self-auto">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowGalleryDialog(true)}
                  className="font-bengali h-9 text-xs px-3.5 rounded-md border-hairline hover:bg-sunken text-ink-secondary gap-2 shadow-xs"
                >
                  <div className="w-5 h-5 rounded-md overflow-hidden flex-shrink-0">
                    <img src={smcPhotos[activePhotoIdx].src} alt="SMC" className="w-full h-full object-cover" />
                  </div>
                  <span>ক্যাম্পাস গ্যালারি (৫টি ছবি)</span>
                </Button>
              </div>
            </div>

            <Separator className="bg-hairline" />

            {/* Tomorrow's meal status + countdown */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-gradient font-bengali font-semibold text-base sm:text-lg">
                  আগামীকালের মিল — {format(addDays(new Date(), 1), 'dd MMMM yyyy')}
                </p>
                <p className="mt-1 flex items-center gap-3 flex-wrap font-bengali text-xs text-ink-secondary">
                  <span className="inline-flex items-center gap-1.5">
                    <span className={`h-1.5 w-1.5 rounded-full ${todayMeal?.lunch ? 'bg-brand-700' : 'bg-ink-muted'}`} />
                    লাঞ্চ {todayMeal?.lunch ? 'চালু' : 'বন্ধ'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className={`h-1.5 w-1.5 rounded-full ${todayMeal?.dinner ? 'bg-brand-700' : 'bg-ink-muted'}`} />
                    ডিনার {todayMeal?.dinner ? 'চালু' : 'বন্ধ'}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <CountdownBanner cutoffTime={cutoffTime} />
                {cutoff ? (
                  <span className="inline-flex items-center rounded-full bg-danger-bg px-2.5 py-1 font-bengali text-[11px] font-semibold text-danger">কাটঅফ সম্পন্ন (লক)</span>
                ) : (
                  <span className="inline-flex items-center rounded-full border border-hairline bg-surface px-2.5 py-1 font-bengali text-[11px] font-semibold text-ink-secondary">
                    কাটঅফ: রাত {`${String(cutoffTime.hour).padStart(2, '0')}:${String(cutoffTime.minute).padStart(2, '0')}`}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Lunch toggle card */}
        <MealToggleCard
          type="lunch"
          enterDelay={80}
          on={!!todayMeal?.lunch}
          hasRow={!!todayMeal}
          offTodayOnly={!!todayMeal?.lunch_off_today_only}
          extraQty={todayMeal?.lunch ? tomorrowExtraLunch?.quantity || 0 : 0}
          cutoff={cutoff}
          onToggle={() => handleMealRowToggle('lunch')}
        />

        {/* Dinner toggle card */}
        <MealToggleCard
          type="dinner"
          enterDelay={160}
          on={!!todayMeal?.dinner}
          hasRow={!!todayMeal}
          offTodayOnly={!!todayMeal?.dinner_off_today_only}
          extraQty={todayMeal?.dinner ? tomorrowExtraDinner?.quantity || 0 : 0}
          cutoff={cutoff}
          onToggle={() => handleMealRowToggle('dinner')}
        />
      </div>
      </ScrollReveal>

      {/* ── Campus Photo Gallery Modal ── */}
      <Dialog open={showGalleryDialog} onOpenChange={setShowGalleryDialog}>
        <DialogContent className="max-w-2xl border-hairline p-5 rounded-[20px] shadow-md">
          <DialogHeader>
            <DialogTitle className="font-bengali text-base sm:text-lg text-ink flex items-center gap-2">
              <ImageIcon className="h-5 w-5 text-brand-700" />
              <span>সাতক্ষীরা মেডিকেল কলেজ — ক্যাম্পাস দৃশ্য</span>
            </DialogTitle>
            <DialogDescription className="font-bengali text-xs text-ink-muted">
              {smcPhotos[activePhotoIdx].title} • {smcPhotos[activePhotoIdx].subtitle}
            </DialogDescription>
          </DialogHeader>

          {/* Photo Frame */}
          <div className="relative rounded-lg overflow-hidden aspect-video bg-black shadow-inner group">
            <img
              src={smcPhotos[activePhotoIdx].src}
              alt={smcPhotos[activePhotoIdx].title}
              className="hero-kenburns h-full w-full object-cover"
            />
            <Button
              variant="secondary"
              size="icon"
              onClick={() => setActivePhotoIdx(p => (p === 0 ? smcPhotos.length - 1 : p - 1))}
              className="absolute left-3 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full bg-black/60 text-white hover:bg-black/80 border-0"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="secondary"
              size="icon"
              onClick={() => setActivePhotoIdx(p => (p === smcPhotos.length - 1 ? 0 : p + 1))}
              className="absolute right-3 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full bg-black/60 text-white hover:bg-black/80 border-0"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>

          {/* Thumbnails */}
          <div className="grid grid-cols-5 gap-2 pt-2">
            {smcPhotos.map((photo, idx) => (
              <button
                key={photo.src}
                onClick={() => setActivePhotoIdx(idx)}
                className={`relative rounded-lg overflow-hidden aspect-video transition-all border-2 ${
                  activePhotoIdx === idx
                    ? 'border-brand-700 shadow-xs'
                    : 'border-transparent opacity-60 hover:opacity-100'
                }`}
              >
                <img src={photo.src} alt={photo.title} className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Locked Alert ── */}
      {phase === 'locked' && (
        <div className="animate-fade-up rounded-lg border border-hairline bg-sunken p-4 flex items-center gap-3">
          <ShieldAlert className="h-5 w-5 text-ink-muted" />
          <div>
            <p className="text-sm font-semibold font-bengali text-ink">🔒 মিল আপডেট বন্ধ</p>
            <p className="text-xs text-ink-muted font-bengali">কাটঅফ সময় পার হয়েছে। কোনো পরিবর্তনের প্রয়োজন হলে মিল ম্যানেজারের সাথে যোগাযোগ করুন।</p>
          </div>
        </div>
      )}


      {/* Off Mode Dialog */}
      <Dialog open={offModeDialog.open} onOpenChange={(open) => { if (!open) setOffModeDialog({ open: false, type: null }); }}>
        <DialogContent className="max-w-sm border-hairline rounded-[20px] shadow-md max-sm:bottom-0 max-sm:left-0 max-sm:top-auto max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-[20px]">
          <DialogHeader>
            <DialogTitle className="font-bengali text-ink">
              {offModeDialog.type === 'lunch' ? 'লাঞ্চ' : 'ডিনার'} বন্ধ করার ধরন
            </DialogTitle>
            <DialogDescription className="font-bengali text-ink-muted">
              আগামীকালের {offModeDialog.type === 'lunch' ? 'লাঞ্চ' : 'ডিনার'} কীভাবে বন্ধ করতে চান?
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 pt-2">
            <Button
              variant="default"
              className="font-bengali h-auto py-3 flex-col gap-1"
              onClick={async () => {
                if (offModeDialog.type) {
                  await toggleMeal(offModeDialog.type, false, true);
                }
                setOffModeDialog({ open: false, type: null });
              }}
            >
              <span className="font-semibold">শুধু আগামীকালের জন্য বন্ধ</span>
              <span className="text-[11px] opacity-80 font-normal">পরের দিন স্বয়ংক্রিয়ভাবে চালু হয়ে যাবে</span>
            </Button>
            <Button
              variant="destructive"
              className="font-bengali h-auto py-3 flex-col gap-1"
              onClick={async () => {
                if (offModeDialog.type) {
                  await toggleMeal(offModeDialog.type, false, false);
                }
                setOffModeDialog({ open: false, type: null });
              }}
            >
              <span className="font-semibold">যতদিন না আমি চালু করি</span>
              <span className="text-[11px] opacity-80 font-normal">আমি manually আবার চালু না করা পর্যন্ত বন্ধ থাকবে</span>
            </Button>
            <Button variant="ghost" className="font-bengali" onClick={() => setOffModeDialog({ open: false, type: null })}>বাতিল</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Special Day Items */}
      <ScrollReveal>
        <SpecialDayItems />
      </ScrollReveal>

      {/* Extra Meal Request */}
      <ScrollReveal>
      <Card className="lift animate-fade-up border border-hairline bg-surface shadow-xs rounded-lg overflow-hidden" style={{ animationDelay: '80ms' }}>
        <CardHeader className="border-b border-hairline pb-3">
          <CardTitle className="font-bengali flex items-center gap-2 text-base sm:text-lg text-ink">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
              <Plus className="h-4 w-4" />
            </div>
            <span>অতিরিক্ত মিল যোগ করুন</span>
          </CardTitle>
          <p className="text-xs text-ink-muted font-bengali">Feast Day (সোম/শুক্র) তে ১ serving = ৩ মিল হিসেবে গণনা হবে।</p>
        </CardHeader>
        <CardContent className="space-y-4 pt-4">
          
          {/* Lunch Extra Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 rounded-lg border border-hairline bg-sunken gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                <Sun className="h-4 w-4" />
              </div>
              <div>
                <p className="font-semibold font-bengali text-sm text-ink">লাঞ্চ অতিরিক্ত (Lunch Extra)</p>
                {tomorrowExtraLunch && todayMeal?.lunch && (
                  <p className="text-xs text-ink-muted font-bengali mt-0.5">
                    মোট মিল: {tomorrowExtraLunch.quantity * tomorrowExtraLunch.meal_count_equivalent} মিল {tomorrowExtraLunch.is_feast_day ? '(Feast Day ×3)' : ''}
                  </p>
                )}
              </div>
            </div>
            
            <div className="flex items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-11 w-11 rounded-full"
                onClick={() => handleDecTomorrowExtra('lunch')}
                disabled={!tomorrowExtraLunch || cutoff}
              >
                <Minus className="h-4 w-4" />
              </Button>
              <span className="font-bold font-data tabular text-base w-6 text-center text-ink">
                {todayMeal?.lunch ? tomorrowExtraLunch?.quantity || 0 : 0}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-11 w-11 rounded-full"
                onClick={() => handleIncTomorrowExtra('lunch')}
                disabled={cutoff}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </div>
          
          {/* Lunch Extra Item Badges */}
          {tomorrowExtraLunch && todayMeal?.lunch && (
            <div className="text-xs font-bengali text-ink-muted bg-sunken p-2 rounded-lg border border-hairline flex items-center justify-between gap-1.5 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span>আইটেম:</span>
                {tomorrowExtraLunch.extra_option ? (
                  (() => {
                    const items = tomorrowExtraLunch.extra_option.split(',').map((s: string) => s.trim()).filter(Boolean);
                    const counts = items.reduce((acc: Record<string, number>, v: string) => { acc[v] = (acc[v] || 0) + 1; return acc; }, {});
                    return Object.entries(counts).map(([v, c]) => (
                      <Badge key={v} variant="secondary" className="text-[10px] px-1.5 py-0">
                        {extraItemLabel(v)}{(c as number) > 1 ? ` × ${c}` : ''}
                      </Badge>
                    ));
                  })()
                ) : (
                  <span className="text-danger font-semibold">কোনো আইটেম বাছাই করা হয়নি</span>
                )}
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[11px] text-brand-700 font-bengali gap-1 hover:bg-brand-50"
                onClick={() => openEditExtraDialog(tomorrowExtraLunch)}
                disabled={cutoff}
              >
                <Edit2 className="h-3 w-3" /> আইটেম পরিবর্তন
              </Button>
            </div>
          )}

          {/* Dinner Extra Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 rounded-lg border border-hairline bg-sunken gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                <Moon className="h-4 w-4" />
              </div>
              <div>
                <p className="font-semibold font-bengali text-sm text-ink">ডিনার অতিরিক্ত (Dinner Extra)</p>
                {tomorrowExtraDinner && todayMeal?.dinner && (
                  <p className="text-xs text-ink-muted font-bengali mt-0.5">
                    মোট মিল: {tomorrowExtraDinner.quantity * tomorrowExtraDinner.meal_count_equivalent} মিল {tomorrowExtraDinner.is_feast_day ? '(Feast Day ×3)' : ''}
                  </p>
                )}
              </div>
            </div>
            
            <div className="flex items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-11 w-11 rounded-full"
                onClick={() => handleDecTomorrowExtra('dinner')}
                disabled={!tomorrowExtraDinner || cutoff}
              >
                <Minus className="h-4 w-4" />
              </Button>
              <span className="font-bold font-data tabular text-base w-6 text-center text-ink">
                {todayMeal?.dinner ? tomorrowExtraDinner?.quantity || 0 : 0}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-11 w-11 rounded-full"
                onClick={() => handleIncTomorrowExtra('dinner')}
                disabled={cutoff}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </div>
          
          {/* Dinner Extra Item Badges */}
          {tomorrowExtraDinner && todayMeal?.dinner && (
            <div className="text-xs font-bengali text-ink-muted bg-sunken p-2 rounded-lg border border-hairline flex items-center justify-between gap-1.5 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span>আইটেম:</span>
                {tomorrowExtraDinner.extra_option ? (
                  (() => {
                    const items = tomorrowExtraDinner.extra_option.split(',').map((s: string) => s.trim()).filter(Boolean);
                    const counts = items.reduce((acc: Record<string, number>, v: string) => { acc[v] = (acc[v] || 0) + 1; return acc; }, {});
                    return Object.entries(counts).map(([v, c]) => (
                      <Badge key={v} variant="secondary" className="text-[10px] px-1.5 py-0">
                        {extraItemLabel(v)}{(c as number) > 1 ? ` × ${c}` : ''}
                      </Badge>
                    ));
                  })()
                ) : (
                  <span className="text-danger font-semibold">কোনো আইটেম বাছাই করা হয়নি</span>
                )}
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[11px] text-brand-700 font-bengali gap-1 hover:bg-brand-50"
                onClick={() => openEditExtraDialog(tomorrowExtraDinner)}
                disabled={cutoff}
              >
                <Edit2 className="h-3 w-3" /> আইটেম পরিবর্তন
              </Button>
            </div>
          )}

          {myExtraMeals.length > 0 && (
            <div className="pt-2 border-t border-hairline">
              <Label className="font-bengali text-xs text-ink-muted">এই মাসের অতিরিক্ত মিলের তালিকা:</Label>
              <div className="max-h-40 overflow-y-auto pr-1">
                {myExtraMeals.map(em => (
                  <div key={em.id} className="flex items-center justify-between gap-2 border-b border-hairline py-3 text-sm last:border-b-0">
                    <span className="font-bengali flex-1 text-xs text-ink">
                      {em.meal_type === 'lunch' ? '🌞 লাঞ্চ' : '🌙 ডিনার'} × {em.quantity}
                      {em.is_feast_day && <Badge variant="secondary" className="ml-1 text-[9px] px-1 py-0">Feast ×3</Badge>}
                      {em.extra_option && (() => {
                        const items = em.extra_option.split(',').map((s: string) => s.trim()).filter(Boolean);
                        const counts = items.reduce((acc: Record<string, number>, v: string) => { acc[v] = (acc[v] || 0) + 1; return acc; }, {});
                        const label = Object.entries(counts).map(([v, c]) => `${extraItemLabel(v)}${(c as number) > 1 ? `×${c}` : ''}`).join(', ');
                        return <span className="ml-1 font-data text-[10px] tabular text-ink-muted">[{label}]</span>;
                      })()}
                      {em.reason && <span className="text-ink-muted ml-1 font-bengali">({em.reason})</span>}
                      <span className="text-ink-muted ml-1 font-semibold font-bengali">= {em.quantity * em.meal_count_equivalent} মিল</span>
                    </span>
                    <div className="flex items-center gap-1">
                      <span className="font-data text-[10px] tabular text-ink-muted whitespace-nowrap">{format(new Date(em.meal_date), 'dd MMM')}</span>
                      {canEditExtraMeal(em.meal_date) ? (
                        <>
                          <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => openEditExtraDialog(em)}>
                            <Edit2 className="h-3 w-3" />
                          </Button>
                          <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => deleteExtraMeal(em.id, em.meal_date)}>
                            <Trash2 className="h-3 w-3 text-danger" />
                          </Button>
                        </>
                      ) : (
                        <Badge variant="outline" className="border-hairline text-[9px] font-bengali text-ink-muted py-0 px-1">লক</Badge>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      </ScrollReveal>

      {/* Vacation / Custom Off Date Range Card */}
      <ScrollReveal>
      <Card className="lift animate-fade-up border border-hairline bg-surface shadow-xs rounded-lg overflow-hidden" style={{ animationDelay: '160ms' }}>
        <CardHeader className="border-b border-hairline pb-3">
          <CardTitle className="font-bengali flex items-center gap-2 text-base sm:text-lg text-ink">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-warning-bg text-warning">
              <Clock className="h-4 w-4" />
            </div>
            <span>ছুটি / মিল অফ ডেট রেঞ্জ</span>
          </CardTitle>
          <p className="text-xs text-ink-muted font-bengali">নির্দিষ্ট ডেট রেঞ্জের মধ্যে আপনার মিল স্বয়ংক্রিয়ভাবে বন্ধ থাকবে।</p>
        </CardHeader>
        <CardContent className="space-y-4 pt-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="font-bengali text-xs text-ink-secondary">ছুটি শুরু</Label>
              <Input
                type="date"
                value={newOffStart}
                onChange={e => setNewOffStart(e.target.value)}
                className="font-bengali text-sm bg-sunken min-h-[44px]"
              />
            </div>
            <div>
              <Label className="font-bengali text-xs text-ink-secondary">ছুটি শেষ</Label>
              <Input
                type="date"
                value={newOffEnd}
                onChange={e => setNewOffEnd(e.target.value)}
                className="font-bengali text-sm bg-sunken min-h-[44px]"
              />
            </div>
          </div>
          <Button
            onClick={addOffPeriod}
            disabled={savingOffPeriod}
            className="w-full font-bengali gap-1 font-semibold"
          >
            {savingOffPeriod ? 'প্রসেসিং হচ্ছে...' : 'ছুটি/অফ চালু করুন'}
          </Button>

          {offPeriods.length > 0 && (
            <div className="pt-2 border-t border-hairline">
              <Label className="font-bengali text-xs text-ink-muted">আপনার সক্রিয় ছুটিসমূহ:</Label>
              <div className="max-h-40 overflow-y-auto">
                {offPeriods.map((p: any) => {
                  const sD = new Date(p.start_date + 'T00:00:00');
                  const eD = new Date(p.end_date + 'T00:00:00');
                  const days = Math.round((eD.getTime() - sD.getTime()) / (1000 * 3600 * 24)) + 1;
                  return (
                    <div key={p.id} className="flex items-center justify-between gap-2 border-b border-hairline py-3 text-sm last:border-b-0">
                      <span className="font-bengali flex-1 text-xs text-ink">
                        🏝️ <strong className="font-data tabular">{format(sD, 'dd MMM')}</strong> হতে <strong className="font-data tabular">{format(eD, 'dd MMM yyyy')}</strong> ({days} দিন)
                      </span>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6 hover:bg-danger-bg text-danger"
                        onClick={() => deleteOffPeriod(p.id, p.start_date, p.end_date)}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      </ScrollReveal>

      {/* ── Stat strip (Stripe pattern: big number, small label, one delta line) ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { value: monthStats.totalMeals, format: (n: number) => `${Math.round(n)}`, label: 'মোট মিল', delta: `এর মধ্যে এক্সট্রা ${extraMealTotal} মিল`, tone: 'text-ink' },
          { value: monthStats.mealRate, format: (n: number) => `৳${n.toFixed(2)}`, label: 'মিল রেট', delta: 'প্রতি মিল', tone: 'text-ink' },
          { value: monthStats.totalPaid, format: (n: number) => `৳${Math.round(n)}`, label: 'জমা দিয়েছি', delta: 'এই মাসে জমা', tone: 'text-ink' },
          {
            value: Math.abs(monthStats.totalDue),
            format: (n: number) => `৳${n.toFixed(0)}`,
            label: monthStats.totalDue > 0 ? 'বর্তমান বকেয়া' : 'পাবে',
            delta: monthStats.carryForward > 0
              ? `আগের বকেয়া ৳${Math.abs(monthStats.carryForward).toFixed(0)} সহ`
              : monthStats.carryForward < 0
                ? `আগের অতিরিক্ত ৳${Math.abs(monthStats.carryForward).toFixed(0)} বাদে`
                : 'আগের কোনো বকেয়া নেই',
            tone: monthStats.totalDue > 0 ? 'text-danger' : 'text-brand-700',
          },
        ].map((stat, i) => (
          <ScrollReveal key={i} delay={i * 70} className="h-full">
            <div className="lift h-full bg-surface border border-hairline rounded-lg p-4 shadow-xs">
              <p className={`font-data text-[32px] leading-9 font-bold tabular ${stat.tone}`}>
                <AnimatedNumber value={stat.value} format={stat.format} />
              </p>
              <p className="mt-1 font-bengali text-[13px] font-medium text-ink-secondary">{stat.label}</p>
              <p className="mt-0.5 font-bengali text-xs text-ink-muted">{stat.delta}</p>
            </div>
          </ScrollReveal>
        ))}
      </div>

      {/* ── Extra Options Checklist ── */}
      <ScrollReveal>
      <Card className="lift animate-fade-up border border-hairline bg-surface shadow-xs rounded-lg overflow-hidden" style={{ animationDelay: '240ms' }}>
        <CardContent className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <Label className="font-bengali font-semibold text-sm text-ink">
              🍳 Extra Option <span className="text-[11px] font-normal text-ink-muted">(ঐচ্ছিক — প্রয়োজন অনুযায়ী বাছাই করুন)</span>
            </Label>
            {selectedExtras.length > 0 && (
              <span className="text-[11px] text-brand-700 font-medium font-bengali">
                {selectedExtras.length}টি বাছাই করা হয়েছে
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {EXTRA_OPTIONS.map(o => (
              <label
                key={o.value}
                className={`press flex items-center gap-2 min-h-[44px] p-2.5 rounded-md border text-xs cursor-pointer transition-colors duration-200 ${
                  selectedExtras.includes(o.value)
                    ? 'bg-brand-100 border-brand-700 text-brand-700'
                    : 'bg-surface border-hairline text-ink-secondary hover:border-border-strong'
                }`}
              >
                <Checkbox
                  checked={selectedExtras.includes(o.value)}
                  onCheckedChange={(checked) => toggleExtra(o.value, !!checked)}
                  disabled={cutoff}
                  className="rounded-md data-[state=checked]:bg-brand-700 data-[state=checked]:border-brand-700"
                />
                <span className="font-bengali leading-tight">{o.label}</span>
              </label>
            ))}
          </div>
        </CardContent>
      </Card>
      </ScrollReveal>

      {/* Meal History */}
      <ScrollReveal>
      <Card className="lift animate-fade-up border border-hairline bg-surface shadow-xs rounded-lg overflow-hidden" style={{ animationDelay: '320ms' }}>
        <CardHeader className="border-b border-hairline pb-3">
          <div className="flex items-center justify-between gap-2 cursor-pointer" onClick={() => { setShowHistory(!showHistory); if (!showHistory) fetchHistory(); }}>
            <CardTitle className="font-bengali flex items-center gap-2 text-base sm:text-lg text-ink">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sunken text-ink-secondary">
                <History className="h-4 w-4" />
              </div>
              <span>মিল হিস্ট্রি</span>
            </CardTitle>
            <Badge variant="outline" className="font-bengali text-xs border-hairline text-ink-secondary">{showHistory ? 'বন্ধ করুন' : 'দেখুন'}</Badge>
          </div>
          {showHistory && allMonths.length > 0 && (
            <div className="mt-3" onClick={(e) => e.stopPropagation()}>
              <Select value={historyMonthId} onValueChange={(v) => { setHistoryMonthId(v); fetchHistory(v); }}>
                <SelectTrigger className="w-full font-bengali text-sm bg-sunken">
                  <SelectValue placeholder="মাস নির্বাচন করুন" />
                </SelectTrigger>
                <SelectContent>
                  {allMonths.map((m: any) => {
                    const label = m.start_date && m.end_date
                      ? `${format(new Date(m.start_date), 'dd MMM')} — ${format(new Date(m.end_date), 'dd MMM yyyy')}`
                      : `${m.year}-${String(m.month).padStart(2, '0')}`;
                    return (
                      <SelectItem key={m.id} value={m.id} className="font-bengali">
                        {label} {m.is_active ? '(চলতি)' : ''}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
          )}
        </CardHeader>
        {showHistory && (
          <CardContent className="animate-fade-in">
            <div className="rounded-lg border border-hairline overflow-auto bg-surface">
              <Table className="min-w-[560px]">
                <TableHeader className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-sunken">
                  <TableRow>
                    <TableHead className="font-bengali text-xs text-ink-secondary">তারিখ</TableHead>
                    <TableHead className="font-bengali text-xs text-center text-ink-secondary">বার</TableHead>
                    <TableHead className="text-center text-xs"><Sun className="h-3 w-3 mx-auto" /></TableHead>
                    <TableHead className="text-center text-xs"><Moon className="h-3 w-3 mx-auto" /></TableHead>
                    <TableHead className="font-bengali text-xs text-ink-secondary">Extra</TableHead>
                    <TableHead className="font-bengali text-xs text-center text-ink-secondary">মোট</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(() => {
                    const allDates = new Set<string>();
                    historyMeals.forEach(m => allDates.add(m.meal_date));
                    historyExtras.forEach(e => allDates.add(e.meal_date));
                    const range = getMealMonthDateRange(historyStats.mealMonth, new Date());
                    const sortedDates: string[] = [];
                    let cursor = new Date(`${range.start}T00:00:00`);
                    const monthEnd = new Date(`${range.end}T00:00:00`);
                    const today = new Date(new Date().setHours(0, 0, 0, 0));
                    const tomorrow = addDays(today, 1);
                    // For past months (already ended), show full month range.
                    // For current/future months, cap at tomorrow (auto-carry creates tomorrow's row).
                    const effectiveEnd = monthEnd < today ? monthEnd : new Date(Math.min(monthEnd.getTime(), tomorrow.getTime()));
                    while (cursor <= effectiveEnd) {
                      sortedDates.push(format(cursor, 'yyyy-MM-dd'));
                      cursor = addDays(cursor, 1);
                    }
                    if (sortedDates.length === 0) sortedDates.push(...Array.from(allDates).sort());
                    const mealsByDate = new Map(historyMeals.map(m => [m.meal_date, m]));

                    if (sortedDates.length === 0 && allDates.size === 0) {
                      return (
                        <TableRow><TableCell colSpan={6} className="text-center text-ink-muted font-bengali py-4">এই মাসে কোনো মিল নেই</TableCell></TableRow>
                      );
                    }

                    return sortedDates.map(dateStr => {
                      const m = mealsByDate.get(dateStr) || { meal_date: dateStr, lunch: false, dinner: false, lunch_extra_option: '' };
                      const d = new Date(`${dateStr}T00:00:00`);
                      const dayIdx = getDay(d);
                      const isFeast = dayIdx === 1 || dayIdx === 5;
                      const extras = (m.lunch_extra_option || '').split(',').map((s: string) => s.trim()).filter(Boolean);
                      const extraLabels = extras.map((v: string) => extraItemLabel(v));
                      const dayExtras = historyExtras.filter(e => e.meal_date === dateStr);
                      const regCount = (m.lunch ? 1 : 0) + (m.dinner ? 1 : 0);
                      const exCount = dayExtras.reduce((a, e) => a + (Number(e.quantity) || 0) * getExtraMealEquivalent(e), 0);
                      const dayTotal = regCount + exCount;

                      return (
                        <TableRow key={dateStr} className={isFeast ? 'bg-sunken' : ''}>
                          <TableCell className="font-data text-xs tabular py-1.5 text-ink">{format(d, 'dd/MM')}</TableCell>
                          <TableCell className="text-center text-xs py-1.5 font-bengali text-ink-secondary">{DAY_NAMES_BN[dayIdx]}</TableCell>
                          <TableCell className="text-center py-1.5">
                            {m.lunch ? <span className="text-brand-700 font-bold">✓</span> : <span className="text-ink-muted">—</span>}
                          </TableCell>
                          <TableCell className="text-center py-1.5">
                            {m.dinner ? <span className="text-brand-700 font-bold">✓</span> : <span className="text-ink-muted">—</span>}
                          </TableCell>
                          <TableCell className="text-xs py-1.5">
                            {extraLabels.length > 0 && (
                              <div className="font-bengali text-[10px] text-ink-muted">{extraLabels.join(', ')}</div>
                            )}
                            {dayExtras.map(de => {
                              const equiv = getExtraMealEquivalent(de);
                              const qty = Number(de.quantity) || 0;
                              return (
                                <Badge key={dateStr + de.meal_type} variant="secondary" className="text-[10px] mr-1 mt-0.5">
                                  {de.meal_type === 'lunch' ? 'L' : 'D'}+{qty}{equiv !== 1 ? `×${equiv}` : ''}={qty * equiv}
                                </Badge>
                              );
                            })}
                          </TableCell>
                          <TableCell className="text-center py-1.5">
                            <Badge variant="outline" className="border-hairline font-data text-[10px] font-bold tabular text-ink">{dayTotal}</Badge>
                          </TableCell>
                        </TableRow>
                      );
                    });
                  })()}
                </TableBody>
              </Table>
            </div>
            {/* Month Total Summary */}
            {(() => {
              const regTotal = historyMeals.reduce((a, m) => a + (m.lunch ? 1 : 0) + (m.dinner ? 1 : 0), 0);
              const exTotal = historyExtras.reduce((a, e) => a + (Number(e.quantity) || 0) * getExtraMealEquivalent(e), 0);
              let grand = regTotal + exTotal;
              if (historyStats.mealCountOverride !== null) grand = historyStats.mealCountOverride;
              const effective = historyStats.minMeals > 0 && grand < historyStats.minMeals ? historyStats.minMeals : grand;
              const rate = historyStats.rate;
              const cost = effective * rate + historyStats.extraCharge;
              const carry = historyStats.carryForward;
              const paid = historyStats.paid;
              const due = cost + carry - paid;
              return (
                <div className="mt-3 space-y-2">
                  <div className="p-3 rounded-lg border border-hairline bg-sunken grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                    <div><p className="text-[10px] text-ink-muted font-bengali">রেগুলার মিল</p><p className="font-bold font-data tabular text-brand-700">{regTotal}</p></div>
                    <div><p className="text-[10px] text-ink-muted font-bengali">এক্সট্রা মিল</p><p className="font-bold font-data tabular text-ink">{exTotal}</p></div>
                    <div><p className="text-[10px] text-ink-muted font-bengali">মোট মিল</p><p className="font-bold font-data tabular text-lg text-brand-700">{effective}{historyStats.mealCountOverride !== null && <span className="text-[9px] text-ink-muted ml-1">(এডমিন)</span>}</p></div>
                    <div><p className="text-[10px] text-ink-muted font-bengali">মিল রেট</p><p className="font-bold font-data tabular text-ink">৳{rate.toFixed(2)}</p></div>
                  </div>
                  <div className="p-3 rounded-lg border border-hairline bg-surface grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                    <div><p className="text-[10px] text-ink-muted font-bengali">মোট খরচ{historyStats.extraCharge > 0 && <span className="text-[9px] text-ink-muted"> (+৳{historyStats.extraCharge})</span>}</p><p className="font-bold font-data tabular text-danger">৳{cost.toFixed(0)}</p></div>
                    <div><p className="text-[10px] text-ink-muted font-bengali">{carry > 0 ? 'আগের বকেয়া' : carry < 0 ? 'আগের অতিরিক্ত' : 'আগের ব্যালেন্স'}</p><p className={`font-bold font-data tabular ${carry > 0 ? 'text-danger' : 'text-brand-700'}`}>৳{Math.abs(carry).toFixed(0)}</p></div>
                    <div><p className="text-[10px] text-ink-muted font-bengali">জমা দিয়েছি</p><p className="font-bold font-data tabular text-brand-700">৳{paid.toFixed(0)}</p></div>
                    <div><p className="text-[10px] text-ink-muted font-bengali">{due > 0 ? 'বকেয়া' : 'পাবে'}</p><p className={`font-bold font-data tabular text-lg ${due > 0 ? 'text-danger' : 'text-brand-700'}`}>৳{Math.abs(due).toFixed(0)}</p></div>
                  </div>
                </div>
              );
            })()}
          </CardContent>
        )}
      </Card>
      </ScrollReveal>

      {/* Extra Item Selection Dialog */}
      <Dialog open={showExtraItemDialog} onOpenChange={(open) => { setShowExtraItemDialog(open); if (!open) setEditingExtraMealId(null); }}>
        <DialogContent className="max-w-sm border-hairline rounded-[20px] shadow-md">
          <DialogHeader>
            <DialogTitle className="font-bengali text-ink">🍳 {editingExtraMealId ? 'এক্সট্রা মিল এডিট' : 'এক্সট্রা মিলের আইটেম বাছুন'}</DialogTitle>
            <DialogDescription className="font-bengali text-xs text-ink-muted">
              এক্সট্রা {extraMealType === 'lunch' ? 'লাঞ্চ' : 'ডিনার'} × {extraQuantity} serving — গরু / খাসি / মুরগি বাছুন; না বাছলে গরু (default)
            </DialogDescription>
          </DialogHeader>
          {editingExtraMealId && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="font-bengali text-xs text-ink-secondary">ধরন</Label>
                <Select value={extraMealType} onValueChange={setExtraMealType}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="lunch">লাঞ্চ</SelectItem>
                    <SelectItem value="dinner">ডিনার</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="font-bengali text-xs text-ink-secondary">কয়টি</Label>
                <Input type="number" min="1" max="10" value={extraQuantity} onChange={e => setExtraQuantity(e.target.value)} className="h-8 text-xs" />
              </div>
            </div>
          )}
          {/* Main extra items: গরু / খাসি / গরু-খাসির পরিবর্তে মুরগি — nothing pre-selected */}
          <div className="space-y-2">
            <p className="font-bengali text-xs font-bold text-ink-secondary">🍖 মূল আইটেম বাছুন (না বাছলে গরু)</p>
            {EXTRA_OPTIONS.filter(o => o.group === 'meat').map(o => {
              const count = pendingExtraOption.filter(v => v === o.value).length;
              return (
                <div key={o.value} className={`press flex items-center justify-between gap-2 p-3 rounded-xl border-2 ${count > 0 ? 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300' : 'border-rose-400/40 bg-gradient-to-r from-rose-500/5 to-amber-500/5 hover:border-rose-400'}`}>
                  <span className="font-bengali text-base font-bold">🍖 {o.label}</span>
                  <div className="flex items-center gap-2">
                    <Button type="button" size="icon" variant="outline" className="h-11 w-11 rounded-full" onClick={() => decExtraItem(o.value)} disabled={count === 0}>−</Button>
                    <span className="w-6 text-center font-bold font-data tabular text-sm">{count}</span>
                    <Button type="button" size="icon" variant="outline" className="h-11 w-11 rounded-full" onClick={() => incExtraItem(o.value)}>+</Button>
                  </div>
                </div>
              );
            })}
            <p className="font-bengali text-[11px] text-ink-muted pt-1">অন্যান্য (ডিম)</p>
            {EXTRA_OPTIONS.filter(o => o.group !== 'meat').map(o => {
              const count = pendingExtraOption.filter(v => v === o.value).length;
              return (
                <div key={o.value} className={`press flex items-center justify-between gap-2 p-2 rounded-lg border ${count > 0 ? 'border-brand-700 bg-brand-100 text-brand-700' : 'border-hairline hover:border-border-strong hover:bg-sunken'}`}>
                  <span className="font-bengali text-xs text-ink-secondary">🍳 {o.label}</span>
                  <div className="flex items-center gap-2">
                    <Button type="button" size="icon" variant="outline" className="h-9 w-9 rounded-full" onClick={() => decExtraItem(o.value)} disabled={count === 0}>−</Button>
                    <span className="w-5 text-center font-bold font-data tabular text-xs">{count}</span>
                    <Button type="button" size="icon" variant="outline" className="h-9 w-9 rounded-full" onClick={() => incExtraItem(o.value)}>+</Button>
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
              onClick={() => { const t = makeCustomToken(customExtraText); if (t) { incExtraItem(t); setCustomExtraText(''); } }}>
              Custom যোগ
            </Button>
          </div>
          {(() => {
            const qty = parseInt(extraQuantity) || 0;
            const sel = pendingExtraOption.length;
            return (
              <div className="text-xs font-bengali p-2 rounded-md border bg-brand-50 border-brand-700/30 text-brand-700">
                নির্বাচিত: {sel}টি / {qty}টি{sel < qty ? ` — বাকি ${qty - sel}টি গরু (default)` : ' ✓'}
              </div>
            );
          })()}
          {pendingExtraOption.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {Array.from(new Set(pendingExtraOption)).map(v => {
                const count = pendingExtraOption.filter(x => x === v).length;
                return <Badge key={v} className="font-bengali text-xs bg-brand-100 text-brand-700 border-brand-700/30">{extraItemLabel(v)} × {count}</Badge>;
              })}
            </div>
          )}
          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="flex-1 font-bengali" onClick={() => { setShowExtraItemDialog(false); setEditingExtraMealId(null); }}>বাতিল</Button>
            <Button className="flex-1 font-bengali" onClick={confirmAddExtraMeal}>
              <Check className="h-4 w-4 mr-1" /> {editingExtraMealId ? 'আপডেট' : 'নিশ্চিত'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Mobile quick-action bar (phones only) ── */}
      <div className="animate-slide-up fixed inset-x-0 bottom-0 z-40 md:hidden rounded-t-[20px] border-t border-hairline bg-surface/95 backdrop-blur-md shadow-md">
        <div className="grid grid-cols-2 gap-2 px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
          <button
            type="button"
            onClick={() => handleMealRowToggle('lunch')}
            disabled={cutoff}
            aria-pressed={todayMeal?.lunch || false}
            className={`press flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-xl font-bengali transition-colors duration-200 disabled:opacity-50 ${
              todayMeal?.lunch
                ? 'bg-brand-700 text-primary-foreground'
                : 'bg-sunken text-ink-secondary'
            }`}
          >
            <Sun className="h-5 w-5" />
            <span className="text-sm font-semibold leading-none">লাঞ্চ — {todayMeal?.lunch ? 'চালু' : 'বন্ধ'}</span>
          </button>
          <button
            type="button"
            onClick={() => handleMealRowToggle('dinner')}
            disabled={cutoff}
            aria-pressed={todayMeal?.dinner || false}
            className={`press flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-xl font-bengali transition-colors duration-200 disabled:opacity-50 ${
              todayMeal?.dinner
                ? 'bg-brand-700 text-primary-foreground'
                : 'bg-sunken text-ink-secondary'
            }`}
          >
            <Moon className="h-5 w-5" />
            <span className="text-sm font-semibold leading-none">ডিনার — {todayMeal?.dinner ? 'চালু' : 'বন্ধ'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
