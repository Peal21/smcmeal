import { useEffect, useRef, useState } from 'react';

/**
 * AnimatedNumber — counts up (or down) to `value` on mount and on
 * every value change, with cubic ease-out over ~900ms. Uses
 * requestAnimationFrame + state only; no layout work, so it stays
 * cheap on low-end phones. Respects prefers-reduced-motion by
 * jumping straight to the final value. `format` renders the
 * in-flight number (e.g. currency: n => `৳${n.toFixed(2)}`).
 */
export default function AnimatedNumber({
  value,
  format,
  duration = 900,
  className,
}: {
  value: number;
  format?: (n: number) => string;
  duration?: number;
  className?: string;
}) {
  const [display, setDisplay] = useState(0);
  const prevRef = useRef(0);
  const firstRef = useRef(true);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplay(value);
      prevRef.current = value;
      return;
    }
    const from = firstRef.current ? 0 : prevRef.current;
    firstRef.current = false;
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(from + (value - from) * eased);
      if (p < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        prevRef.current = value;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  const text = format ? format(display) : String(Math.round(display));
  return <span className={className}>{text}</span>;
}
