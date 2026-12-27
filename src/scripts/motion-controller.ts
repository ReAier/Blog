import { isEnhancedNavigation, resolvePageKind } from '../lib/motion';

const ARTICLE_SELECTOR = '.prose h2[id], .prose h3[id]';

function involvesArticle({ from, to }: { from: URL; to: URL }): boolean {
  return resolvePageKind(from.pathname) === 'article' || resolvePageKind(to.pathname) === 'article';
}

function onAbort(signal: AbortSignal, cleanup: () => void) {
  signal.addEventListener('abort', cleanup, { once: true });
}

function scheduleFrame(callback: () => void) {
  let frame = 0;
  const schedule = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      callback();
    });
  };
  return {
    schedule,
    cancel: () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}

export function initializeMotionPage(): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  const pageKind = resolvePageKind(location.pathname);
  document.body.dataset.pageKind = pageKind;

  const shell = document.querySelector<HTMLElement>('[data-motion-shell]');
  const veil = document.querySelector<HTMLElement>('[data-transition-veil]');
  const progress = document.querySelector<HTMLElement>('[data-reading-progress]');
  const status = document.querySelector<HTMLElement>('[data-motion-status]');
  const nav = document.querySelector<HTMLElement>('[data-site-nav]');
  const navIndicator = document.querySelector<HTMLElement>('[data-nav-indicator]');
  const menuTrigger = document.querySelector<HTMLButtonElement>('[data-menu-trigger]');

  if (shell) shell.dataset.pageKind = pageKind;

  const updateHeaderDensity = () => {
    const compact = String(scrollY > 32);
    if (document.body.dataset.headerCompact !== compact) document.body.dataset.headerCompact = compact;
  };
  const headerFrame = scheduleFrame(updateHeaderDensity);
  addEventListener('scroll', headerFrame.schedule, { passive: true, signal });
  onAbort(signal, headerFrame.cancel);
  updateHeaderDensity();

  const hoverless = matchMedia('(hover: none)');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  if (!hoverless.matches && !reducedMotion.matches) {
    const motionCards = [...document.querySelectorAll<HTMLElement>('[data-motion-card]')];
    motionCards.forEach((card) => {
      let currentX = 50;
      let currentY = 50;
      let targetX = 50;
      let targetY = 50;
      let pointerFrame = 0;

      const renderPointer = () => {
        currentX += (targetX - currentX) * 0.16;
        currentY += (targetY - currentY) * 0.16;
        const settled = Math.abs(targetX - currentX) < .05 && Math.abs(targetY - currentY) < .05;
        if (settled) {
          currentX = targetX;
          currentY = targetY;
        }
        card.style.setProperty('--pointer-x', `${currentX}%`);
        card.style.setProperty('--pointer-y', `${currentY}%`);
        pointerFrame = settled ? 0 : requestAnimationFrame(renderPointer);
      };

      const movePigmentTo = (x: number, y: number) => {
        targetX = Math.max(0, Math.min(100, x));
        targetY = Math.max(0, Math.min(100, y));
        if (!pointerFrame) pointerFrame = requestAnimationFrame(renderPointer);
      };

      const trackPointer = (event: PointerEvent) => {
        const rect = card.getBoundingClientRect();
        const x = rect.width ? ((event.clientX - rect.left) / rect.width) * 100 : 50;
        const y = rect.height ? ((event.clientY - rect.top) / rect.height) * 100 : 50;
        movePigmentTo(x, y);
      };

      card.addEventListener('pointerenter', trackPointer, { signal });
      card.addEventListener('pointermove', trackPointer, { signal });
      card.addEventListener('pointerleave', () => movePigmentTo(50, 50), { signal });
      onAbort(signal, () => {
        if (pointerFrame) cancelAnimationFrame(pointerFrame);
      });
    });
  }

  if (pageKind === 'article' && progress) {
    const updateProgress = () => {
      const scrollable = document.documentElement.scrollHeight - innerHeight;
      const value = scrollable > 0 ? Math.min(1, Math.max(0, scrollY / scrollable)) : 0;
      progress.style.setProperty('--reading-progress', String(value));
    };
    const progressFrame = scheduleFrame(updateProgress);
    addEventListener('scroll', progressFrame.schedule, { passive: true, signal });
    addEventListener('resize', progressFrame.schedule, { passive: true, signal });
    onAbort(signal, progressFrame.cancel);
    updateProgress();
  } else {
    progress?.style.setProperty('--reading-progress', '0');
  }

  const tocToggle = document.querySelector<HTMLButtonElement>('[data-toc-toggle]');
  tocToggle?.addEventListener('click', () => {
    tocToggle.setAttribute('aria-expanded', String(tocToggle.getAttribute('aria-expanded') !== 'true'));
  }, { signal });
  const tocLinks = [...document.querySelectorAll<HTMLAnchorElement>('[data-toc-link]')];
  const headings = [...document.querySelectorAll<HTMLElement>(ARTICLE_SELECTOR)];
  if (tocLinks.length && headings.length) {
    const linkById = new Map(tocLinks.map((link) => [decodeURIComponent(link.hash.slice(1)), link]));
    let current: HTMLAnchorElement | undefined;
    const updateSection = () => {
      // A hash jump can skip many headings without producing intersection entries for them.
      let low = 0;
      let high = headings.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (headings[middle].getBoundingClientRect().top <= 122) low = middle + 1;
        else high = middle;
      }
      const index = scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 1
        ? headings.length - 1 : Math.max(0, low - 1);
      const next = linkById.get(headings[index].id);
      if (current === next) return;
      current?.removeAttribute('aria-current');
      current = next;
      current?.setAttribute('aria-current', 'location');
    };
    const sectionFrame = scheduleFrame(updateSection);
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(sectionFrame.schedule, {
        rootMargin: '-122px 0px 0px 0px', threshold: [0, 1],
      });
      headings.forEach((heading) => observer.observe(heading));
      onAbort(signal, () => observer.disconnect());
    }
    if ('IntersectionObserver' in window && 'onscrollend' in window) {
      document.addEventListener('scrollend', sectionFrame.schedule, { signal });
    } else {
      addEventListener('scroll', sectionFrame.schedule, { passive: true, signal });
    }
    addEventListener('hashchange', sectionFrame.schedule, { signal });
    onAbort(signal, sectionFrame.cancel);
    updateSection();
  }

  const closeMenu = () => {
    if (nav) nav.dataset.open = 'false';
    menuTrigger?.setAttribute('aria-expanded', 'false');
  };
  menuTrigger?.addEventListener('click', () => {
    const open = nav?.dataset.open !== 'true';
    if (nav) nav.dataset.open = String(open);
    menuTrigger.setAttribute('aria-expanded', String(open));
    if (open) nav?.querySelector('a')?.focus({ preventScroll: true });
  }, { signal });
  nav?.addEventListener('click', (event) => {
    if ((event.target as Element | null)?.closest('a')) closeMenu();
  }, { signal });
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Node ? event.target : null;
    if (target && nav?.dataset.open === 'true' && !nav.contains(target) && !menuTrigger?.contains(target)) closeMenu();
  }, { signal });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && nav?.dataset.open === 'true') {
      closeMenu();
      menuTrigger?.focus();
    }
  }, { signal });

  const positionNavIndicator = () => {
    const current = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !navIndicator || !current) {
      navIndicator?.style.setProperty('--nav-w', '0px');
      return;
    }
    const navRect = nav.getBoundingClientRect();
    const currentRect = current.getBoundingClientRect();
    navIndicator.style.setProperty('--nav-x', `${currentRect.left - navRect.left}px`);
    navIndicator.style.setProperty('--nav-w', `${currentRect.width}px`);
  };
  const navFrame = scheduleFrame(positionNavIndicator);
  addEventListener('resize', navFrame.schedule, { passive: true, signal });
  onAbort(signal, navFrame.cancel);
  positionNavIndicator();

  document.addEventListener('pointerdown', (event) => {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>('a[href]');
    if (!link || !veil || !isEnhancedNavigation({
      href: link.href,
      currentHref: location.href,
      origin: location.origin,
      target: link.target,
      download: link.hasAttribute('download'),
      modified: event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0,
    })) return;
    veil.style.setProperty('--veil-x', `${event.clientX}px`);
    veil.style.setProperty('--veil-y', `${event.clientY}px`);
  }, { signal });

  let transitionFallback = 0;
  document.addEventListener('astro:before-preparation', (event) => {
    closeMenu();
    clearTimeout(transitionFallback);
    const showVeil = !involvesArticle(event);
    document.documentElement.dataset.transitioning = String(showVeil);
    if (showVeil) {
      transitionFallback = window.setTimeout(() => {
        document.documentElement.dataset.transitioning = 'false';
      }, 1200);
    }
  }, { signal });
  document.addEventListener('astro:before-swap', (event) => {
    if (!involvesArticle(event)) return;
    document.documentElement.dataset.transitioning = 'false';
    // Swap immediately without blending full-page snapshots over the article.
    // Native transitions reject ready when deliberately skipped, even when the swap succeeds.
    void event.viewTransition.ready?.catch((reason: unknown) => {
      if (!(reason instanceof DOMException && reason.name === 'AbortError')) throw reason;
    });
    event.viewTransition.skipTransition();
  }, { signal });
  onAbort(signal, () => clearTimeout(transitionFallback));

  document.documentElement.dataset.motionReady = 'true';
  document.documentElement.dataset.transitioning = 'false';
  if (status) status.textContent = `${document.title} 已加载`;

  return () => controller.abort();
}

let cleanup = () => {};
let activeBody: HTMLElement | undefined;
const boot = () => {
  if (activeBody === document.body) return;
  activeBody = document.body;
  cleanup();
  cleanup = initializeMotionPage();
};

document.addEventListener('astro:page-load', boot);
boot();
