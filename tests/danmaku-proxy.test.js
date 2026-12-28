/* eslint-env jest */
import { GET as comment } from '@/app/api/danmaku/comment/route';
import { GET as episodes } from '@/app/api/danmaku/episodes/route';
import { GET as search } from '@/app/api/danmaku/search/route';

// 只测上游请求的生命周期；不让 Next 的流式序列化参与模拟时钟。
jest.mock('next/server', () => {
  class MockNextResponse {
    constructor(body, options = {}) {
      this.body = body;
      this.status = options.status ?? 200;
      const entries = Object.entries(options.headers || {}).map(([k, v]) => [
        k.toLowerCase(),
        v,
      ]);
      const map = new Map(entries);
      this.headers = {
        get: (name) => map.get(String(name).toLowerCase()) ?? null,
      };
    }

    async text() {
      return typeof this.body === 'string'
        ? this.body
        : JSON.stringify(this.body);
    }

    async json() {
      return typeof this.body === 'string' ? JSON.parse(this.body) : this.body;
    }

    static json(data, options = {}) {
      return new MockNextResponse(data, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          ...(options.headers || {}),
        },
      });
    }
  }

  return { NextResponse: MockNextResponse };
});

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

test('评论请求使用 format=json 且上游返回 JSON 时原样直透，不解析不重序列化', async () => {
  jest.useFakeTimers();
  const rawJson =
    '{"count":2,"comments":[{"cid":1,"p":"0.00,1,16777215,[qq]","m":"前排"},{"cid":2,"p":"12.5,5,16711680,12345","m":"高能"}]}';
  const parseSpy = jest.spyOn(JSON, 'parse');
  const stringifySpy = jest.spyOn(JSON, 'stringify');
  global.fetch = jest.fn(async () => ({
    ok: true,
    text: async () => rawJson,
  }));

  const res = await routes[2][1](request());

  expect(global.fetch).toHaveBeenCalledWith(
    'https://example.invalid/api/v2/comment/2?format=json',
    expect.objectContaining({
      headers: { Accept: 'application/json, application/xml, text/xml' },
    })
  );
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toBe(
    'application/json; charset=utf-8'
  );
  expect(await res.text()).toBe(rawJson);
  expect(parseSpy).not.toHaveBeenCalled();
  expect(stringifySpy).not.toHaveBeenCalled();
  expect(jest.getTimerCount()).toBe(0);
});

test('通过 url 参数请求弹幕时拼接 &format=json 并兼容前导空白和 BOM 的 JSON 直透', async () => {
  jest.useFakeTimers();
  const payload = '{"count":1,"comments":[{"cid":7,"p":"1.5,1,0,[qq]","m":"黑字"}]}';
  global.fetch = jest.fn(async () => ({
    ok: true,
    text: async () => `\uFEFF  ${payload}`,
  }));

  const res = await routes[2][1]({
    nextUrl: new URL('https://example.invalid/?url=https%3A%2F%2Fv.example%2F1'),
    signal: new AbortController().signal,
  });

  expect(global.fetch).toHaveBeenCalledWith(
    'https://example.invalid/api/v2/comment?url=https%3A%2F%2Fv.example%2F1&format=json',
    expect.objectContaining({
      headers: { Accept: 'application/json, application/xml, text/xml' },
    })
  );
  expect(res.status).toBe(200);
  expect(await res.text()).toBe(payload);
  expect(await res.json()).toEqual({
    count: 1,
    comments: [{ cid: 7, p: '1.5,1,0,[qq]', m: '黑字' }],
  });
  expect(jest.getTimerCount()).toBe(0);
});

test('评论 XML 正常降级解析，完成即释放定时器', async () => {
  jest.useFakeTimers();
  global.fetch = jest.fn(async () => ({
    ok: true,
    text: async () => '<i><d p="1,1">测试</d></i>',
  }));
  const res = await routes[2][1](request());
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    count: 1,
    comments: [{ p: '1,1', m: '测试', cid: 0 }],
  });
  expect(jest.getTimerCount()).toBe(0);
});

test('上游返回非 JSON 且非 XML 内容时安全返回空列表，不输出非法 JSON', async () => {
  jest.useFakeTimers();
  global.fetch = jest.fn(async () => ({
    ok: true,
    text: async () => 'plain text error',
  }));
  const res = await routes[2][1](request());
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ count: 0, comments: [] });
  expect(jest.getTimerCount()).toBe(0);
});
