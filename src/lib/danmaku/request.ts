export class DanmakuTimeoutError extends Error {
  constructor() {
    super('弹幕加载超时');
    this.name = 'DanmakuTimeoutError';
  }
}

// 取消底层工作，同时结束等待：部分 WebView 的响应体和 IndexedDB 不响应 abort。
export async function withDanmakuDeadline<T>(
  controller: AbortController,
  timeoutMs: number,
  work: () => Promise<T>
): Promise<T> {
  const { signal } = controller;
  if (signal.aborted) throw new Error('已取消');
  let expired = false;
  const timer = setTimeout(() => {
    expired = true;
    controller.abort();
  }, timeoutMs);
  let cancel: (() => void) | undefined;
  const stopped = new Promise<never>((_, reject) => {
    cancel = () => {
      clearTimeout(timer);
      reject(expired ? new DanmakuTimeoutError() : new Error('已取消'));
    };
    signal.addEventListener('abort', cancel, { once: true });
  });
  try {
    return await Promise.race([work(), stopped]);
  } finally {
    clearTimeout(timer);
    if (cancel) signal.removeEventListener('abort', cancel);
  }
}

// 客户端和中转都要限时，收到响应头不表示评论已经下载完毕。
export async function requestDanmaku<T>(
  url: string,
  signal: AbortSignal | undefined,
  read: (response: Response) => Promise<T>,
  timeoutMs: number,
  headers?: Record<string, string>
): Promise<T> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort', cancel, { once: true });
  try {
    return await withDanmakuDeadline(controller, timeoutMs, async () => {
      const response = await fetch(url, { headers, signal: controller.signal });
      if (response.status === 504) throw new DanmakuTimeoutError();
      if (!response.ok) throw new Error(`弹幕请求失败 (${response.status})`);
      return read(response);
    });
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}
