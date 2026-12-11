import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area';
import MealOverview from './manager/MealOverview';
import MemberManagement from './manager/MemberManagement';
import PaymentManagement from './manager/PaymentManagement';
import BillingManagement from './manager/BillingManagement';
import MonthSettings from './manager/MonthSettings';
import ExcelExport from './manager/ExcelExport';
import ExtraMealManager from './manager/ExtraMealManager';
import AutoCarryControl from './manager/AutoCarryControl';
import SpecialDayItemManager from './manager/SpecialDayItemManager';
import FeastDayManager from './manager/FeastDayManager';
import { LayoutDashboard, Users, CreditCard, Settings, FileSpreadsheet, Plus, Calculator, RefreshCw, Star, Flame, Utensils, CalendarDays } from 'lucide-react';
import { playClickSound } from '@/lib/sounds';
import { format, addDays } from 'date-fns';

// Campus photos for the admin hero crossfade (25s cycle, reuses the
// .smc-slide-1..5 keyframes from index.css). smc_main / smc_evening /
// smc_dining are byte-identical copies of smc_1 / smc_2 / smc_3, so the
// five distinct gallery photos are used here.
const HERO_PHOTOS = ['/smc_1.jpg', '/smc_2.jpg', '/smc_3.jpg', '/smc_4.jpg', '/smc_5.jpg'];

import { useAuth } from '@/hooks/useAuth';

const tabs = [
  { value: 'overview', label: 'সারসংক্ষেপ', icon: LayoutDashboard },
  { value: 'members', label: 'সদস্য', icon: Users },
  { value: 'extra', label: 'Extra মিল', icon: Plus },
  { value: 'feast', label: 'Feast Day', icon: Flame },
  { value: 'billing', label: 'হিসাব', icon: Calculator },
  { value: 'payments', label: 'পেমেন্ট', icon: CreditCard },
  { value: 'export', label: 'এক্সেল', icon: FileSpreadsheet },
  { value: 'settings', label: 'সেটিংস', icon: Settings },
  { value: 'special', label: 'বিশেষ দিন', icon: Star },
  { value: 'carry', label: 'Auto Carry', icon: RefreshCw },
];

export default function ManagerDashboard() {
  const { isManager, isAdmin, isHistoricalManager } = useAuth();
  const isOnlyHistoricalManager = isHistoricalManager && !isManager && !isAdmin;

  // Today's summary, reported up by MealOverview (same query, no new fetch).
  const [overviewStats, setOverviewStats] = useState({ totalLunch: 0, totalDinner: 0, totalMembers: 0, monthTotalMeals: 0 });
  const todayTotalMeals = overviewStats.totalLunch + overviewStats.totalDinner;

  const allowedTabs = tabs.filter(tab => {
    if (isOnlyHistoricalManager) {
      return ['billing', 'payments', 'export', 'settings'].includes(tab.value);
    }
    return true;
  });

  const defaultTab = isOnlyHistoricalManager ? 'billing' : 'overview';

  return (
    <div className="relative space-y-6">
      {/* Faint campus backdrop — dining hall photo at very low opacity,
          blurred, behind the solid content cards. Readability first. */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl" aria-hidden="true">
        <img
          src="/dining.png"
          alt=""
          className="h-full w-full object-cover opacity-[0.05] dark:opacity-[0.07] blur-[2px]"
        />
      </div>

      {/* ── Dynamic admin hero: campus photo crossfade + dark overlay ── */}
      <section className="relative overflow-hidden rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
        {/* Crossfading campus photos (25s cycle) with slow ken-burns zoom */}
        <div className="absolute inset-0 hero-kenburns" aria-hidden="true">
          {HERO_PHOTOS.map((src, i) => (
            <div
              key={src}
              className={`absolute inset-0 bg-cover bg-center smc-slide-${i + 1}`}
              style={{ backgroundImage: `url(${src})` }}
            />
          ))}
        </div>
        {/* Dark gradient overlay so the text stays readable in both themes */}
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/85 via-slate-950/65 to-slate-950/35" aria-hidden="true" />

        <div className="relative p-5 sm:p-6 text-white">
          <p className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-emerald-300 font-bengali">
            <CalendarDays className="h-3.5 w-3.5" />
            অ্যাডমিন প্যানেল • আগামীকাল {format(addDays(new Date(), 1), 'dd MMMM yyyy')}
          </p>
          <h2 className="mt-1.5 text-lg sm:text-2xl font-bold font-bengali leading-snug">
            আজকের মিল সারসংক্ষেপ
          </h2>
          <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3">
            <div className="rounded-xl bg-white/10 backdrop-blur-sm border border-white/15 px-3 py-2.5">
              <p className="flex items-center gap-1 text-[11px] text-white/70 font-bengali">
                <Utensils className="h-3.5 w-3.5" /> আজকের মিল
              </p>
              <p className="mt-0.5 text-xl sm:text-2xl font-bold font-mono leading-none">
                {todayTotalMeals}
                <span className="ml-1 text-[11px] font-normal text-white/60 font-bengali">({overviewStats.totalLunch} লাঞ্চ + {overviewStats.totalDinner} ডিনার)</span>
              </p>
            </div>
            <div className="rounded-xl bg-white/10 backdrop-blur-sm border border-white/15 px-3 py-2.5">
              <p className="flex items-center gap-1 text-[11px] text-white/70 font-bengali">
                <Utensils className="h-3.5 w-3.5" /> এই মাসে মোট
              </p>
              <p className="mt-0.5 text-xl sm:text-2xl font-bold font-mono leading-none">{overviewStats.monthTotalMeals}</p>
            </div>
            <div className="rounded-xl bg-white/10 backdrop-blur-sm border border-white/15 px-3 py-2.5">
              <p className="flex items-center gap-1 text-[11px] text-white/70 font-bengali">
                <Users className="h-3.5 w-3.5" /> সক্রিয় সদস্য
              </p>
              <p className="mt-0.5 text-xl sm:text-2xl font-bold font-mono leading-none">{overviewStats.totalMembers}</p>
            </div>
          </div>
        </div>
      </section>

    <Tabs defaultValue={defaultTab} onValueChange={() => playClickSound()} className="relative space-y-6 animate-fade-in">
      <ScrollArea className="w-full pb-2">
        <TabsList className="inline-flex w-max gap-1.5 bg-muted/40 border border-border/40 backdrop-blur-md rounded-2xl p-1.5 shadow-md">
          {allowedTabs.map((tab, i) => (
            <TabsTrigger
              key={tab.value}
              value={tab.value}
              className="font-bengali gap-2 rounded-xl whitespace-nowrap transition-all duration-300 min-h-[44px] data-[state=active]:bg-gradient-to-r data-[state=active]:from-primary data-[state=active]:to-info data-[state=active]:text-primary-foreground data-[state=active]:shadow-md data-[state=active]:shadow-primary/20 data-[state=active]:ring-2 data-[state=active]:ring-primary/40 hover:text-foreground text-xs sm:text-sm px-3.5 py-2 hover:bg-background/40"
              style={{ animationDelay: `${i * 0.04}s` }}
            >
              <tab.icon className="h-4 w-4 shrink-0" /> {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <ScrollBar orientation="horizontal" className="h-1" />
      </ScrollArea>

      {allowedTabs.some(t => t.value === 'overview') && (
        <TabsContent value="overview" className="animate-fade-in-up"><MealOverview onStatsChange={setOverviewStats} /></TabsContent>
      )}
      {allowedTabs.some(t => t.value === 'members') && (
        <TabsContent value="members" className="animate-fade-in-up"><MemberManagement /></TabsContent>
      )}
      {allowedTabs.some(t => t.value === 'extra') && (
        <TabsContent value="extra" className="animate-fade-in-up"><ExtraMealManager /></TabsContent>
      )}
      {allowedTabs.some(t => t.value === 'feast') && (
        <TabsContent value="feast" className="animate-fade-in-up"><FeastDayManager /></TabsContent>
      )}
      {allowedTabs.some(t => t.value === 'billing') && (
        <TabsContent value="billing" className="animate-fade-in-up"><BillingManagement /></TabsContent>
      )}
      {allowedTabs.some(t => t.value === 'payments') && (
        <TabsContent value="payments" className="animate-fade-in-up"><PaymentManagement /></TabsContent>
      )}
      {allowedTabs.some(t => t.value === 'export') && (
        <TabsContent value="export" className="animate-fade-in-up"><ExcelExport /></TabsContent>
      )}
      {allowedTabs.some(t => t.value === 'settings') && (
        <TabsContent value="settings" className="animate-fade-in-up"><MonthSettings /></TabsContent>
      )}
      {allowedTabs.some(t => t.value === 'special') && (
        <TabsContent value="special" className="animate-fade-in-up"><SpecialDayItemManager /></TabsContent>
      )}
      {allowedTabs.some(t => t.value === 'carry') && (
        <TabsContent value="carry" className="animate-fade-in-up"><AutoCarryControl /></TabsContent>
      )}
    </Tabs>
    </div>
  );
}
