import { render } from '@testing-library/react';
import React from 'react';

import {
  __resetModalBackStackForTests,
  registerModalBack,
} from '@/lib/modal-back-stack';

const mockStart = jest.fn();
const mockDone = jest.fn();
const mockConfigure = jest.fn();

jest.mock('nprogress', () => ({
  __esModule: true,
  default: {
    start: (...args: unknown[]) => mockStart(...args),
    done: (...args: unknown[]) => mockDone(...args),
    configure: (...args: unknown[]) => mockConfigure(...args),
  },
}));

let mockPathname = '/';
let mockSearchParams = new URLSearchParams();
const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  forward: jest.fn(),
};

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useSearchParams: () => mockSearchParams,
  useRouter: () => mockRouter,
}));

import TopProgressBar from '@/components/TopProgressBar';

interface HistoryItem {
  state: unknown;
  url: string;
}

describe('TopProgressBar modal back integration', () => {
  let entries: HistoryItem[];
  let index: number;
  let origReplaceState: History['replaceState'];
  let origStateDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    jest.useFakeTimers();
    __resetModalBackStackForTests();
    mockStart.mockClear();
    mockDone.mockClear();
    mockConfigure.mockClear();

    mockPathname = '/';
    mockSearchParams = new URLSearchParams();

    origReplaceState = window.history.replaceState.bind(window.history);
    origStateDescriptor = Object.getOwnPropertyDescriptor(
      History.prototype,
      'state'
    );

    entries = [{ state: { __NA: true }, url: '/' }];
    index = 0;
    origReplaceState(entries[0].state, '', '/');

    jest
      .spyOn(window.history, 'pushState')
      .mockImplementation((state, title, url) => {
        const nextUrl =
          url == null || url === '' ? entries[index].url : String(url);
        const parsed = new URL(nextUrl, 'http://localhost');
        const href = parsed.pathname + parsed.search + parsed.hash;
        entries = entries.slice(0, index + 1);
        entries.push({ state, url: href });
        index = entries.length - 1;
        origReplaceState(state, title, href);
      });

    jest
      .spyOn(window.history, 'replaceState')
      .mockImplementation((state, title, url) => {
        const nextUrl =
          url == null || url === '' ? entries[index].url : String(url);
        const parsed = new URL(nextUrl, 'http://localhost');
        const href = parsed.pathname + parsed.search + parsed.hash;
        entries[index] = { state, url: href };
        origReplaceState(state, title, href);
      });

    jest.spyOn(window.history, 'go').mockImplementation((delta = 0) => {
      const nextIndex = index + delta;
      if (nextIndex < 0 || nextIndex >= entries.length) return;
      index = nextIndex;
      origReplaceState(entries[index].state, '', entries[index].url);
      window.dispatchEvent(
        new PopStateEvent('popstate', { state: entries[index].state })
      );
    });

    jest.spyOn(window.history, 'back').mockImplementation(() => {
      window.history.go(-1);
    });

    Object.defineProperty(window.history, 'state', {
      configurable: true,
      get: () => entries[index].state,
    });
  });

  afterEach(() => {
    __resetModalBackStackForTests();
    jest.restoreAllMocks();
    if (origStateDescriptor) {
      Object.defineProperty(window.history, 'state', origStateDescriptor);
    } else {
      delete (window.history as unknown as Record<string, unknown>).state;
    }
    jest.useRealTimers();
  });

  it('does not start NProgress when closing a modal via swipe back, UI button, or forward onto popped sentinel', () => {
    const { unmount } = render(<TopProgressBar />);

    const onClose = jest.fn();
    const un = registerModalBack(onClose);

    // 1. Swipe back closes modal without starting top progress bar
    window.history.back();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockStart).not.toHaveBeenCalled();
    un();

    // 2. Swiping forward onto the popped sentinel on the same URL does not start NProgress
    window.history.go(1);
    expect(mockStart).not.toHaveBeenCalled();
    window.history.go(-1);
    expect(mockStart).not.toHaveBeenCalled();

    // 3. Closing modal via UI button (delayed history.go cleanup) does not start NProgress
    const onClose2 = jest.fn();
    const un2 = registerModalBack(onClose2);
    un2();
    jest.advanceTimersByTime(100);
    expect(onClose2).not.toHaveBeenCalled();
    expect(mockStart).not.toHaveBeenCalled();

    unmount();
  });

  it('starts and finishes NProgress for real cross-page browser back navigation', () => {
    mockPathname = '/search';
    entries = [
      { state: { __NA: true }, url: '/' },
      { state: { __NA: true }, url: '/search' },
    ];
    index = 1;
    origReplaceState(entries[1].state, '', '/search');

    const { rerender, unmount } = render(<TopProgressBar />);

    window.history.back();
    expect(mockStart).toHaveBeenCalledTimes(1);

    mockPathname = '/';
    rerender(<TopProgressBar />);
    expect(mockDone).toHaveBeenCalledTimes(1);

    unmount();
  });

  it('starts NProgress on /play query parameter popstate change, but ignores same-query modal back', () => {
    mockPathname = '/play';
    mockSearchParams = new URLSearchParams('source=a&id=2');
    entries = [
      { state: { __NA: true }, url: '/play?source=a&id=1' },
      { state: { __NA: true }, url: '/play?source=a&id=2' },
    ];
    index = 1;
    origReplaceState(entries[1].state, '', '/play?source=a&id=2');

    const { unmount } = render(<TopProgressBar />);

    // Open modal on /play and swipe back -> no progress bar
    const onClose = jest.fn();
    const un = registerModalBack(onClose);
    window.history.back();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockStart).not.toHaveBeenCalled();
    un();

    // Swipe back again to previous /play query -> starts progress bar
    window.history.back();
    expect(mockStart).toHaveBeenCalledTimes(1);

    unmount();
  });
});
