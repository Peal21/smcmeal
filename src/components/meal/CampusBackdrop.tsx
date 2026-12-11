import { useEffect, useState } from 'react';

// The five distinct campus photos in public/. smc_main / smc_evening /
// smc_dining are byte-identical copies of smc_1 / smc_2 / smc_3, so they
// are intentionally NOT listed here as if they were different photos.
export const CAMPUS_PHOTOS = ['/smc_1.jpg', '/smc_2.jpg', '/smc_3.jpg', '/smc_4.jpg', '/smc_5.jpg'];

/**
 * CampusBackdrop — subtle, slowly crossfading campus-photo background
 * for every page (Auth, Dashboard = student + admin, ResetPassword,
 * NotFound). The photos sit at very low opacity under a theme-coloured
 * readability wash, so text stays readable in light AND dark mode.
 * A vivid emerald → teal → sky tint keeps the emerald identity while
 * the colour mood shifts as the photos crossfade (25s cycle, reusing the
 * existing .smc-slide-1..5 keyframes + .hero-kenburns pan-zoom).
 * prefers-reduced-motion switches all of it off (see index.css).
 * pointer-events-none + fixed + z-0: content must be relative z-10.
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

  return (
    <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden" aria-hidden="true">
      {/* Crossfading campus photos, very subtle, slow ken-burns drift */}
      <div
        className={`absolute inset-0 hero-kenburns transition-opacity duration-1000 ${ready ? 'opacity-[0.13] dark:opacity-[0.17]' : 'opacity-0'}`}
      >
        {CAMPUS_PHOTOS.map((src, i) => (
          <div
            key={src}
            className={`absolute inset-0 bg-cover bg-center smc-slide-${i + 1}`}
            style={{ backgroundImage: `url(${src})` }}
          />
        ))}
      </div>
      {/* Vivid emerald → teal → sky colour wash (emerald identity kept) */}
      <div className="absolute inset-0 bg-gradient-to-br from-emerald-500/[0.10] via-teal-500/[0.05] to-sky-500/[0.10] dark:from-emerald-400/[0.12] dark:via-teal-400/[0.06] dark:to-sky-400/[0.12]" />
      {/* Readability wash toward the theme background */}
      <div className="absolute inset-0 bg-gradient-to-b from-background/60 via-background/25 to-background/80" />
      {/* Micro grid texture */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#8080800a_1px,transparent_1px),linear-gradient(to_bottom,#8080800a_1px,transparent_1px)] bg-[size:24px_24px] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)]" />
    </div>
  );
}
