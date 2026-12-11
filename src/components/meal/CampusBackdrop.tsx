import { useEffect, useRef, useState } from 'react';
import { useScrolled } from '@/hooks/useScrolled';

// The five distinct campus photos in public/. smc_main / smc_evening /
// smc_dining are byte-identical copies of smc_1 / smc_2 / smc_3, so they
// are intentionally NOT listed here as if they were different photos.
export const CAMPUS_PHOTOS = ['/smc_1.jpg', '/smc_2.jpg', '/smc_3.jpg', '/smc_4.jpg', '/smc_5.jpg'];

/**
 * CampusBackdrop — the living background for every page (Auth,
 * Dashboard = student + admin, ResetPassword, NotFound). Dynamic v3:
 * blue / sky-blue / RGB aurora (blues dominate, one slow RGB-shifting
 * accent glow), a deep blue-sky wash, scroll-linked parallax (photos
 * drift at 0.22x, aurora at 0.10x — capped, transform only), and the
 * backdrop intensifies once the user scrolls past the hero (photos
 * more saturated, deeper blue wash fades in).
 * pointer-events-none + fixed + z-0: content must be relative z-10
 * (or a translucent page bg) for the backdrop to show through.
 * prefers-reduced-motion switches all of it off (see index.css).
 */
export default function CampusBackdrop() {
  // Preload the photos once so the first crossfade never flashes empty.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    Promise.all(
      CAMPUS_PHOTOS.map(
        src =>
          new Promise<void>(resolve => {
            const img = new Image();
            img.onload = () => resolve();
            img.onerror = () => resolve();
            img.src = src;
          }),
      ),
    ).then(() => {
      if (alive) setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Scroll-linked parallax (rAF-throttled, capped so the oversized
  // layers never expose an edge). Disabled under reduced motion.
  const photoRef = useRef<HTMLDivElement>(null);
  const auroraRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    let ticking = false;
    const update = () => {
      ticking = false;
      const y = window.scrollY;
      // Photos drift slower than the page (0.22x, capped at 80px);
      // aurora drifts even slower (0.10x, capped at 60px).
      photoRef.current?.style.setProperty('--px', `${Math.min(y * 0.22, 80).toFixed(1)}px`);
      auroraRef.current?.style.setProperty('--px', `${Math.min(y * 0.1, 60).toFixed(1)}px`);
    };
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        raf = requestAnimationFrame(update);
      }
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);

  // Backdrop intensifies once the user scrolls past the hero.
  const scrolled = useScrolled(140);

  return (
    <div
      className={`fixed inset-0 pointer-events-none z-0 overflow-hidden ${scrolled ? 'backdrop-scrolled' : ''}`}
      aria-hidden="true"
    >
      {/* 1 — Aurora: blue / sky-blue drift + one slow RGB-shifting glow */}
      <div ref={auroraRef} className="parallax-aurora absolute inset-0">
        <div className="aurora-blob aurora-drift-a left-[-10%] top-[-15%] h-[55vmax] w-[55vmax] bg-blue-500/30 dark:bg-blue-500/25" />
        <div className="aurora-blob aurora-drift-b right-[-15%] top-[30%] h-[50vmax] w-[50vmax] bg-sky-400/25 dark:bg-sky-400/20" />
        <div className="aurora-blob aurora-rgb aurora-drift-c left-[20%] bottom-[-25%] h-[44vmax] w-[44vmax] opacity-70 dark:opacity-60" />
        <div className="aurora-blob aurora-drift-a right-[10%] bottom-[-10%] h-[36vmax] w-[36vmax] bg-indigo-400/20 dark:bg-indigo-400/[0.16]" />
      </div>
      {/* 2 — Crossfading campus photos, slow ken-burns drift + parallax.
          The outer layer is 30% taller than the viewport so the
          scroll-linked translate never exposes an edge. */}
      <div ref={photoRef} className="parallax-photos absolute -top-[15%] -bottom-[15%] inset-x-0">
        <div
          className={`backdrop-photos absolute inset-0 hero-kenburns transition-opacity duration-1000 ${ready ? 'opacity-[0.16] dark:opacity-[0.20]' : 'opacity-0'}`}
        >
          {CAMPUS_PHOTOS.map((src, i) => (
            <div
              key={src}
              className={`absolute inset-0 bg-cover bg-center smc-slide-${i + 1}`}
              style={{ backgroundImage: `url(${src})` }}
            />
          ))}
        </div>
      </div>
      {/* Deep blue-sky gradient wash (blues dominate the palette) */}
      <div className="absolute inset-0 bg-gradient-to-br from-blue-600/[0.14] via-sky-500/[0.07] to-indigo-500/[0.14] dark:from-blue-500/[0.14] dark:via-sky-400/[0.08] dark:to-indigo-400/[0.14]" />
      {/* Extra blue wash that fades in once the user scrolls */}
      <div className="backdrop-wash-deep absolute inset-0 bg-gradient-to-b from-blue-500/[0.10] via-transparent to-sky-600/[0.12] dark:from-blue-400/[0.10] dark:to-sky-500/[0.12]" />
      {/* Readability wash toward the theme background */}
      <div className="absolute inset-0 bg-gradient-to-b from-background/60 via-background/25 to-background/80" />
      {/* Micro grid texture */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#8080800a_1px,transparent_1px),linear-gradient(to_bottom,#8080800a_1px,transparent_1px)] bg-[size:24px_24px] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)]" />
    </div>
  );
}
