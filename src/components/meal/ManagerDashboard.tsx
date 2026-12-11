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
import { LayoutDashboard, Users, CreditCard, Settings, FileSpreadsheet, Plus, Calculator, RefreshCw, Star, Flame, CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { playClickSound } from '@/lib/sounds';
import { format, addDays } from 'date-fns';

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

// Sidebar groups (Vercel pattern) — same tab values as the mobile strip.
const navSections = [
  { label: 'Overview', items: ['overview'] },
  { label: 'Members', items: ['members'] },
  { label: 'Meals', items: ['extra', 'feast', 'special'] },
  { label: 'Money', items: ['billing', 'payments', 'export'] },
  { label: 'Settings', items: ['settings', 'carry'] },
];

export default function ManagerDashboard() {
  const { isManager, isAdmin, isHistoricalManager } = useAuth();
  const isOnlyHistoricalManager = isHistoricalManager && !isManager && !isAdmin;

  // Today's summary, reported up by MealOverview (same query, no new fetch).
  const [overviewStats, setOverviewStats] = useState({ totalLunch: 0, totalDinner: 0, totalMembers: 0, monthTotalMeals: 0 });
  const todayTotalMeals = overviewStats.totalLunch + overviewStats.totalDinner;

  // Past managers get the overview tab too, so they can toggle meals
  // (সারসংক্ষেপ) for their own months. MealOverview itself enforces
  // month-scoped edit rights — other months are out of scope there.
  const allowedTabs = tabs.filter(tab => {
    if (isOnlyHistoricalManager) {
      return ['overview', 'billing', 'payments', 'export', 'settings'].includes(tab.value);
    }
    return true;
  });

  const defaultTab = 'overview';
  const [activeTab, setActiveTab] = useState(defaultTab);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const selectTab = (value: string) => {
    setActiveTab(value);
    playClickSound();
  };

  const heroStats = [
    { label: 'আজকের মিল', value: todayTotalMeals, delta: `${overviewStats.totalLunch} লাঞ্চ + ${overviewStats.totalDinner} ডিনার` },
    { label: 'এই মাসে মোট মিল', value: overviewStats.monthTotalMeals, delta: 'নিয়মিত + এক্সট্রা মিল' },
    { label: 'সক্রিয় সদস্য', value: overviewStats.totalMembers, delta: 'সক্রিয় প্রোফাইল' },
  ];

  return (
    <div className="flex items-start gap-6">
      {/* ── Desktop sidebar (≥1024px): 240px, collapsible to a 64px icon rail ── */}
      <aside
        className={`sticky top-4 hidden max-h-[calc(100vh-2rem)] shrink-0 flex-col overflow-y-auto rounded-xl border border-hairline bg-surface py-3 lg:flex ${sidebarCollapsed ? 'w-16 px-2' : 'w-60 px-3'}`}
      >
        <button
          type="button"
          onClick={() => setSidebarCollapsed(v => !v)}
          className="mb-2 flex h-10 w-full items-center gap-2 rounded-lg px-2 text-xs font-semibold text-ink-secondary transition-colors hover:bg-sunken"
          aria-label={sidebarCollapsed ? 'সাইডবার বড় করুন' : 'সাইডবার ছোট করুন'}
        >
          {sidebarCollapsed ? <ChevronRight className="h-4 w-4 shrink-0" /> : <><ChevronLeft className="h-4 w-4 shrink-0" /><span className="font-bengali">অ্যাডমিন প্যানেল</span></>}
        </button>
        {navSections.map(section => {
          const sectionTabs = section.items
            .map(value => allowedTabs.find(t => t.value === value))
            .filter((t): t is (typeof tabs)[number] => Boolean(t));
          if (sectionTabs.length === 0) return null;
          return (
            <div key={section.label} className="mt-3 first:mt-0">
              {!sidebarCollapsed && (
                <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  {section.label}
                </p>
              )}
              <div className="space-y-0.5">
                {sectionTabs.map(tab => {
                  const isActive = activeTab === tab.value;
                  return (
                    <button
                      key={tab.value}
                      type="button"
                      onClick={() => selectTab(tab.value)}
                      title={tab.label}
                      aria-current={isActive ? 'page' : undefined}
                      className={`press flex h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors ${isActive ? 'bg-brand-700 text-primary-foreground' : 'text-ink-secondary hover:bg-sunken hover:text-ink'}`}
                    >
                      <tab.icon className="h-4 w-4 shrink-0" />
                      {!sidebarCollapsed && <span className="truncate font-bengali">{tab.label}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </aside>

      <div className="min-w-0 flex-1 space-y-6">
        {/* ── Admin hero: single dining-hall photo, left-to-right dark scrim ── */}
        <section className="relative overflow-hidden rounded-xl border border-hairline shadow-xs">
          <div className="absolute inset-0 hero-kenburns" aria-hidden="true">
            <div
              className="absolute inset-0 bg-cover bg-center"
              style={{ backgroundImage: 'url(/smc_2.jpg)' }}
            />
          </div>
          {/* Left-to-right dark scrim so the text stays readable */}
          <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/45 to-black/10" aria-hidden="true" />

          <div className="relative p-5 sm:p-6 text-white">
            <p className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-white/80 font-bengali">
              <CalendarDays className="h-3.5 w-3.5" />
              অ্যাডমিন প্যানেল • আগামীকাল {format(addDays(new Date(), 1), 'dd MMMM yyyy')}
            </p>
            <h2 className="mt-1.5 text-[22px] font-bold font-bengali leading-snug">
              আজকের মিল সারসংক্ষেপ
            </h2>
          </div>
        </section>

        {/* ── Bento stat strip on the paper canvas (below the hero) ── */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {heroStats.map(stat => (
            <div key={stat.label} className="rounded-xl border border-hairline bg-surface px-3 py-3 sm:px-4 sm:py-4">
              <p className="text-2xl font-bold leading-none tabular sm:text-3xl">{stat.value}</p>
              <p className="mt-1.5 text-xs font-medium text-ink-secondary font-bengali sm:text-[13px]">{stat.label}</p>
              <p className="mt-0.5 truncate text-[11px] text-ink-muted font-bengali">{stat.delta}</p>
            </div>
          ))}
        </div>

        <Tabs value={activeTab} onValueChange={selectTab} className="relative space-y-6">
          {/* Mobile: segmented horizontal chip strip */}
          <ScrollArea className="w-full pb-2 lg:hidden">
            <TabsList className="inline-flex w-max gap-2 bg-transparent p-0 shadow-none">
              {allowedTabs.map(tab => (
                <TabsTrigger
                  key={tab.value}
                  value={tab.value}
                  className="font-bengali gap-2 rounded-full whitespace-nowrap min-h-[44px] px-4 py-2 text-xs sm:text-sm text-ink-secondary transition-colors hover:bg-sunken data-[state=active]:bg-brand-700 data-[state=active]:text-primary-foreground"
                >
                  <tab.icon className="h-4 w-4 shrink-0" /> {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>
            <ScrollBar orientation="horizontal" className="h-1" />
          </ScrollArea>

          {allowedTabs.some(t => t.value === 'overview') && (
            <TabsContent value="overview"><MealOverview onStatsChange={setOverviewStats} /></TabsContent>
          )}
          {allowedTabs.some(t => t.value === 'members') && (
            <TabsContent value="members"><MemberManagement /></TabsContent>
          )}
          {allowedTabs.some(t => t.value === 'extra') && (
            <TabsContent value="extra"><ExtraMealManager /></TabsContent>
          )}
          {allowedTabs.some(t => t.value === 'feast') && (
            <TabsContent value="feast"><FeastDayManager /></TabsContent>
          )}
          {allowedTabs.some(t => t.value === 'billing') && (
            <TabsContent value="billing"><BillingManagement /></TabsContent>
          )}
          {allowedTabs.some(t => t.value === 'payments') && (
            <TabsContent value="payments"><PaymentManagement /></TabsContent>
          )}
          {allowedTabs.some(t => t.value === 'export') && (
            <TabsContent value="export"><ExcelExport /></TabsContent>
          )}
          {allowedTabs.some(t => t.value === 'settings') && (
            <TabsContent value="settings"><MonthSettings /></TabsContent>
          )}
          {allowedTabs.some(t => t.value === 'special') && (
            <TabsContent value="special"><SpecialDayItemManager /></TabsContent>
          )}
          {allowedTabs.some(t => t.value === 'carry') && (
            <TabsContent value="carry"><AutoCarryControl /></TabsContent>
          )}
        </Tabs>
      </div>
    </div>
  );
}
