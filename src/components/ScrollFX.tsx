import { useEffect } from 'react';

/**
 * ScrollFX v4 (smc-scroll-fx-v4) — global scroll spectacle layer.
 *
 * 1) Auto-reveal: every card/section inside <main> (student dashboard,
 *    admin tabs, auth form, summary…) flies in as it enters the
 *    viewport — rise+blur, slide-left, slide-right and pop variants
 *    cycling, staggered within each entering batch, with a sky-blue
 *    glow pulse. No per-component wiring needed: a MutationObserver
 *    picks up tab panels / async data as they mount.
 * 2) Scroll-linked CSS vars on <html>: --sp (0..1 page progress) and
 *    --sy (scroll px, capped) drive the aurora rotation/saturation,
 *    backdrop parallax and hero-content drift in index.css.
 *
 * Safety rails (phone-first, low-end friendly):
 * - transform/opacity/filter only; animation fill is backwards-only
 *   and classes are removed on animationend, so no element keeps a
 *   transform (fixed/sticky descendants and tap targets unaffected).
 * - Never touches header/nav/aside/dialogs/popovers, the member
 *    table scroll box, fixed/sticky elements, elements already inside
 *    a ScrollReveal, or blocks taller than ~1.15 viewport.
 * - Innermost candidates win (stat tiles stagger instead of their
 *    whole section moving as one slab).
 * - prefers-reduced-motion: completely inert.
 */

const CANDIDATE_SELECTOR =
  'main :is(section, article, .glass-card, .rounded-lg.border, .rounded-xl.border, .rounded-2xl.border)';
const EXCLUDED_ANCESTOR =
  '.scroll-reveal, [data-no-fx], aside, nav, header, footer, [role="dialog"], [role="tablist"], .smooth-scroll-box, table';
const VARIANTS = ['fx-rise', 'fx-left', 'fx-pop', 'fx-right'] as const;

export default function ScrollFX() {
  useEffect(() => {
    document.documentElement.dataset.scrollFx = 'smc-scroll-fx-v4';
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!('IntersectionObserver' in window)) return;

    let variantCounter = 0;

    const io = new IntersectionObserver(
      entries => {
        const entering = entries.filter(e => e.isIntersecting);
        entering.forEach((entry, i) => {
          const el = entry.target as HTMLElement;
          io.unobserve(el);
          el.classList.remove('fx-armed');
          el.style.animationDelay = `${Math.min(i * 70, 420)}ms`;
          el.classList.add('fx-in', VARIANTS[variantCounter++ % VARIANTS.length]);
          el.addEventListener(
            'animationend',
            () => {
              el.classList.remove('fx-in', ...VARIANTS);
              el.style.animationDelay = '';
              el.dataset.fx = 'done';
            },
            { once: true },
          );
        });
      },
      { threshold: 0, rootMargin: '0px 0px -10% 0px' },
    );

    const scan = () => {
      const vh = window.innerHeight || 800;
      const candidates = Array.from(
        document.querySelectorAll<HTMLElement>(CANDIDATE_SELECTOR),
      )
        .filter(el => !el.dataset.fx)
        .filter(el => !el.closest(EXCLUDED_ANCESTOR))
        // Innermost first so tiles/cards stagger individually.
        .sort((a, b) => {
          const depth = (n: HTMLElement) => {
            let d = 0;
            let p: HTMLElement | null = n;
            while (p) {
              d++;
              p = p.parentElement;
            }
            return d;
          };
          return depth(b) - depth(a);
        });

      for (const el of candidates) {
        if (el.dataset.fx) continue;
        // A descendant already armed/animated: don't double-animate
        // the wrapper slab around it.
        if (el.querySelector('[data-fx]')) {
          el.dataset.fx = 'wrap';
          continue;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width < 72 || rect.height < 36) {
          el.dataset.fx = 'skip';
          continue;
        }
        if (rect.height > vh * 1.15) {
          el.dataset.fx = 'tall';
          continue;
        }
        const pos = window.getComputedStyle(el).position;
        if (pos === 'fixed' || pos === 'sticky') {
          el.dataset.fx = 'skip';
          continue;
        }
        el.dataset.fx = 'armed';
        el.classList.add('fx-armed');
        io.observe(el);
      }
    };

    let scanQueued = false;
    const queueScan = () => {
      if (scanQueued) return;
      scanQueued = true;
      requestAnimationFrame(() => {
        scanQueued = false;
        scan();
      });
    };

    scan();
    const mo = new MutationObserver(queueScan);
    mo.observe(document.body, { childList: true, subtree: true });

    // Scroll-linked vars for backdrop/hero dynamics.
    const root = document.documentElement;
    let raf = 0;
    let ticking = false;
    const updateVars = () => {
      ticking = false;
      const y = window.scrollY;
      const max = root.scrollHeight - root.clientHeight;
      const p = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0;
      root.style.setProperty('--sp', p.toFixed(4));
      root.style.setProperty('--sy', `${Math.min(y, 720).toFixed(0)}`);
    };
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        raf = requestAnimationFrame(updateVars);
      }
    };
    updateVars();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);

    return () => {
      mo.disconnect();
      io.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);

  return null;
}
