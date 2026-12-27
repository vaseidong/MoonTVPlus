/* eslint-env jest */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import DetailPanel from '@/components/DetailPanel';

jest.mock('next/image', () => ({
  __esModule: true,
  default: (props) => <img {...props} alt={props.alt || ''} />,
}));

jest.mock('@/components/ProxyImage', () => ({
  __esModule: true,
  default: ({ alt, originalSrc }) => (
    <img src={originalSrc || ''} alt={alt || ''} />
  ),
}));

jest.mock('@/components/ImageViewer', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('@/lib/bangumi.client', () => ({
  getBangumiSubject: jest.fn(),
  getBangumiSubjectUrl: (id) => `https://bgm.tv/subject/${id}`,
}));

jest.mock('@/lib/tmdb.client', () => ({
  getTMDBImageUrl: (path) => `https://image.tmdb.org/t/p/w500${path}`,
}));

jest.mock('@/lib/utils', () => ({
  processImageUrl: (url) => url,
}));

const okJson = (data) =>
  Promise.resolve({
    ok: true,
    json: () => Promise.resolve(data),
  });

let originalFetch;
let originalUrl;
let originalRuntimeConfig;

beforeEach(() => {
  originalFetch = global.fetch;
  originalUrl = window.location.href;
  originalRuntimeConfig = window.RUNTIME_CONFIG;
  window.history.replaceState({}, '', '/play?source=normal&id=1');
  window.RUNTIME_CONFIG = { SPECIAL_SOURCE_APIS: ['adult_api'] };
});

afterEach(() => {
  global.fetch = originalFetch;
  window.history.replaceState({}, '', originalUrl);
  window.RUNTIME_CONFIG = originalRuntimeConfig;
  jest.clearAllMocks();
});

test('普通视频即使有 doubanId 与 cmsData，默认优先取 TMDB，并支持与 Douban 双向切换', async () => {
  const calls = [];
  global.fetch = jest.fn((url) => {
    calls.push(String(url));
    if (String(url).startsWith('/api/tmdb/search')) {
      return okJson({
        results: [
          {
            id: 1001,
            media_type: 'movie',
            title: '星际穿越',
            release_date: '2014-11-05',
          },
        ],
      });
    }
    if (String(url).startsWith('/api/tmdb/detail')) {
      return okJson({
        id: 1001,
        title: '星际穿越 TMDB',
        overview: 'TMDB 简介内容',
        release_date: '2014-11-05',
        vote_average: 8.7,
        vote_count: 30000,
      });
    }
    if (String(url).startsWith('/api/douban/detail')) {
      return okJson({
        title: '星际穿越 豆瓣',
        intro: '豆瓣 简介内容',
        year: '2014',
      });
    }
    return Promise.resolve({ ok: false, json: () => Promise.resolve({}) });
  });

  render(
    <DetailPanel
      isOpen
      onClose={jest.fn()}
      title='星际穿越'
      doubanId={1889243}
      type='movie'
      year='2014'
      cmsData={{ desc: 'CMS 简介', episodes: ['ep1'] }}
      source='normal'
      sourceId='1'
    />
  );

  await waitFor(() =>
    expect(screen.getByText('星际穿越 TMDB')).toBeTruthy()
  );
  expect(screen.getByText('TMDB 简介内容')).toBeTruthy();
  expect(calls.some((u) => u.startsWith('/api/tmdb/search'))).toBe(true);
  expect(calls.some((u) => u.startsWith('/api/douban/detail'))).toBe(false);

  // 点击切换至 Douban
  fireEvent.click(screen.getByRole('button', { name: /切换到 Douban/ }));
  await waitFor(() =>
    expect(screen.getByText('星际穿越 豆瓣')).toBeTruthy()
  );
  expect(calls.some((u) => u.startsWith('/api/douban/detail?id=1889243'))).toBe(
    true
  );

  // 再次切回 TMDB，复用缓存不再重复请求 /api/tmdb/search
  const tmdbSearchCallsBefore = calls.filter((u) =>
    u.startsWith('/api/tmdb/search')
  ).length;
  fireEvent.click(screen.getByRole('button', { name: /切换到 TMDB/ }));
  await waitFor(() =>
    expect(screen.getByText('星际穿越 TMDB')).toBeTruthy()
  );
  expect(
    calls.filter((u) => u.startsWith('/api/tmdb/search')).length
  ).toBe(tmdbSearchCallsBefore);
});

test('普通视频 TMDB 未收录时自动降级到 CMS/Douban，不弹错', async () => {
  global.fetch = jest.fn((url) => {
    if (String(url).startsWith('/api/tmdb/search')) {
      return okJson({ results: [] });
    }
    return Promise.resolve({ ok: false, json: () => Promise.resolve({}) });
  });

  render(
    <DetailPanel
      isOpen
      onClose={jest.fn()}
      title='冷门短剧'
      type='tv'
      cmsData={{ desc: '采集源自带简介', episodes: ['1', '2'] }}
      source='normal'
      sourceId='2'
    />
  );

  await waitFor(() =>
    expect(screen.getByText('采集源自带简介')).toBeTruthy()
  );
  expect(screen.getByText('CMS')).toBeTruthy();
});

test('月之暗面视频（special=1 或特殊源 key）保持直接取 CMS，不请求 TMDB', async () => {
  const calls = [];
  global.fetch = jest.fn((url) => {
    calls.push(String(url));
    return Promise.resolve({ ok: false, json: () => Promise.resolve({}) });
  });

  // 场景 A：URL 带 special=1
  window.history.replaceState({}, '', '/play?special=1&source=any&id=9');
  const { unmount } = render(
    <DetailPanel
      isOpen
      onClose={jest.fn()}
      title='ABC-123'
      cmsData={{ desc: '月之暗面简介A', episodes: ['1'] }}
      source='any'
      sourceId='9'
    />
  );

  await waitFor(() =>
    expect(screen.getByText('月之暗面简介A')).toBeTruthy()
  );
  expect(calls.some((u) => u.includes('/api/tmdb/'))).toBe(false);
  unmount();

  // 场景 B：片源 key 在 SPECIAL_SOURCE_APIS 中
  window.history.replaceState({}, '', '/play?source=adult_api&id=10');
  render(
    <DetailPanel
      isOpen
      onClose={jest.fn()}
      title='XYZ-456'
      cmsData={{ desc: '月之暗面简介B', episodes: ['1'] }}
      source='adult_api'
      sourceId='10'
    />
  );

  await waitFor(() =>
    expect(screen.getByText('月之暗面简介B')).toBeTruthy()
  );
  expect(calls.some((u) => u.includes('/api/tmdb/'))).toBe(false);
});

test('普通视频带有已知 tmdbId 时直接拉取 /api/tmdb/detail', async () => {
  const calls = [];
  global.fetch = jest.fn((url) => {
    calls.push(String(url));
    if (String(url).startsWith('/api/tmdb/detail?id=999&type=movie')) {
      return okJson({
        id: 999,
        title: '直查电影',
        overview: '精准直查简介',
        release_date: '2025-01-01',
      });
    }
    return Promise.resolve({ ok: false, json: () => Promise.resolve({}) });
  });

  render(
    <DetailPanel
      isOpen
      onClose={jest.fn()}
      title='直查电影'
      tmdbId={999}
      type='movie'
      source='emby_main'
    />
  );

  await waitFor(() => expect(screen.getByText('精准直查简介')).toBeTruthy());
  expect(calls).toContain('/api/tmdb/detail?id=999&type=movie');
  expect(calls.some((u) => u.startsWith('/api/tmdb/search'))).toBe(false);
});
