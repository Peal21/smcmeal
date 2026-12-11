import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * ScrollReveal — reveal-on-scroll wrapper (dynamic v3).
 * Children start hidden (opacity 0, +16px) and animate in once when
 * they enter the viewport (IntersectionObserver, transform/opacity
 * only — 60fps on phones). `delay` staggers siblings (ms).
 * Safe by construction: visible immediately when IntersectionObserver
 * is missing, and the CSS forces visibility under
 * prefers-reduced-motion, so content can never be stuck invisible.
 */
export default function ScrollReveal({
  children,
  delay = 0,
  className = '',
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!('IntersectionObserver' in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      entries => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -6% 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`scroll-reveal ${visible ? 'is-visible' : ''} ${className}`}
      style={delay > 0 ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </div>
  );
}
