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
 * Layer order matters (QA fix): photos sit BELOW the aurora and the
 * readability wash is light — previously the aurora was under the
 * photos plus a 60–80% background wash, which crushed the colour to
 * a muted blue-grey with no visible glow blobs.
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
      photoRef.current?.style.setProperty('--px', `${Math.min(y * 0.3, 110).toFixed(1)}px`);
      auroraRef.current?.style.setProperty('--px', `${Math.min(y * 0.16, 90).toFixed(1)}px`);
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
      {/* 1 — Crossfading campus photos, slow ken-burns drift + parallax.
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
      {/* 2 — Aurora ABOVE the photos: blue / sky-blue drift + one slow
          RGB-shifting glow. Alphas roughly doubled vs v3 — with the
          old values under a 60–80% wash the colour never showed. */}
      <div ref={auroraRef} className="parallax-aurora absolute inset-0">
        <div className="aurora-blob aurora-drift-a left-[-8%] top-[-12%] h-[52vmax] w-[52vmax] bg-blue-500/45 dark:bg-blue-500/55" />
        <div className="aurora-blob aurora-drift-b right-[-10%] top-[22%] h-[48vmax] w-[48vmax] bg-sky-400/40 dark:bg-sky-400/50" />
        <div className="aurora-blob aurora-rgb aurora-drift-c left-[12%] bottom-[-18%] h-[42vmax] w-[42vmax] opacity-90" />
        <div className="aurora-blob aurora-drift-a right-[4%] bottom-[-8%] h-[38vmax] w-[38vmax] bg-indigo-400/35 dark:bg-indigo-400/45" />
      </div>
      {/* Deep blue-sky gradient wash (blues dominate the palette) */}
      <div className="absolute inset-0 bg-gradient-to-br from-blue-600/20 via-sky-500/10 to-indigo-500/20 dark:from-blue-500/25 dark:via-sky-400/[0.12] dark:to-indigo-400/25" />
      {/* Extra blue wash that fades in once the user scrolls */}
      <div className="backdrop-wash-deep absolute inset-0 bg-gradient-to-b from-blue-500/[0.14] via-transparent to-sky-600/[0.16] dark:from-blue-400/[0.14] dark:to-sky-500/[0.16]" />
      {/* Readability wash toward the theme background — lightened
          (was 60/25/80) so the aurora colour survives it; cards carry
          their own glass/surface backgrounds for text contrast. */}
      <div className="absolute inset-0 bg-gradient-to-b from-background/35 via-background/10 to-background/55" />
      {/* Micro grid texture */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#8080800a_1px,transparent_1px),linear-gradient(to_bottom,#8080800a_1px,transparent_1px)] bg-[size:24px_24px] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)]" />
    </div>
  );
}
