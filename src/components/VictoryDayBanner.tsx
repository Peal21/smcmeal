import { useState } from 'react';
import { X } from 'lucide-react';

/**
 * VictoryDayBanner — মহান বিজয় দিবস (16 December) red-green dynamic
 * banner. Date-gated in Asia/Dhaka time: visible 15–16 Dec 2026,
 * auto-hides after 16 Dec ends, so it never lingers. Compact and
 * dismissible (per browser session) so meal toggles/tap targets are
 * never blocked. Animated gradient + shine sweep + pulsing flag in
 * alex's dynamic taste; reduced-motion neutralises it via index.css.
 */
function isVictoryWindow(): boolean {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    // en-CA gives YYYY-MM-DD
    return parts >= '2026-12-15' && parts <= '2026-12-16';
  } catch {
    return false;
  }
}

export default function VictoryDayBanner() {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem('victory-banner-2026-dismissed') === '1';
    } catch {
      return false;
    }
  });

  if (dismissed || !isVictoryWindow()) return null;

  const dismiss = () => {
    try {
      sessionStorage.setItem('victory-banner-2026-dismissed', '1');
    } catch {
      /* private mode — state-only dismiss still works */
    }
    setDismissed(true);
  };

  return (
    <div
      role="banner"
      aria-label="মহান বিজয় দিবসের শুভেচ্ছা"
      className="victory-banner relative z-[60] overflow-hidden font-bengali text-white"
    >
      <div className="relative mx-auto flex max-w-6xl items-center justify-center gap-2 px-10 py-2 text-center sm:gap-3 sm:py-2.5">
        <span className="victory-flag text-lg leading-none sm:text-xl" aria-hidden="true">
          🇧🇩
        </span>
        <p className="text-[13px] font-bold leading-snug drop-shadow-[0_1px_6px_rgba(0,0,0,0.45)] sm:text-base">
          মহান বিজয় দিবসের শুভেচ্ছা
          <span className="mx-1.5 opacity-70" aria-hidden="true">•</span>
          <span className="font-semibold">১৬ ডিসেম্বর</span>
          <span className="mt-0.5 block text-[11px] font-medium text-white/85 sm:mt-0 sm:inline sm:text-[13px]">
            <span className="mx-1.5 hidden opacity-70 sm:inline" aria-hidden="true">•</span>
            সাতক্ষীরা মেডিকেল কলেজ হোস্টেল মিল পরিবার
          </span>
        </p>
        <span className="victory-flag text-lg leading-none sm:text-xl" aria-hidden="true">
          🇧🇩
        </span>
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="ব্যানার বন্ধ করুন"
        className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-white/85 transition hover:bg-white/15 hover:text-white"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
