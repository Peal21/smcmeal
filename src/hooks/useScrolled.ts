import { useEffect, useState } from 'react';

/**
 * useScrolled — true once the page has scrolled past `threshold` px.
 * rAF-throttled passive scroll listener (no re-render per pixel —
 * state only flips when the boolean changes). Used by the header
 * and the living backdrop to intensify once the user scrolls.
 */
export function useScrolled(threshold = 24): boolean {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    let raf = 0;
    let ticking = false;
    const update = () => {
      ticking = false;
      setScrolled(window.scrollY > threshold);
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
  }, [threshold]);

  return scrolled;
}
