/* eslint-env jest */
import { act, renderHook, waitFor } from '@testing-library/react';

import { resolveDanmaku } from '@/lib/danmaku/playback';
import {
  isNextEpisodeDanmakuPreloadEnabled,
  NEXT_EPISODE_DANMAKU_PRELOAD_DELAY_MS,
  useDeferredDanmakuPreload,
  useEpisodeDanmaku,
} from '@/hooks/useEpisodeDanmaku';

jest.mock('@/lib/danmaku/playback', () => ({
  ...jest.requireActual('@/lib/danmaku/playback'),
  resolveDanmaku: jest.fn(),
}));
jest.mock('@/lib/danmaku/traditional-to-simplified', () => ({
  convertDanmakuText: (t) => t,
}));
const video = {
  source: 'x',
  id: '1',
  title: '星河',
  year: '2025',
  episodes: ['a', 'b'],
  episodes_titles: ['第1集', '第2集'],
};
const resultFor = (episodeId) => ({
  comments: [{ p: '1,1', m: `弹幕${episodeId}`, cid: episodeId }],
  selection: {
    animeId: 2,
    animeTitle: '星河',
    episodeId,
    episodeTitle: `第${episodeId}集`,
  },
});
function player() {
  const plugin = {
    reset: jest.fn(),
    config: jest.fn(),
    load: jest.fn(),
    show: jest.fn(),
    hide: jest.fn(),
  };
  return {
    plugins: { artplayerPluginDanmuku: plugin },
    emit: jest.fn(),
    notice: {},
  };
}
const ref = (current) => ({ current });
function setup() {
  const owner = player();
  const args = {
    video,
    index: 0,
    player: ref(owner),
    plugin: ref(null),
    filter: ref(null),
    settings: ref({
      speed: 5,
      opacity: 1,
      fontSize: 20,
      marginTop: 4,
      marginBottom: 8,
      synchronousPlayback: true,
    }),
  };
  const hook = renderHook((props) => useEpisodeDanmaku(props), {
    initialProps: args,
  });
  act(() => hook.result.current.attach(owner));
  return { ...hook, owner, args, plugin: args.plugin.current };
}
let pending;
beforeEach(() => {
  pending = [];
  localStorage.clear();
  sessionStorage.clear();
  resolveDanmaku
    .mockReset()
    .mockImplementation(
      (video, i, signal, request) =>
        new Promise((done) => pending.push({ done, video, i, signal, request }))
    );
});
const finish = async (i, data) =>
  act(async () => {
    pending[i].done(data);
  });

test('上集比下集晚返回也不上屏，切到同下标的其他片源清屏并丢弃旧弹窗', async () => {
  const { result, rerender, args, owner, plugin } = setup();
  expect(pending).toHaveLength(1);
  rerender({ ...args, index: 1 });
  expect(pending[0].signal.aborted).toBe(true);
  await finish(1, resultFor(2));
  await finish(0, resultFor(1));
  expect(result.current.selection.episodeId).toBe(2);
  expect(plugin.config.mock.calls.at(-1)[0].danmuku[0].text).toBe('弹幕2');
  rerender({ ...args, index: 1, video: { ...video, source: 'y' } });
  expect(result.current.selection).toBeNull();
  expect(plugin.config.mock.calls.at(-1)[0].danmuku).toEqual([]);
  expect(owner.emit).toHaveBeenCalledWith('danmaku:loaded');
  rerender({ ...args, index: 1, video: { ...video, activeLine: 'line2' } });
  await finish(2, { choices: [{ animeId: 5 }] });
  expect(result.current.choices).toEqual([]);
  expect(result.current.loading).toBe(true);
  await finish(3, {});
  expect(result.current.loading).toBe(false);
  expect(result.current.selection).toBeNull();
});

test('手选优先；切回同一集仍不接受上一次访问的回包或手动上传回调', async () => {
  const { result, rerender, args, plugin } = setup();
  const oldSelect = result.current.select;
  act(() => {
    result.current.select({ manual: resultFor(42).selection });
  });
  expect(pending[0].signal.aborted).toBe(true);
  await finish(1, resultFor(42));
  expect(result.current.selection.episodeId).toBe(42);
  rerender({ ...args, index: 1 });
  rerender({ ...args });
  act(() => {
    oldSelect({ upload: resultFor(99).comments });
  });
  expect(pending).toHaveLength(4);
  await finish(3, resultFor(3));
  await finish(0, resultFor(1));
  expect(plugin.config.mock.calls.at(-1)[0].danmuku[0].text).toBe('弹幕3');
});

test('销毁立即撤销；重建重新加载，旧 ready 和旧 destroy 不影响新播放器', async () => {
  const { result, args, owner, unmount } = setup();
  const next = player();
  act(() => {
    result.current.detach(owner);
    args.player.current = next;
    result.current.attach(next);
  });
  expect(pending[0].signal.aborted).toBe(true);
  act(() => {
    result.current.attach(owner);
    result.current.detach(owner);
    result.current.attach(next);
  });
  expect(pending).toHaveLength(2);
  await finish(0, resultFor(1));
  expect(result.current.selection).toBeNull();
  await finish(1, resultFor(2));
  expect(result.current.selection.episodeId).toBe(2);
  act(() => {
    result.current.preload();
  });
  expect(pending[2].i).toBe(1);
  unmount();
  expect(pending[2].signal.aborted).toBe(true);
});

test('手选源超时结束加载，重试仍用该源，旧回包不能改弹幕或缓存身份', async () => {
  jest.useFakeTimers();
  try {
    const { result, plugin } = setup();
    const choice = { source: { animeId: 2, animeTitle: '星河' } };
    act(() => {
      result.current.select(choice);
    });
    expect(result.current.loading).toBe(true);
    await act(async () => {
      jest.advanceTimersByTime(30000);
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.settled).toBe(true);
    expect(result.current.error).toBe('timeout');
    expect(pending[1].signal.aborted).toBe(true);
    act(() => {
      result.current.retry();
    });
    expect(pending[2].request).toMatchObject(choice);
    expect(pending[2].request.sessionCache).toBeDefined();
    expect(pending[2].request.sessionCache).not.toBe(
      pending[1].request.sessionCache
    );
    expect(result.current.loading).toBe(true);
    await finish(2, resultFor(2));
    await finish(1, resultFor(1));
    expect(result.current.selection.episodeId).toBe(2);
    expect(result.current.error).toBeFalsy();
    expect(plugin.config.mock.calls.at(-1)[0].danmuku[0].text).toBe('弹幕2');
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});

test('手动切集后不触发旧超时或旧重试；慢回包在截止前仍可显示', async () => {
  jest.useFakeTimers();
  try {
    const { result, args, rerender, unmount } = setup();
    const oldRetry = result.current.retry;
    act(() => {
      jest.advanceTimersByTime(22000);
    });
    rerender({ ...args, index: 1 });
    act(() => {
      oldRetry();
      jest.advanceTimersByTime(10000);
    });
    expect(pending).toHaveLength(2);
    expect(result.current.loading).toBe(true);
    await finish(1, resultFor(2));
    expect(result.current.selection.episodeId).toBe(2);
    expect(result.current.loading).toBe(false);
    rerender(args);
    unmount();
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});

test('无源、缺集、空评论与网络错误分别提示，切集立即丢弃旧手选入口', async () => {
  const { result, rerender, args } = setup();
  await finish(0, { notFound: true });
  expect(result.current.notice).toBe('notFound');
  expect(result.current.error).toBeUndefined();
  rerender({ ...args, index: 1 });
  expect(result.current.notice).toBeUndefined();
  const candidate = { animeId: 3, animeTitle: '星河' };
  await finish(1, { candidates: [candidate], keyword: '星河' });
  expect(result.current.notice).toBe('unmatched');
  act(() => result.current.choose());
  expect(result.current.picker).toEqual({ candidates: [candidate], keyword: '星河' });
  expect(result.current.notice).toBeUndefined();
  expect(pending).toHaveLength(2);
  rerender(args);
  expect(result.current.picker).toBeUndefined();
  await finish(2, { ...resultFor(1), comments: [] });
  expect(result.current.notice).toBe('empty');
  act(() => result.current.dismiss());
  expect(result.current.notice).toBeUndefined();
  rerender({ ...args, index: 1 });
  await finish(3, { choices: [candidate, { ...candidate, animeId: 4 }] });
  expect(result.current.notice).toBeUndefined();
  expect(result.current.choices).toHaveLength(2);
});

test('网络失败后可重试，切集不再显示错误；预加载遵守实际下一集', async () => {
  const { result, rerender, args } = setup();
  await finish(0, Promise.reject(new Error('network')));
  expect(result.current.error).toBe('failed');
  expect(result.current.loading).toBe(false);
  act(() => {
    result.current.retry();
  });
  await finish(1, resultFor(1));
  expect(result.current.error).toBeFalsy();
  act(() => {
    result.current.preload(-1);
  });
  expect(pending).toHaveLength(2);
  rerender({
    ...args,
    video: {
      ...video,
      episodes: ['a', 'b', 'c'],
      episodes_titles: ['第1期', '沉浸版第1期', '第2期'],
    },
  });
  await finish(2, resultFor(1));
  act(() => {
    result.current.preload(2);
  });
  expect(pending[3].i).toBe(2);
  expect(pending[3].request.background).toBe(true);
});

test('换源目录后到时重新核对，等值目录不重载，迟到的旧请求不能覆盖；预载用同一映射', async () => {
  const { result, args, rerender } = setup();
  const v = { ...video, year:'2026', type_name:'综艺', episodes_titles:['第20261010期', '第20261011期'] };
  const hints = [{date:'20261010',issue:1,part:'上'}, {date:'20261011',issue:1,part:'下'}];
  rerender({...args, video:v});
  rerender({...args, video:v, hints});
  expect(pending[1].signal.aborted).toBe(true);
  expect(pending[2].request.hints).toEqual(hints);
  await finish(2, resultFor(11));
  await finish(1, resultFor(99));
  rerender({...args, video:v, hints:[...hints]});
  expect(result.current.selection.episodeId).toBe(11);
  expect(pending).toHaveLength(3);
  act(() => result.current.preload(1));
  expect(pending[3].request).toMatchObject({ background:true, hints });
  act(() => result.current.select({manual:resultFor(12).selection}));
  await finish(4, resultFor(12));
  rerender({...args, video:v, hints:['blocked',null]});
  expect(result.current.selection.episodeId).toBe(12);
  expect(pending).toHaveLength(5);
});

test('重渲染等值目录不反复开始加载；插件意外丢失也能退出加载', async () => {
  const { result, args, rerender } = setup();
  rerender({
    ...args,
    video: { ...video, episodes_titles: [...video.episodes_titles] },
  });
  expect(pending).toHaveLength(1);
  args.plugin.current = null;
  await finish(0, resultFor(1));
  expect(result.current.loading).toBe(false);
  expect(result.current.selection).toBeNull();
});

test('重新挂载同一播放器的新插件不会永久保留 loading', async () => {
  const { result, owner } = setup();
  owner.plugins = player().plugins;
  act(() => {
    result.current.attach(owner);
  });
  expect(pending).toHaveLength(2);
  await finish(1, resultFor(2));
  await finish(0, resultFor(1));
  expect(result.current.loading).toBe(false);
  expect(result.current.selection.episodeId).toBe(2);
});

test('已下载但记忆开关关闭时可直接显示，不重新加载或影响下一集', async () => {
  localStorage.setItem('danmaku_display_enabled', 'false');
  const { result, plugin, args, rerender } = setup();
  await finish(0, resultFor(1));
  expect(result.current.hidden).toBe(true);
  expect(plugin.show).not.toHaveBeenCalled();
  act(() => result.current.reveal());
  expect(plugin.show).toHaveBeenCalledTimes(1);
  expect(result.current.hidden).toBeFalsy();
  expect(pending).toHaveLength(1);
  rerender({ ...args, index: 1 });
  await finish(1, { comments: [] });
  expect(result.current.hidden).toBeFalsy();
});

test('禁用自动加载不会弹窗或预加载，手选仍可用并遵守过滤、上限与显示开关', async () => {
  localStorage.setItem('disableAutoLoadDanmaku', 'true');
  localStorage.setItem('danmaku_display_enabled', 'false');
  localStorage.setItem('danmakuMaxCount', '1');
  const { result, args, plugin } = setup();
  act(() => {
    result.current.preload();
  });
  expect(pending).toHaveLength(0);
  expect(result.current.settled).toBe(true);
  args.filter.current = {
    rules: [{ type: 'normal', enabled: true, keyword: '弹幕1' }],
  };
  act(() => {
    result.current.select({ manual: resultFor(4).selection });
  });
  await finish(0, {
    ...resultFor(4),
    comments: [1, 2, 3].map((i) => resultFor(i).comments[0]),
  });
  await waitFor(() => expect(result.current.count).toBe(1));
  expect(plugin.hide).toHaveBeenCalled();
  expect(result.current.selection.danmakuOriginalCount).toBe(2);
  expect(plugin.config.mock.calls.at(-1)[0].danmuku[0].text).toBe('弹幕2');
});

test('月之暗面（disabled / special=1 / 特殊源 key）完全不加载、不手选、不预加载弹幕', () => {
  const owner = player();
  const baseArgs = {
    video,
    index: 0,
    disabled: true,
    player: ref(owner),
    plugin: ref(null),
    filter: ref(null),
    settings: ref({
      speed: 5,
      opacity: 1,
      fontSize: 20,
      marginTop: 4,
      marginBottom: 8,
      synchronousPlayback: true,
    }),
  };
  const { result, unmount } = renderHook((props) => useEpisodeDanmaku(props), {
    initialProps: baseArgs,
  });
  act(() => result.current.attach(owner));
  act(() => {
    result.current.select({ manual: resultFor(4).selection });
    result.current.retry();
    result.current.preload(1);
  });
  expect(pending).toHaveLength(0);
  expect(result.current.settled).toBe(true);
  expect(result.current.loading).toBe(false);
  expect(result.current.scope).toBe('');
  unmount();

  const prevUrl = window.location.href;
  const prevConfig = window.RUNTIME_CONFIG;
  try {
    window.history.replaceState({}, '', '/play?special=1&source=x&id=1');
    const specialCtx = setup();
    act(() => {
      specialCtx.result.current.select({ manual: resultFor(5).selection });
      specialCtx.result.current.preload(1);
    });
    expect(pending).toHaveLength(0);
    expect(specialCtx.result.current.settled).toBe(true);
    specialCtx.unmount();

    window.history.replaceState({}, '', '/play?source=adult_api&id=1');
    window.RUNTIME_CONFIG = { SPECIAL_SOURCE_APIS: ['adult_api'] };
    const specialKeyOwner = player();
    const specialKeyArgs = {
      ...baseArgs,
      disabled: false,
      video: { ...video, source: 'adult_api' },
      player: ref(specialKeyOwner),
      plugin: ref(null),
    };
    const specialKeyHook = renderHook((props) => useEpisodeDanmaku(props), {
      initialProps: specialKeyArgs,
    });
    act(() => specialKeyHook.result.current.attach(specialKeyOwner));
    act(() => specialKeyHook.result.current.preload(1));
    expect(pending).toHaveLength(0);
    expect(specialKeyHook.result.current.settled).toBe(true);
    specialKeyHook.unmount();
  } finally {
    window.history.replaceState({}, '', prevUrl);
    window.RUNTIME_CONFIG = prevConfig;
  }
});

test('同剧切集、预加载与 hints 重跑复用 sessionCache；切剧/换源/换线路/禁用/retry 重置缓存', async () => {
  const { result, args, rerender } = setup();
  const initialCache = pending[0].request.sessionCache;
  expect(initialCache).toBeDefined();
  await finish(0, resultFor(1));

  // 后台预加载复用同一份 sessionCache
  act(() => {
    result.current.preload(1);
  });
  expect(pending[1].request.sessionCache).toBe(initialCache);

  // 同剧切集复用同一份 sessionCache
  rerender({ ...args, index: 1 });
  expect(pending[2].request.sessionCache).toBe(initialCache);

  // hints 晚到重跑复用同一份 sessionCache
  const hints = [{ date: '20261010', issue: 1, part: '上' }, null];
  rerender({ ...args, index: 1, hints });
  expect(pending[3].request.sessionCache).toBe(initialCache);

  // 显式 retry 清空并重建 sessionCache
  initialCache.search.set('星河', { value: { success: true, animes: [] }, expiresAt: Date.now() + 60000 });
  act(() => {
    result.current.retry();
  });
  const afterRetryCache = pending[4].request.sessionCache;
  expect(afterRetryCache).toBeDefined();
  expect(afterRetryCache).not.toBe(initialCache);
  expect(initialCache.search.size).toBe(0);

  // 换源（showScope 变化）重置 sessionCache
  rerender({ ...args, index: 1, video: { ...video, source: 'y' } });
  const otherSourceCache = pending[5].request.sessionCache;
  expect(otherSourceCache).toBeDefined();
  expect(otherSourceCache).not.toBe(afterRetryCache);

  // 换线路（showScope 变化）重置 sessionCache
  rerender({
    ...args,
    index: 1,
    video: { ...video, source: 'y', activeLine: 'line2' },
  });
  const otherLineCache = pending[6].request.sessionCache;
  expect(otherLineCache).toBeDefined();
  expect(otherLineCache).not.toBe(otherSourceCache);

  // 切剧（showScope 变化）重置 sessionCache
  rerender({
    ...args,
    index: 0,
    video: { ...video, id: '2', title: '新剧' },
  });
  const otherShowCache = pending[7].request.sessionCache;
  expect(otherShowCache).toBeDefined();
  expect(otherShowCache).not.toBe(otherLineCache);

  // 禁用弹幕清空缓存，重新启用后拿到全新缓存实例
  otherShowCache.search.set('新剧', { value: { success: true, animes: [] }, expiresAt: Date.now() + 60000 });
  rerender({
    ...args,
    index: 0,
    disabled: true,
    video: { ...video, id: '2', title: '新剧' },
  });
  expect(otherShowCache.search.size).toBe(0);
  rerender({
    ...args,
    index: 0,
    disabled: false,
    video: { ...video, id: '2', title: '新剧' },
  });
  expect(pending[8].request.sessionCache).not.toBe(otherShowCache);
});

test('preload 进行中或已成功时不重复触发，网络失败 reject 时清空 next.current 允许兜底重试', async () => {
  const { result } = setup();
  await finish(0, resultFor(1));

  // 首次预加载进行中，再次调用不重复触发
  act(() => {
    result.current.preload(1);
    result.current.preload(1);
  });
  expect(pending).toHaveLength(2);

  // 预加载网络失败 reject 后清空 next.current，允许 90% 兜底重试
  await act(async () => {
    pending[1].done(Promise.reject(new Error('network error')));
  });
  act(() => {
    result.current.preload(1);
  });
  expect(pending).toHaveLength(3);

  // 重试成功后再次调用不重复触发
  await finish(2, resultFor(2));
  act(() => {
    result.current.preload(1);
  });
  expect(pending).toHaveLength(3);
});

test('下集弹幕预加载默认开启（未设置 localStorage 时为 true），仅显式设为 false 关闭', () => {
  expect(localStorage.getItem('nextEpisodeDanmakuPreload')).toBeNull();
  expect(isNextEpisodeDanmakuPreloadEnabled()).toBe(true);

  localStorage.setItem('nextEpisodeDanmakuPreload', 'true');
  expect(isNextEpisodeDanmakuPreloadEnabled()).toBe(true);

  localStorage.setItem('nextEpisodeDanmakuPreload', 'false');
  expect(isNextEpisodeDanmakuPreloadEnabled()).toBe(false);
});

test('当前集弹幕匹配完成后延迟 3 秒后台预加载下一集；切集、卸载或关闭开关时清理定时器', () => {
  jest.useFakeTimers();
  try {
    const preload = jest.fn();
    const baseProps = {
      video,
      disabled: false,
      settled: true,
      loading: false,
      selection: resultFor(1).selection,
      scope: 'ep-0',
      getNextEpisodeIndex: () => 1,
      preload,
    };

    // 默认未写 localStorage 时开启，延迟 3 秒触发
    const { rerender, unmount } = renderHook(
      (props) => useDeferredDanmakuPreload(props),
      { initialProps: baseProps }
    );
    act(() => {
      jest.advanceTimersByTime(NEXT_EPISODE_DANMAKU_PRELOAD_DELAY_MS - 1);
    });
    expect(preload).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(preload).toHaveBeenCalledTimes(1);
    expect(preload).toHaveBeenCalledWith(1);

    // 切集：3 秒内切换不会触发上一集的定时器
    preload.mockClear();
    rerender({ ...baseProps, scope: 'ep-1', getNextEpisodeIndex: () => 2 });
    act(() => {
      jest.advanceTimersByTime(1500);
    });
    rerender({ ...baseProps, scope: 'ep-2', getNextEpisodeIndex: () => 3 });
    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(preload).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(preload).toHaveBeenCalledTimes(1);
    expect(preload).toHaveBeenCalledWith(3);

    // 显式关闭开关、禁用自动加载或月之暗面时不触发
    preload.mockClear();
    localStorage.setItem('nextEpisodeDanmakuPreload', 'false');
    rerender({ ...baseProps, scope: 'ep-3' });
    act(() => {
      jest.advanceTimersByTime(NEXT_EPISODE_DANMAKU_PRELOAD_DELAY_MS);
    });
    expect(preload).not.toHaveBeenCalled();

    localStorage.removeItem('nextEpisodeDanmakuPreload');
    localStorage.setItem('disableAutoLoadDanmaku', 'true');
    rerender({ ...baseProps, scope: 'ep-4' });
    act(() => {
      jest.advanceTimersByTime(NEXT_EPISODE_DANMAKU_PRELOAD_DELAY_MS);
    });
    expect(preload).not.toHaveBeenCalled();

    localStorage.removeItem('disableAutoLoadDanmaku');
    rerender({ ...baseProps, scope: 'ep-5', disabled: true });
    act(() => {
      jest.advanceTimersByTime(NEXT_EPISODE_DANMAKU_PRELOAD_DELAY_MS);
    });
    expect(preload).not.toHaveBeenCalled();

    // 卸载时清理定时器
    rerender({ ...baseProps, scope: 'ep-6', disabled: false });
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    unmount();
    act(() => {
      jest.advanceTimersByTime(NEXT_EPISODE_DANMAKU_PRELOAD_DELAY_MS);
    });
    expect(preload).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});
