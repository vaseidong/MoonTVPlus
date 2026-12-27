import { act, render } from '@testing-library/react';
import React from 'react';

import {
  __resetModalBackStackForTests,
  getPreservedModalHistoryState,
  isModalBackPopState,
  notifyModalBackNavigationStarted,
  registerModalBack,
  syncModalBackHistoryState,
} from '@/lib/modal-back-stack';
import { useModalBackHandler } from '@/hooks/useModalBackHandler';

interface HistoryItem {
  state: unknown;
  url: string;
}

class MockBrowserHistory {
  entries: HistoryItem[];
  index: number;
  goCalls: number[] = [];

  constructor(initialUrl = '/home', initialState: unknown = { __NA: true }) {
    this.entries = [{ state: initialState, url: initialUrl }];
    this.index = 0;
  }

  get current(): HistoryItem {
    return this.entries[this.index];
  }

  pushState(state: unknown, _title: string, url?: string | URL | null): void {
    const nextUrl =
      url == null || url === ''
        ? this.current.url
        : new URL(String(url), 'http://localhost').pathname +
          new URL(String(url), 'http://localhost').search +
          new URL(String(url), 'http://localhost').hash;
    this.entries = this.entries.slice(0, this.index + 1);
    this.entries.push({ state, url: nextUrl });
    this.index = this.entries.length - 1;
    this.syncLocation();
  }

  replaceState(state: unknown, _title: string, url?: string | URL | null): void {
    const nextUrl =
      url == null || url === ''
        ? this.current.url
        : new URL(String(url), 'http://localhost').pathname +
          new URL(String(url), 'http://localhost').search +
          new URL(String(url), 'http://localhost').hash;
    this.entries[this.index] = { state, url: nextUrl };
    this.syncLocation();
  }

  go(delta: number): void {
    this.goCalls.push(delta);
    const nextIndex = this.index + delta;
    if (nextIndex < 0 || nextIndex >= this.entries.length) return;
    this.index = nextIndex;
    this.syncLocation();
    const event = new PopStateEvent('popstate', { state: this.current.state });
    window.dispatchEvent(event);
  }

  back(): void {
    this.go(-1);
  }

  forward(): void {
    this.go(1);
  }

  private syncLocation(): void {
    window.history.replaceState(this.current.state, '', this.current.url);
  }
}

describe('modal-back-stack', () => {
  let mockHistory: MockBrowserHistory;
  let origPushState: History['pushState'];
  let origReplaceState: History['replaceState'];
  let origGo: History['go'];
  let origBack: History['back'];
  let origStateDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    jest.useFakeTimers();
    __resetModalBackStackForTests();

    origPushState = window.history.pushState.bind(window.history);
    origReplaceState = window.history.replaceState.bind(window.history);
    origGo = window.history.go.bind(window.history);
    origBack = window.history.back.bind(window.history);
    origStateDescriptor = Object.getOwnPropertyDescriptor(
      History.prototype,
      'state'
    );

    mockHistory = new MockBrowserHistory('/page-a', {
      __NA: true,
      __PRIVATE_NEXTJS_INTERNALS_TREE: ['root'],
    });
    origReplaceState(mockHistory.current.state, '', '/page-a');

    // Mock window.history methods while updating jsdom URL via original replaceState
    jest
      .spyOn(window.history, 'pushState')
      .mockImplementation((state, title, url) => {
        const nextUrl =
          url == null || url === ''
            ? mockHistory.current.url
            : String(url);
        mockHistory.entries = mockHistory.entries.slice(
          0,
          mockHistory.index + 1
        );
        const parsed = new URL(nextUrl, 'http://localhost');
        const href = parsed.pathname + parsed.search + parsed.hash;
        mockHistory.entries.push({ state, url: href });
        mockHistory.index = mockHistory.entries.length - 1;
        origReplaceState(state, title, href);
      });

    jest
      .spyOn(window.history, 'replaceState')
      .mockImplementation((state, title, url) => {
        const nextUrl =
          url == null || url === ''
            ? mockHistory.current.url
            : String(url);
        const parsed = new URL(nextUrl, 'http://localhost');
        const href = parsed.pathname + parsed.search + parsed.hash;
        mockHistory.entries[mockHistory.index] = { state, url: href };
        origReplaceState(state, title, href);
      });

    jest.spyOn(window.history, 'go').mockImplementation((delta = 0) => {
      mockHistory.goCalls.push(delta);
      const nextIndex = mockHistory.index + delta;
      if (nextIndex < 0 || nextIndex >= mockHistory.entries.length) return;
      mockHistory.index = nextIndex;
      origReplaceState(
        mockHistory.current.state,
        '',
        mockHistory.current.url
      );
      window.dispatchEvent(
        new PopStateEvent('popstate', { state: mockHistory.current.state })
      );
    });

    jest.spyOn(window.history, 'back').mockImplementation(() => {
      window.history.go(-1);
    });

    Object.defineProperty(window.history, 'state', {
      configurable: true,
      get: () => mockHistory.current.state,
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
    void origPushState;
    void origGo;
    void origBack;
  });

  it('closes single modal on browser back and preserves Next.js state', () => {
    const onClose = jest.fn();
    const bubbleEvents: boolean[] = [];
    const bubbleListener = (e: PopStateEvent) => {
      bubbleEvents.push(isModalBackPopState(e));
    };
    window.addEventListener('popstate', bubbleListener);

    const unregister = registerModalBack(onClose);

    expect(mockHistory.entries).toHaveLength(2);
    expect(mockHistory.index).toBe(1);
    expect((mockHistory.current.state as Record<string, unknown>).__NA).toBe(
      true
    );

    // Simulate user swipe back
    window.history.back();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockHistory.index).toBe(0);
    expect(bubbleEvents).toEqual([true]);

    // Unregister after popstate close should NOT trigger extra history.go
    const goCountBefore = mockHistory.goCalls.length;
    unregister();
    jest.advanceTimersByTime(200);
    expect(mockHistory.goCalls.length).toBe(goCountBefore);

    window.removeEventListener('popstate', bubbleListener);
  });

  it('closes nested modals in LIFO order on consecutive backs', () => {
    const closeOrder: string[] = [];
    const un1 = registerModalBack(() => closeOrder.push('m1'));
    const un2 = registerModalBack(() => closeOrder.push('m2'));
    const un3 = registerModalBack(() => closeOrder.push('m3'));

    expect(mockHistory.entries).toHaveLength(4);
    expect(mockHistory.index).toBe(3);

    window.history.back();
    expect(closeOrder).toEqual(['m3']);
    expect(mockHistory.index).toBe(2);

    window.history.back();
    expect(closeOrder).toEqual(['m3', 'm2']);
    expect(mockHistory.index).toBe(1);

    window.history.back();
    expect(closeOrder).toEqual(['m3', 'm2', 'm1']);
    expect(mockHistory.index).toBe(0);

    un3();
    un2();
    un1();
    jest.advanceTimersByTime(200);
    expect(mockHistory.index).toBe(0);
  });

  it('cleans up sentinel history entry when modal is closed via UI button', () => {
    const onClose = jest.fn();
    const unregister = registerModalBack(onClose);
    expect(mockHistory.index).toBe(1);

    unregister();
    expect(mockHistory.index).toBe(1); // delayed cleanup

    jest.advanceTimersByTime(100);
    expect(mockHistory.index).toBe(0);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('reuses sentinel when switching directly from modal A to modal B (e.g. menu -> settings)', () => {
    const closeA = jest.fn();
    const closeB = jest.fn();

    const unA = registerModalBack(closeA);
    expect(mockHistory.entries).toHaveLength(2);
    expect(mockHistory.index).toBe(1);

    // Close A and synchronously open B
    unA();
    const unB = registerModalBack(closeB);

    jest.advanceTimersByTime(200);
    // Reused sentinel: no extra pushState, no history.go
    expect(mockHistory.entries).toHaveLength(2);
    expect(mockHistory.index).toBe(1);
    expect(mockHistory.goCalls).toHaveLength(0);

    // Swipe back closes B cleanly
    window.history.back();
    expect(closeA).not.toHaveBeenCalled();
    expect(closeB).toHaveBeenCalledTimes(1);
    expect(mockHistory.index).toBe(0);

    unB();
  });

  it('does not interrupt navigation when closing modal triggers router.push, and passes through stale sentinel on return', () => {
    // Previous page -> /page-a
    mockHistory.pushState({ __NA: true }, '', '/page-b');
    syncModalBackHistoryState();
    // Now entries: [0:/page-a, 1:/page-b]

    const onClose = jest.fn();
    const unregister = registerModalBack(onClose);
    // entries: [0:/page-a, 1:/page-b, 2:/page-b(sentinel)]
    expect(mockHistory.index).toBe(2);

    // User clicks link inside modal: closes modal + starts router.push('/play')
    unregister();
    notifyModalBackNavigationStarted();

    jest.advanceTimersByTime(200);
    // Must NOT have called history.go(-1)!
    expect(mockHistory.goCalls).toHaveLength(0);
    expect(mockHistory.index).toBe(2);

    // Next.js completes navigation to /play
    window.history.pushState({ __NA: true }, '', '/play');
    syncModalBackHistoryState();
    // entries: [0:/page-a, 1:/page-b, 2:/page-b(sentinel), 3:/play]
    expect(mockHistory.index).toBe(3);

    // User swipes back from /play -> returns to /page-b (index 2)
    window.history.back();
    expect(mockHistory.current.url).toBe('/page-b');
    expect(mockHistory.index).toBe(2);

    // User swipes back again from /page-b -> hits stale sentinel -> passes through directly to /page-a!
    window.history.back();
    expect(mockHistory.current.url).toBe('/page-a');
    expect(mockHistory.index).toBe(0);
  });

  it('preserves modal marker via getPreservedModalHistoryState during replaceState', () => {
    const onClose = jest.fn();
    const un = registerModalBack(onClose);

    const preserved = getPreservedModalHistoryState({});
    expect(preserved.__NA).toBeUndefined();
    window.history.replaceState(preserved, '', '/page-a?episode=2');

    window.history.back();
    expect(onClose).toHaveBeenCalledTimes(1);
    un();
  });

  it('works cleanly with useModalBackHandler React hook', () => {
    const onClose = jest.fn();

    function Demo({ open, enabled = true }: { open: boolean; enabled?: boolean }) {
      useModalBackHandler(open, onClose, { enabled });
      return <div>{open ? 'open' : 'closed'}</div>;
    }

    const { rerender } = render(<Demo open={false} />);
    expect(mockHistory.index).toBe(0);

    rerender(<Demo open={true} />);
    expect(mockHistory.index).toBe(1);

    act(() => {
      window.history.back();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockHistory.index).toBe(0);

    // Reopen with enabled=false -> should not push sentinel
    rerender(<Demo open={false} />);
    rerender(<Demo open={true} enabled={false} />);
    expect(mockHistory.index).toBe(0);
  });

  it('handles opening a new modal while an async cleanup history.go(-1) is in flight', () => {
    const closeM1 = jest.fn();
    const closeM2 = jest.fn();

    // Override go() to defer popstate asynchronously (like real browsers)
    const pendingGoes: Array<() => void> = [];
    jest.spyOn(window.history, 'go').mockImplementation((delta = 0) => {
      mockHistory.goCalls.push(delta);
      pendingGoes.push(() => {
        const nextIndex = mockHistory.index + delta;
        if (nextIndex < 0 || nextIndex >= mockHistory.entries.length) return;
        mockHistory.index = nextIndex;
        origReplaceState(
          mockHistory.current.state,
          '',
          mockHistory.current.url
        );
        window.dispatchEvent(
          new PopStateEvent('popstate', { state: mockHistory.current.state })
        );
      });
    });

    const un1 = registerModalBack(closeM1);
    expect(mockHistory.index).toBe(1);

    // Close M1 via UI button -> triggers deferred history.go(-1) after 80ms
    un1();
    jest.advanceTimersByTime(80);
    expect(pendingGoes).toHaveLength(1);

    // Before the async popstate arrives, user opens M2!
    const un2 = registerModalBack(closeM2);
    expect(mockHistory.index).toBe(2);

    // Now the in-flight cleanup popstate arrives
    pendingGoes.shift()?.();
    // M2 must stay open, and history index is aligned at 1 (depth=1)
    expect(closeM2).not.toHaveBeenCalled();
    expect(mockHistory.index).toBe(1);

    // User now swipes back -> closes M2 cleanly!
    window.history.back();
    pendingGoes.shift()?.();
    expect(closeM2).toHaveBeenCalledTimes(1);
    expect(mockHistory.index).toBe(0);

    un2();
  });

  it('suppresses cleanup automatically when clicking an anchor link inside a modal', () => {
    const onClose = jest.fn();
    const un = registerModalBack(onClose);
    expect(mockHistory.index).toBe(1);

    const anchor = document.createElement('a');
    anchor.href = '/play?id=123';
    document.body.appendChild(anchor);
    anchor.addEventListener('click', (e) => {
      // Prevent jsdom navigation error while allowing capture listener to observe click
      e.preventDefault();
    });
    // Dispatch a non-defaultPrevented click first to verify capture phase
    const clickEvent = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      button: 0,
    });
    anchor.dispatchEvent(clickEvent);
    un();

    jest.advanceTimersByTime(200);
    expect(mockHistory.goCalls).toHaveLength(0);
    anchor.remove();
  });

  it('closes all skipped layers in LIFO order when jumping back multiple entries at once', () => {
    const order: string[] = [];

    const un1 = registerModalBack(() => order.push('m1'));
    const un2 = registerModalBack(() => {
      order.push('m2');
      throw new Error('boom');
    });
    const un3 = registerModalBack(() => order.push('m3'));

    // Jump straight from depth 3 back to depth 0
    window.history.go(-3);

    expect(order).toEqual(['m3', 'm2', 'm1']);
    expect(mockHistory.index).toBe(0);

    un3();
    un2();
    un1();
  });

  it('ignores forward navigation onto stale sentinel and stale markers from previous sessions', () => {
    const onClose = jest.fn();
    const un = registerModalBack(onClose);
    window.history.back();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockHistory.index).toBe(0);
    un();

    // Forward button onto the popped sentinel should NOT crash or auto-back
    const goCountBefore = mockHistory.goCalls.length;
    window.history.go(1);
    expect(mockHistory.index).toBe(1);
    expect(mockHistory.goCalls.length).toBe(goCountBefore + 1);

    // Stale marker from another session is treated as depth 0
    mockHistory.replaceState(
      { __NA: true, __mtvModalBack: { session: 'old_session', depth: 2 } },
      '',
      '/page-a'
    );
    const onClose2 = jest.fn();
    const un2 = registerModalBack(onClose2);
    // Should push a new entry rather than reusing another session's marker
    expect(mockHistory.index).toBe(2);
    window.history.back();
    expect(onClose2).toHaveBeenCalledTimes(1);
    un2();
  });

  it('cleans up sentinel automatically when conditionally rendered modal unmounts', () => {
    const onClose = jest.fn();

    function ConditionalModal() {
      useModalBackHandler(true, onClose);
      return <div>modal</div>;
    }

    const { unmount } = render(<ConditionalModal />);
    expect(mockHistory.index).toBe(1);

    unmount();
    jest.advanceTimersByTime(100);
    expect(mockHistory.index).toBe(0);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('identifies modal popstate even when an external listener runs BEFORE modal-back-stack', () => {
    const onClose = jest.fn();
    const earlyResults: boolean[] = [];
    const lateResults: boolean[] = [];

    // Register a capture listener BEFORE modal-back-stack initializes so it is guaranteed
    // to execute earlier (reproducing real browsers where AT_TARGET listeners run in registration order)
    const earlyListener = (e: PopStateEvent) => {
      earlyResults.push(isModalBackPopState(e));
    };
    const lateListener = (e: PopStateEvent) => {
      lateResults.push(isModalBackPopState(e));
    };
    window.addEventListener('popstate', earlyListener, true);

    const un = registerModalBack(onClose);
    window.addEventListener('popstate', lateListener);

    // 1. User swipes back to close modal
    window.history.back();
    expect(earlyResults).toEqual([true]);
    expect(lateResults).toEqual([true]);
    // Must only close once even though both earlyListener and modal-back-stack saw the event
    expect(onClose).toHaveBeenCalledTimes(1);
    un();

    // 2. Programmatic UI close triggers delayed cleanup history.go(-1)
    const onClose2 = jest.fn();
    const un2 = registerModalBack(onClose2);
    un2();
    jest.advanceTimersByTime(100);
    expect(earlyResults).toEqual([true, true]);
    expect(lateResults).toEqual([true, true]);
    expect(onClose2).not.toHaveBeenCalled();

    // 3. Normal cross-page back navigation still returns false
    mockHistory.pushState({ __NA: true }, '', '/page-b');
    syncModalBackHistoryState();
    window.history.back();
    expect(earlyResults).toEqual([true, true, false]);
    expect(lateResults).toEqual([true, true, false]);

    window.removeEventListener('popstate', earlyListener, true);
    window.removeEventListener('popstate', lateListener);
  });
});
