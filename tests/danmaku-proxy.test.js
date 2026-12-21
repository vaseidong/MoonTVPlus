/* eslint-env jest */
import { GET as comment } from '@/app/api/danmaku/comment/route';
import { GET as episodes } from '@/app/api/danmaku/episodes/route';
import { GET as search } from '@/app/api/danmaku/search/route';

// 只测上游请求的生命周期；不让 Next 的流式序列化参与模拟时钟。
jest.mock('next/server', () => ({
  NextResponse: {
    json: (data, options) => ({
      status: options?.status ?? 200,
      json: async () => data,
    }),
  },
}));

jest.mock('@/lib/config', () => ({
  getConfig: async () => ({ SiteConfig: {} }),
}));
jest.mock('@/lib/danmaku/config', () => ({
  getDanmakuApiBaseUrl: () => 'https://example.invalid',
}));
const routes = [
  ['search', search],
  ['episodes', episodes],
  ['comment', comment],
];
const original = global.fetch;
const request = () => ({
  nextUrl: new URL(
    'https://example.invalid/?keyword=show&animeId=1&episodeId=2'
  ),
  signal: new AbortController().signal,
});
afterEach(() => {
  global.fetch = original;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test.each(routes)(
  '%s 响应头已到但响应体卡住时仍会超时，关闭连接',
  async (_, get) => {
    jest.useFakeTimers();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    let started;
    const reading = new Promise((resolve) => {
      started = resolve;
    });
    let upstream;
    global.fetch = jest.fn(async (url, { signal }) => {
      upstream = signal;
      const body = () =>
        new Promise((resolve, reject) => {
          started();
          signal.addEventListener('abort', () =>
            reject(Object.assign(new Error(), { name: 'AbortError' }))
          );
        });
      return { ok: true, json: body, text: body };
    });
    const task = get(request());
    await reading;
    jest.advanceTimersByTime(30000);
    expect(upstream.aborted).toBe(true);
    expect((await task).status).toBe(504);
    expect(jest.getTimerCount()).toBe(0);
  }
);

test('切集时取消中转的上游下载，不等上游回复', async () => {
  jest.useFakeTimers();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const controller = new AbortController();
  let upstream;
  global.fetch = jest.fn((url, { signal }) => {
    upstream = signal;
    return new Promise(() => undefined);
  });
  const task = routes[2][1]({ ...request(), signal: controller.signal });
  await Promise.resolve();
  controller.abort();
  expect(upstream.aborted).toBe(true);
  expect((await task).status).not.toBe(200);
  expect(jest.getTimerCount()).toBe(0);
});

test('评论 XML 正常解析，完成即释放定时器', async () => {
  jest.useFakeTimers();
  global.fetch = jest.fn(async () => ({
    ok: true,
    text: async () => '<i><d p="1,1">测试</d></i>',
  }));
  const res = await routes[2][1](request());
  expect(res.status).toBe(200);
  expect((await res.json()).count).toBe(1);
  expect(jest.getTimerCount()).toBe(0);
});
