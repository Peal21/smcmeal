import { useEffect, useRef, useState } from 'react';

/**
 * ScrollProgress — thin gradient scroll-progress bar pinned to the
 * very top of the viewport (dynamic v3). Width is driven with
 * scaleX on a ref (no React re-render per scroll frame) via a
 * rAF-throttled passive listener. Hidden entirely under
 * prefers-reduced-motion.
 */
export default function ScrollProgress() {
  const barRef = useRef<HTMLDivElement>(null);
  const dotRef = useRef<HTMLDivElement>(null);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setEnabled(true);
    let raf = 0;
    let ticking = false;
    const update = () => {
      ticking = false;
      const doc = document.documentElement;
      const max = doc.scrollHeight - doc.clientHeight;
      const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      barRef.current?.style.setProperty('transform', `scaleX(${p.toFixed(4)})`);
      dotRef.current?.style.setProperty('left', `${(p * 100).toFixed(2)}%`);
      dotRef.current?.style.setProperty('opacity', p > 0.005 ? '1' : '0');
    };
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        raf = requestAnimationFrame(update);
      }
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);

  if (!enabled) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-[70] h-[4px]"
    >
      <div
        ref={barRef}
        className="scroll-progress-bar h-full w-full origin-left"
        style={{ transform: 'scaleX(0)' }}
      />
      {/* Glowing comet head riding the tip of the bar */}
      <div
        ref={dotRef}
        className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-300 opacity-0 shadow-[0_0_14px_4px_rgba(56,189,248,0.85)]"
        style={{ left: '0%' }}
      />
    </div>
  );
}
