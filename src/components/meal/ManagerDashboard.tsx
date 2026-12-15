import { useCallback, useEffect, useRef, useState } from 'react';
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
import ScrollReveal from '@/components/ScrollReveal';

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

  // Tab strip (below md): track whether more tabs are hidden on each
  // side so we can show an obvious fade + chevron button. A mask alone
  // was near-invisible over the transparent chips (QA: "Auto Carry"
  // looked like it simply did not exist).
  const tabStripRef = useRef<HTMLDivElement>(null);
  const [tabEdges, setTabEdges] = useState({ left: false, right: false });

  const tabViewport = useCallback(
    () =>
      tabStripRef.current?.querySelector<HTMLElement>(
        '[data-radix-scroll-area-viewport]',
      ) ?? null,
    [],
  );

  const updateTabEdges = useCallback(() => {
    const vp = tabViewport();
    if (!vp) return;
    const max = vp.scrollWidth - vp.clientWidth;
    const next = { left: vp.scrollLeft > 4, right: vp.scrollLeft < max - 4 };
    setTabEdges(prev =>
      prev.left === next.left && prev.right === next.right ? prev : next,
    );
  }, [tabViewport]);

  useEffect(() => {
    const vp = tabViewport();
    if (!vp) return;
    updateTabEdges();
    vp.addEventListener('scroll', updateTabEdges, { passive: true });
    const ro = new ResizeObserver(updateTabEdges);
    ro.observe(vp);
    if (vp.firstElementChild) ro.observe(vp.firstElementChild);
    window.addEventListener('resize', updateTabEdges);
    return () => {
      vp.removeEventListener('scroll', updateTabEdges);
      ro.disconnect();
      window.removeEventListener('resize', updateTabEdges);
    };
  }, [tabViewport, updateTabEdges, allowedTabs.length]);

  const scrollTabs = (dir: 1 | -1) => {
    const vp = tabViewport();
    if (!vp) return;
    vp.scrollBy({
      left: dir * Math.max(220, vp.clientWidth * 0.6),
      behavior: 'smooth',
    });
  };

  // Fade only the side(s) that actually hide more tabs, and fade
  // wider (56px) so it reads at a glance.
  const tabMask = `linear-gradient(to right, ${
    tabEdges.left ? 'transparent, #000 56px' : '#000, #000 56px'
  }, ${tabEdges.right ? '#000 calc(100% - 56px), transparent' : '#000 calc(100% - 56px), #000'})`;

  return (
    <div className="flex items-start gap-6">
      {/* ── Sidebar: 64px icon rail from md (768px) — beats the
          overflowing tab strip at tablet widths (content still gets
          ~630px at 768px); 240px + collapsible from lg (1024px). ── */}
      <aside
        className={`glass-card animate-fade-up sticky top-4 hidden max-h-[calc(100vh-2rem)] w-16 shrink-0 flex-col overflow-y-auto rounded-xl border border-hairline px-2 py-3 md:flex ${sidebarCollapsed ? 'lg:w-16 lg:px-2' : 'lg:w-60 lg:px-3'}`}
      >
        <button
          type="button"
          onClick={() => setSidebarCollapsed(v => !v)}
          className="mb-2 hidden h-10 w-full items-center gap-2 rounded-lg px-2 text-xs font-semibold text-ink-secondary transition-colors hover:bg-sunken lg:flex"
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
                <p className="hidden px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted lg:block">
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
                      className={`press flex h-10 w-full items-center justify-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors ${sidebarCollapsed ? '' : 'lg:justify-start'} ${isActive ? 'bg-gradient-to-r from-blue-600 via-sky-600 to-cyan-500 text-white shadow-[0_6px_16px_-6px_rgba(37,99,235,0.55)]' : 'text-ink-secondary hover:bg-sunken hover:text-ink'}`}
                    >
                      <tab.icon className="h-4 w-4 shrink-0" />
                      {!sidebarCollapsed && <span className="hidden truncate font-bengali lg:inline">{tab.label}</span>}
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
        <ScrollReveal>
        <section className="animate-fade-up relative overflow-hidden rounded-xl border border-hairline shadow-xs">
          <div className="absolute inset-0 hero-kenburns" aria-hidden="true">
            <div
              className="absolute inset-0 bg-cover bg-center"
              style={{ backgroundImage: 'url(/smc_2.jpg)' }}
            />
          </div>
          {/* Left-to-right dark scrim so the text stays readable */}
          <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/45 to-black/10" aria-hidden="true" />

          <div className="hero-content-parallax relative p-5 sm:p-6 text-white">
            <p className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-white/80 font-bengali">
              <CalendarDays className="h-3.5 w-3.5" />
              অ্যাডমিন প্যানেল • আগামীকাল {format(addDays(new Date(), 1), 'dd MMMM yyyy')}
            </p>
            <h2 className="mt-1.5 text-[22px] font-bold font-bengali leading-snug">
              আজকের মিল সারসংক্ষেপ
            </h2>
          </div>
        </section>
        </ScrollReveal>

        {/* No ScrollReveal around the whole Tabs block: it is taller
            than the viewport, so it revealed once, imperceptibly, and
            the sections inside never animated. Panels keep their own
            animate-fade-in + inner ScrollReveals. */}
        <Tabs value={activeTab} onValueChange={selectTab} className="relative space-y-6">
          {/* Phone: segmented horizontal chip strip with an obvious
              scroll hint — edge fade + gradient + chevron button on
              whichever side hides more tabs. */}
          <div ref={tabStripRef} className="relative md:hidden">
          <ScrollArea
            className="w-full pb-2 scroll-smooth"
            style={{ WebkitMaskImage: tabMask, maskImage: tabMask }}
          >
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
            <ScrollBar orientation="horizontal" className="h-1.5 [&>div]:bg-sky-500/70" />
          </ScrollArea>
          {tabEdges.left && (
            <>
              <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-canvas/95 via-canvas/70 to-transparent" />
              <button
                type="button"
                onClick={() => scrollTabs(-1)}
                aria-label="আগের ট্যাবগুলো দেখুন"
                className="press absolute left-1 top-[22px] z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-sky-500 text-white shadow-[0_6px_16px_-4px_rgba(37,99,235,0.7)] ring-2 ring-white/40 dark:ring-white/20"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            </>
          )}
          {tabEdges.right && (
            <>
              <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-canvas/95 via-canvas/70 to-transparent" />
              <button
                type="button"
                onClick={() => scrollTabs(1)}
                aria-label="আরও ট্যাব দেখুন"
                className="press absolute right-1 top-[22px] z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-sky-500 text-white shadow-[0_6px_16px_-4px_rgba(37,99,235,0.7)] ring-2 ring-white/40 dark:ring-white/20"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}
          </div>

          {allowedTabs.some(t => t.value === 'overview') && (
            <TabsContent className="animate-fade-in" value="overview"><MealOverview /></TabsContent>
          )}
          {allowedTabs.some(t => t.value === 'members') && (
            <TabsContent className="animate-fade-in" value="members"><MemberManagement /></TabsContent>
          )}
          {allowedTabs.some(t => t.value === 'extra') && (
            <TabsContent className="animate-fade-in" value="extra"><ExtraMealManager /></TabsContent>
          )}
          {allowedTabs.some(t => t.value === 'feast') && (
            <TabsContent className="animate-fade-in" value="feast"><FeastDayManager /></TabsContent>
          )}
          {allowedTabs.some(t => t.value === 'billing') && (
            <TabsContent className="animate-fade-in" value="billing"><BillingManagement /></TabsContent>
          )}
          {allowedTabs.some(t => t.value === 'payments') && (
            <TabsContent className="animate-fade-in" value="payments"><PaymentManagement /></TabsContent>
          )}
          {allowedTabs.some(t => t.value === 'export') && (
            <TabsContent className="animate-fade-in" value="export"><ExcelExport /></TabsContent>
          )}
          {allowedTabs.some(t => t.value === 'settings') && (
            <TabsContent className="animate-fade-in" value="settings"><MonthSettings /></TabsContent>
          )}
          {allowedTabs.some(t => t.value === 'special') && (
            <TabsContent className="animate-fade-in" value="special"><SpecialDayItemManager /></TabsContent>
          )}
          {allowedTabs.some(t => t.value === 'carry') && (
            <TabsContent className="animate-fade-in" value="carry"><AutoCarryControl /></TabsContent>
          )}
        </Tabs>
      </div>
    </div>
  );
}
