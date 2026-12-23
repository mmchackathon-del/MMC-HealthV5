import { normalizePath } from './router';

export interface ScrollTargetLike {
  scrollTop?: number;
  scrollTo: {
    (options?: ScrollToOptions): void;
    (x: number, y: number): void;
  };
}

export interface WindowLike {
  scrollY?: number;
  pageYOffset?: number;
  matchMedia?: (query: string) => { matches: boolean };
  scrollTo: {
    (options?: ScrollToOptions): void;
    (x: number, y: number): void;
  };
  location?: {
    pathname: string;
    search: string;
    hash: string;
  };
  history?: {
    replaceState: (data: unknown, unused: string, url?: string | URL | null) => void;
  };
}

export interface DocumentLike {
  scrollingElement?: { scrollTop?: number } | null;
  documentElement?: { scrollTop?: number } | null;
  body?: { scrollTop?: number } | null;
  getElementById?: (id: string) => Element | null;
}

export interface LogoMouseEventLike {
  defaultPrevented: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  button: number;
  currentTarget?: Element | null;
  preventDefault: () => void;
}

export function prefersReducedMotion(win?: Pick<WindowLike, 'matchMedia'> | null): boolean {
  if (!win || typeof win.matchMedia !== 'function') return false;
  try {
    return win.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function getDocumentScrollTop(
  win?: Pick<WindowLike, 'scrollY' | 'pageYOffset'> | null,
  doc?: DocumentLike | null
): number {
  return Math.max(
    win?.scrollY ?? 0,
    win?.pageYOffset ?? 0,
    doc?.scrollingElement?.scrollTop ?? 0,
    doc?.documentElement?.scrollTop ?? 0,
    doc?.body?.scrollTop ?? 0,
    0
  );
}

export function getScrollBehavior(reducedMotion: boolean): ScrollBehavior {
  return reducedMotion ? 'instant' : 'smooth';
}

export function scrollTargetToTop(
  target: ScrollTargetLike,
  behavior: ScrollBehavior
): void {
  try {
    target.scrollTo({ top: 0, left: 0, behavior });
  } catch {
    try {
      target.scrollTo(0, 0);
    } catch {
      if (typeof target.scrollTop === 'number') {
        target.scrollTop = 0;
      }
    }
  }
}

export function findScrolledContainers(
  triggerElement?: Element | null,
  doc?: Document | null
): HTMLElement[] {
  if (typeof window === 'undefined' || typeof HTMLElement === 'undefined') return [];

  const found = new Set<HTMLElement>();

  const maybeAdd = (el: Element | null | undefined) => {
    if (!(el instanceof HTMLElement)) return;
    if (el === doc?.documentElement || el === doc?.body) return;
    if (el.scrollTop > 0 && el.scrollHeight > el.clientHeight) {
      found.add(el);
    }
  };

  // Walk scrollable ancestors of the clicked logo
  let cur: Element | null = triggerElement?.parentElement ?? null;
  while (cur && cur !== doc?.body && cur !== doc?.documentElement) {
    maybeAdd(cur);
    cur = cur.parentElement;
  }

  // Also check primary #main-content and direct page root container if a route uses nested scroll
  const mainEl = doc?.getElementById('main-content') ?? null;
  maybeAdd(mainEl);
  if (mainEl instanceof HTMLElement) {
    for (const child of Array.from(mainEl.children)) {
      maybeAdd(child);
    }
  }

  return Array.from(found);
}

/**
 * Smoothly scrolls back to the top of the page (or nested scroll containers)
 * unless already at top (`scrollY === 0` and no scrolled containers), in which case
 * it returns `false` without firing any scroll animation.
 */
export function scrollToPageTop(
  triggerElement?: Element | null,
  deps?: {
    win?: WindowLike | null;
    doc?: DocumentLike | null;
    nestedTargets?: ScrollTargetLike[];
  }
): boolean {
  const win = deps?.win !== undefined ? deps.win : typeof window !== 'undefined' ? window : null;
  const doc = deps?.doc !== undefined ? deps.doc : typeof document !== 'undefined' ? document : null;
  if (!win) return false;

  const winTop = getDocumentScrollTop(win, doc);
  const nested =
    deps?.nestedTargets !== undefined
      ? deps.nestedTargets.filter((el) => (el.scrollTop ?? 0) > 0)
      : findScrolledContainers(triggerElement, typeof document !== 'undefined' ? document : null);

  if (winTop <= 0 && nested.length === 0) {
    return false;
  }

  const behavior = getScrollBehavior(prefersReducedMotion(win));
  for (const container of nested) {
    scrollTargetToTop(container, behavior);
  }
  if (winTop > 0) {
    scrollTargetToTop(win, behavior);
  }
  return true;
}

/**
 * Immediately resets scroll position to 0 during route transitions so new routes
 * always open from the top without inheriting CSS smooth-scroll animation delay.
 */
export function resetScrollOnNavigation(deps?: {
  win?: WindowLike | null;
  doc?: DocumentLike | null;
}): void {
  const win = deps?.win !== undefined ? deps.win : typeof window !== 'undefined' ? window : null;
  const doc = deps?.doc !== undefined ? deps.doc : typeof document !== 'undefined' ? document : null;
  if (!win) return;

  if (getDocumentScrollTop(win, doc) > 0) {
    scrollTargetToTop(win, 'instant');
  }

  const mainEl = doc?.getElementById?.('main-content') as ScrollTargetLike | null | undefined;
  if (mainEl && (mainEl.scrollTop ?? 0) > 0) {
    scrollTargetToTop(mainEl, 'instant');
  }
}

export function isModifiedNavigationEvent(event: LogoMouseEventLike): boolean {
  return (
    event.defaultPrevented ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  );
}

/**
 * Handles clicks on the website logo link (`to="/"`).
 * - If already on `/`: prevents redundant navigation and smoothly scrolls to top
 *   (or does nothing if already at top).
 * - If on another route: lets `AppLink` proceed with `navigate('/')` and resets scroll to top.
 */
export function handleHomeLogoClick(params: {
  event: LogoMouseEventLike;
  currentPath: string;
  onBeforeNavigate?: () => void;
  win?: WindowLike | null;
  doc?: DocumentLike | null;
  nestedTargets?: ScrollTargetLike[];
}): 'modified' | 'scrolled' | 'already-top' | 'navigate' {
  const { event, currentPath, onBeforeNavigate, win, doc, nestedTargets } = params;

  if (isModifiedNavigationEvent(event)) {
    return 'modified';
  }

  onBeforeNavigate?.();

  if (normalizePath(currentPath) !== '/') {
    return 'navigate';
  }

  event.preventDefault();

  const resolvedWin =
    win !== undefined ? win : typeof window !== 'undefined' ? window : null;
  if (
    resolvedWin?.location &&
    (resolvedWin.location.search || resolvedWin.location.hash) &&
    resolvedWin.history
  ) {
    resolvedWin.history.replaceState({}, '', '/');
  }

  const didScroll = scrollToPageTop(event.currentTarget ?? null, {
    win: resolvedWin,
    doc,
    nestedTargets,
  });

  return didScroll ? 'scrolled' : 'already-top';
}
