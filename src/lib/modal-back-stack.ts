'use client';

const MODAL_STATE_KEY = '__mtvModalBack';
const CLEANUP_DELAY_MS = 80;
const NAV_SUPPRESS_MS = 1500;
const PROGRAMMATIC_GUARD_MS = 500;

interface ModalHistoryMarker {
  session: string;
  depth: number;
}

interface ModalEntry {
  id: number;
  onClose: () => void;
}

let sessionId = createSessionId();
let initialized = false;
let nextEntryId = 0;

let stack: ModalEntry[] = [];
let lastKnownDepth = 0;
let lastKnownHref = '';

let cleanupTimer: ReturnType<typeof setTimeout> | null = null;
let programmaticBackInFlight = 0;
let programmaticGuardTimer: ReturnType<typeof setTimeout> | null = null;
let passThroughInFlight = false;
let passThroughTimer: ReturnType<typeof setTimeout> | null = null;
let navSuppressUntil = 0;

// 记录已处理与已被弹窗返回栈消费的 popstate 事件。
// 使用 WeakSet 支持任意监听器顺序（真实浏览器中 window 上的 popstate 处于 AT_TARGET 阶段，
// 按注册顺序而非 capture 优先执行）以及嵌套同步派发场景。
let processedPopStateEvents = new WeakSet<Event>();
let handledPopStateEvents = new WeakSet<Event>();

function createSessionId(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function getCurrentHref(): string {
  if (typeof window === 'undefined') return '';
  return (
    window.location.pathname + window.location.search + window.location.hash
  );
}

function readMarker(state: unknown): ModalHistoryMarker | null {
  if (!state || typeof state !== 'object') return null;
  const raw = (state as Record<string, unknown>)[MODAL_STATE_KEY];
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<ModalHistoryMarker>;
  if (
    typeof candidate.session === 'string' &&
    typeof candidate.depth === 'number' &&
    Number.isFinite(candidate.depth) &&
    candidate.depth > 0
  ) {
    return {
      session: candidate.session,
      depth: candidate.depth,
    };
  }
  return null;
}

function readMarkerDepth(state: unknown): number {
  const marker = readMarker(state);
  if (!marker || marker.session !== sessionId) return 0;
  return marker.depth;
}

/**
 * 供外部调用 window.history.replaceState 时保留弹窗返回标记（不复制 Next.js 内部字段，
 * 以便 Next.js App Router 依然能够把 URL 变化同步到 useSearchParams）。
 */
export function getPreservedModalHistoryState(
  baseState?: Record<string, unknown> | null
): Record<string, unknown> {
  const next: Record<string, unknown> =
    baseState && typeof baseState === 'object' ? { ...baseState } : {};
  if (typeof window === 'undefined') return next;
  const marker = readMarker(window.history.state);
  if (marker && marker.session === sessionId) {
    next[MODAL_STATE_KEY] = marker;
  }
  return next;
}

function cancelScheduledCleanup(): void {
  if (cleanupTimer !== null) {
    clearTimeout(cleanupTimer);
    cleanupTimer = null;
  }
}

function clearProgrammaticGuard(): void {
  if (programmaticGuardTimer !== null) {
    clearTimeout(programmaticGuardTimer);
    programmaticGuardTimer = null;
  }
}

function armProgrammaticGuard(): void {
  clearProgrammaticGuard();
  programmaticGuardTimer = setTimeout(() => {
    programmaticGuardTimer = null;
    programmaticBackInFlight = 0;
    if (typeof window !== 'undefined') {
      lastKnownDepth = readMarkerDepth(window.history.state);
      lastKnownHref = getCurrentHref();
    }
  }, PROGRAMMATIC_GUARD_MS);
}

function pushSentinel(depth: number): void {
  if (typeof window === 'undefined') return;
  try {
    const prevState =
      window.history.state && typeof window.history.state === 'object'
        ? (window.history.state as Record<string, unknown>)
        : {};
    const nextState: Record<string, unknown> = {
      ...prevState,
      [MODAL_STATE_KEY]: {
        session: sessionId,
        depth,
      } satisfies ModalHistoryMarker,
    };
    // 传入 null 保持当前 URL 不变；同时保留 prevState 中的 Next.js 内部字段（如 __NA / tree），
    // 避免触发 Next.js App Router 整页重载或多余的 ACTION_RESTORE。
    window.history.pushState(nextState, '', null);
    lastKnownDepth = depth;
    lastKnownHref = getCurrentHref();
  } catch {
    // 受限环境（如 sandbox iframe）下忽略历史栈操作
  }
}

function performCleanupIfSafe(): void {
  if (typeof window === 'undefined') return;
  if (Date.now() < navSuppressUntil) {
    // 刚发起路由跳转时严禁调用 history.go，避免取消或回退正在进行中的导航。
    // 遗留的同页哨兵将由 popstate 中的“穿透回退”逻辑兜底。
    return;
  }
  const currentHref = getCurrentHref();
  if (currentHref !== lastKnownHref) {
    lastKnownHref = currentHref;
    lastKnownDepth = readMarkerDepth(window.history.state);
    return;
  }
  const actualDepth = readMarkerDepth(window.history.state);
  const desiredDepth = stack.length;
  if (actualDepth <= desiredDepth) {
    lastKnownDepth = actualDepth;
    return;
  }
  const delta = actualDepth - desiredDepth;
  programmaticBackInFlight += 1;
  armProgrammaticGuard();
  try {
    window.history.go(-delta);
  } catch {
    programmaticBackInFlight = Math.max(0, programmaticBackInFlight - 1);
  }
}

function scheduleCleanup(): void {
  cancelScheduledCleanup();
  cleanupTimer = setTimeout(() => {
    cleanupTimer = null;
    performCleanupIfSafe();
  }, CLEANUP_DELAY_MS);
}

function handlePopState(event: PopStateEvent): void {
  if (processedPopStateEvents.has(event)) return;
  processedPopStateEvents.add(event);

  const nextHref = getCurrentHref();
  const nextDepth = readMarkerDepth(event.state ?? window.history.state);
  const prevDepth = lastKnownDepth;
  const prevHref = lastKnownHref;

  lastKnownDepth = nextDepth;
  lastKnownHref = nextHref;

  // 1. 自身程序化清理多余哨兵触发的 popstate
  if (programmaticBackInFlight > 0) {
    programmaticBackInFlight -= 1;
    if (programmaticBackInFlight === 0) {
      clearProgrammaticGuard();
    }
    handledPopStateEvents.add(event);
    if (nextDepth > stack.length && nextHref === prevHref) {
      scheduleCleanup();
    }
    return;
  }

  // 2. 当前存在已打开弹窗，且这是一次返回（深度减小）
  if (stack.length > 0 && nextDepth < prevDepth) {
    cancelScheduledCleanup();
    handledPopStateEvents.add(event);

    const targetCount = Math.max(0, nextDepth);
    const toClose: ModalEntry[] = [];
    while (stack.length > targetCount) {
      const top = stack.pop();
      if (top) toClose.push(top);
    }
    // 兜底：若因特殊情况深度与栈长未完全对齐，至少关闭当前最顶层弹窗
    if (toClose.length === 0 && stack.length > 0) {
      const top = stack.pop();
      if (top) toClose.push(top);
    }

    for (const entry of toClose) {
      try {
        entry.onClose();
      } catch {
        // 隔离单个弹窗关闭回调异常，不影响其余清理流程
      }
    }
    return;
  }

  // 3. 当前无弹窗，但从本页遗留的废弃哨兵退回到了同 URL 的更浅层 -> 立即穿透回退到上一页
  if (
    stack.length === 0 &&
    prevDepth > 0 &&
    nextDepth < prevDepth &&
    nextHref === prevHref
  ) {
    cancelScheduledCleanup();
    handledPopStateEvents.add(event);
    if (!passThroughInFlight) {
      passThroughInFlight = true;
      if (passThroughTimer !== null) clearTimeout(passThroughTimer);
      passThroughTimer = setTimeout(() => {
        passThroughTimer = null;
        passThroughInFlight = false;
      }, 250);
      const stepsBack = nextDepth + 1;
      try {
        window.history.go(-stepsBack);
      } catch {
        passThroughInFlight = false;
      }
    }
  }
}

function handleDocumentClick(event: MouseEvent): void {
  if (event.defaultPrevented) return;
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }
  const target = event.target as HTMLElement | null;
  const anchor = target?.closest?.('a') as HTMLAnchorElement | null;
  if (!anchor || !anchor.href) return;
  if (anchor.target && anchor.target !== '_self') return;
  if (anchor.hasAttribute('download')) return;

  try {
    const targetUrl = new URL(anchor.href, window.location.href);
    const currentUrl = new URL(window.location.href);
    if (
      targetUrl.href !== currentUrl.href &&
      !(
        targetUrl.pathname === currentUrl.pathname &&
        targetUrl.search === currentUrl.search &&
        targetUrl.hash === '#'
      )
    ) {
      notifyModalBackNavigationStarted();
    }
  } catch {
    // 忽略非法 URL
  }
}

function handlePageHide(): void {
  cancelScheduledCleanup();
}

function ensureInitialized(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  lastKnownHref = getCurrentHref();
  lastKnownDepth = readMarkerDepth(window.history.state);
  // 注册全局 popstate 监听器（配合 isModalBackPopState 的幂等消费，不依赖注册顺序）
  window.addEventListener('popstate', handlePopState, true);
  document.addEventListener('click', handleDocumentClick, true);
  window.addEventListener('pagehide', handlePageHide);
}

/**
 * 通知弹窗返回栈即将发生路由导航（例如 router.push/replace/back/forward 或点击链接），
 * 以抑制待执行的哨兵清理，防止异步 history.go 打断路由跳转。
 */
export function notifyModalBackNavigationStarted(): void {
  cancelScheduledCleanup();
  navSuppressUntil = Date.now() + NAV_SUPPRESS_MS;
}

/**
 * 在路由变更完成后同步当前历史栈状态（供 TopProgressBar 在 pathname/searchParams 变化时调用）。
 */
export function syncModalBackHistoryState(): void {
  if (typeof window === 'undefined') return;
  ensureInitialized();
  const currentHref = getCurrentHref();
  if (currentHref !== lastKnownHref) {
    cancelScheduledCleanup();
    lastKnownHref = currentHref;
    lastKnownDepth = readMarkerDepth(window.history.state);
  }
}

/**
 * 判断某个 popstate 事件是否已被弹窗返回栈拦截处理（关闭弹窗或清理哨兵）。
 * 用于避免 TopProgressBar 等监听器在关闭弹窗时误触发顶部加载条或重置滚动。
 *
 * 注意：真实浏览器中 window 自身的 popstate 属于 AT_TARGET 阶段，监听器按注册顺序执行
 * （而非 capture 优先于 bubble）。因此这里在事件尚未被 handlePopState 处理时主动幂等消费，
 * 确保即使调用方比弹窗返回栈更早注册监听器，也能准确判断且不会重复关闭弹窗。
 */
export function isModalBackPopState(event?: Event | null): boolean {
  if (!event) return false;
  if (
    initialized &&
    event.type === 'popstate' &&
    !processedPopStateEvents.has(event)
  ) {
    handlePopState(event as PopStateEvent);
  }
  return handledPopStateEvents.has(event);
}

/**
 * 注册一个打开中的弹窗到全局返回拦截栈。
 * 返回对应的注销函数（弹窗非返回关闭或组件卸载时调用）。
 */
export function registerModalBack(onClose: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  ensureInitialized();
  cancelScheduledCleanup();

  const entry: ModalEntry = {
    id: ++nextEntryId,
    onClose,
  };
  stack.push(entry);

  const neededDepth = stack.length;
  const currentHref = getCurrentHref();
  lastKnownHref = currentHref;

  if (programmaticBackInFlight > 0) {
    // 上一次延迟清理的 history.go 正在异步飞行中；推入一条新哨兵使最终落点与 neededDepth 对齐
    pushSentinel(neededDepth);
  } else {
    const actualDepth = readMarkerDepth(window.history.state);
    if (actualDepth >= neededDepth) {
      // 直接复用同页空闲哨兵，避免多余历史记录
      lastKnownDepth = actualDepth;
    } else {
      for (let depth = actualDepth + 1; depth <= neededDepth; depth += 1) {
        pushSentinel(depth);
      }
    }
  }

  let unregistered = false;
  return () => {
    if (unregistered) return;
    unregistered = true;
    const index = stack.indexOf(entry);
    if (index === -1) {
      // 已通过浏览器返回（popstate）出栈关闭
      return;
    }
    stack.splice(index, 1);
    scheduleCleanup();
  };
}

/**
 * 仅用于单元测试重置模块状态。
 */
export function __resetModalBackStackForTests(): void {
  cancelScheduledCleanup();
  clearProgrammaticGuard();
  if (passThroughTimer !== null) {
    clearTimeout(passThroughTimer);
    passThroughTimer = null;
  }
  if (initialized && typeof window !== 'undefined') {
    window.removeEventListener('popstate', handlePopState, true);
    document.removeEventListener('click', handleDocumentClick, true);
    window.removeEventListener('pagehide', handlePageHide);
  }
  initialized = false;
  sessionId = createSessionId();
  nextEntryId = 0;
  stack = [];
  lastKnownDepth = 0;
  lastKnownHref = '';
  programmaticBackInFlight = 0;
  passThroughInFlight = false;
  navSuppressUntil = 0;
  processedPopStateEvents = new WeakSet<Event>();
  handledPopStateEvents = new WeakSet<Event>();
}
