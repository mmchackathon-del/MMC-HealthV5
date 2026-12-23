import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDocumentScrollTop,
  handleHomeLogoClick,
  prefersReducedMotion,
  resetScrollOnNavigation,
  scrollToPageTop,
  type LogoMouseEventLike,
  type ScrollTargetLike,
  type WindowLike,
} from './scroll';

function createMockEvent(overrides: Partial<LogoMouseEventLike> = {}): {
  event: LogoMouseEventLike;
  wasPrevented: () => boolean;
} {
  let prevented = false;
  const event: LogoMouseEventLike = {
    defaultPrevented: false,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    button: 0,
    currentTarget: null,
    preventDefault: () => {
      prevented = true;
    },
    ...overrides,
  };
  return { event, wasPrevented: () => prevented };
}

function createMockWindow(options: {
  scrollY?: number;
  reducedMotion?: boolean;
  pathname?: string;
  search?: string;
  hash?: string;
} = {}): {
  win: WindowLike;
  scrollCalls: Array<{ optionsOrX: ScrollToOptions | number; y?: number }>;
  replacedUrls: string[];
} {
  const scrollCalls: Array<{ optionsOrX: ScrollToOptions | number; y?: number }> = [];
  const replacedUrls: string[] = [];

  const win: WindowLike = {
    scrollY: options.scrollY ?? 0,
    pageYOffset: options.scrollY ?? 0,
    matchMedia: (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' && Boolean(options.reducedMotion),
    }),
    scrollTo: (optionsOrX?: ScrollToOptions | number, y?: number) => {
      if (optionsOrX !== undefined) {
        scrollCalls.push({ optionsOrX, y });
      }
    },
    location: {
      pathname: options.pathname ?? '/',
      search: options.search ?? '',
      hash: options.hash ?? '',
    },
    history: {
      replaceState: (_data, _unused, url) => {
        if (url != null) replacedUrls.push(String(url));
      },
    },
  };

  return { win, scrollCalls, replacedUrls };
}

test('prefersReducedMotion reads matchMedia safely', () => {
  assert.equal(prefersReducedMotion(null), false);
  assert.equal(prefersReducedMotion(createMockWindow({ reducedMotion: false }).win), false);
  assert.equal(prefersReducedMotion(createMockWindow({ reducedMotion: true }).win), true);
});

test('getDocumentScrollTop handles window and document scroll offsets', () => {
  assert.equal(
    getDocumentScrollTop({ scrollY: 420 }, { documentElement: { scrollTop: 100 } }),
    420
  );
  assert.equal(
    getDocumentScrollTop({ scrollY: 0 }, { scrollingElement: { scrollTop: 310 } }),
    310
  );
});

test('scrollToPageTop does nothing when already at top of Home', () => {
  const { win, scrollCalls } = createMockWindow({ scrollY: 0 });
  const containerCalls: ScrollToOptions[] = [];
  const cleanNested: ScrollTargetLike = {
    scrollTop: 0,
    scrollTo: (opts) => {
      if (typeof opts === 'object') containerCalls.push(opts);
    },
  };

  const didScroll = scrollToPageTop(null, { win, doc: {}, nestedTargets: [cleanNested] });
  assert.equal(didScroll, false);
  assert.equal(scrollCalls.length, 0);
  assert.equal(containerCalls.length, 0);
});

test('scrollToPageTop smoothly scrolls window and nested containers to top when scrolled', () => {
  const { win, scrollCalls } = createMockWindow({ scrollY: 1450, reducedMotion: false });
  const containerCalls: ScrollToOptions[] = [];
  const scrolledNested: ScrollTargetLike = {
    scrollTop: 280,
    scrollTo: (opts) => {
      if (typeof opts === 'object') containerCalls.push(opts);
    },
  };

  const didScroll = scrollToPageTop(null, { win, doc: {}, nestedTargets: [scrolledNested] });
  assert.equal(didScroll, true);
  assert.deepEqual(scrollCalls, [{ optionsOrX: { top: 0, left: 0, behavior: 'smooth' }, y: undefined }]);
  assert.deepEqual(containerCalls, [{ top: 0, left: 0, behavior: 'smooth' }]);
});

test('scrollToPageTop respects prefers-reduced-motion using instant scroll', () => {
  const { win, scrollCalls } = createMockWindow({ scrollY: 900, reducedMotion: true });

  const didScroll = scrollToPageTop(null, { win, doc: {}, nestedTargets: [] });
  assert.equal(didScroll, true);
  assert.deepEqual(scrollCalls, [{ optionsOrX: { top: 0, left: 0, behavior: 'instant' }, y: undefined }]);
});

test('handleHomeLogoClick smoothly scrolls on Home, cleans hash/search, and ignores modifier clicks', () => {
  const { win, scrollCalls, replacedUrls } = createMockWindow({
    scrollY: 1200,
    pathname: '/',
    hash: '#faq-preview-heading',
  });
  let beforeCalled = 0;

  const { event, wasPrevented } = createMockEvent();
  const outcome = handleHomeLogoClick({
    event,
    currentPath: '/',
    onBeforeNavigate: () => {
      beforeCalled += 1;
    },
    win,
    doc: {},
    nestedTargets: [],
  });

  assert.equal(outcome, 'scrolled');
  assert.equal(wasPrevented(), true);
  assert.equal(beforeCalled, 1);
  assert.deepEqual(replacedUrls, ['/']);
  assert.deepEqual(scrollCalls, [{ optionsOrX: { top: 0, left: 0, behavior: 'smooth' }, y: undefined }]);

  // Ctrl+Click or Cmd+Click leaves browser default open-in-new-tab untouched
  const mod = createMockEvent({ ctrlKey: true });
  const modOutcome = handleHomeLogoClick({
    event: mod.event,
    currentPath: '/',
    win,
    doc: {},
    nestedTargets: [],
  });
  assert.equal(modOutcome, 'modified');
  assert.equal(mod.wasPrevented(), false);
});

test('handleHomeLogoClick allows AppLink route navigation from non-Home routes', () => {
  const { win, scrollCalls } = createMockWindow({ scrollY: 600, pathname: '/services' });
  const { event, wasPrevented } = createMockEvent();

  const outcome = handleHomeLogoClick({
    event,
    currentPath: '/services',
    win,
    doc: {},
    nestedTargets: [],
  });

  assert.equal(outcome, 'navigate');
  assert.equal(wasPrevented(), false);
  assert.equal(scrollCalls.length, 0);
});

test('resetScrollOnNavigation uses instant scroll so route transitions open cleanly at top', () => {
  const { win, scrollCalls } = createMockWindow({ scrollY: 850 });
  const mainCalls: ScrollToOptions[] = [];
  const doc = {
    getElementById: (id: string) =>
      id === 'main-content'
        ? ({
            scrollTop: 120,
            scrollTo: (opts: ScrollToOptions) => mainCalls.push(opts),
          } as unknown as Element)
        : null,
  };

  resetScrollOnNavigation({ win, doc });
  assert.deepEqual(scrollCalls, [{ optionsOrX: { top: 0, left: 0, behavior: 'instant' }, y: undefined }]);
  assert.deepEqual(mainCalls, [{ top: 0, left: 0, behavior: 'instant' }]);
});
