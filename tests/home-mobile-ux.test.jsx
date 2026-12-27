/* eslint-env jest */
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { useLongPress } from '@/hooks/useLongPress';

import BannerCarousel from '@/components/BannerCarousel';
import { DownloadBubble } from '@/components/DownloadBubble';

const mockPush = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    prefetch: jest.fn(),
  }),
}));

const mockSetShowDownloadPanel = jest.fn();
let mockDownloadState = {
  tasks: [],
  downloadingCount: 0,
  setShowDownloadPanel: mockSetShowDownloadPanel,
};

jest.mock('@/contexts/DownloadContext', () => ({
  useDownload: () => mockDownloadState,
}));

function LongPressHarness({ onLongPress, onClick }) {
  const props = useLongPress({ onLongPress, onClick, longPressDelay: 300 });
  return (
    <div data-testid='card' {...props}>
      卡片
    </div>
  );
}

describe('首页移动端交互优化', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: 390,
    });
    Object.defineProperty(window, 'innerHeight', {
      writable: true,
      configurable: true,
      value: 844,
    });
    window.matchMedia = jest.fn().mockImplementation((query) => ({
      matches: query.includes('max-width: 767px'),
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
    }));
  });

  test('useLongPress 在 touchcancel 后清除定时器并恢复可点击状态', () => {
    jest.useFakeTimers();
    try {
      const onLongPress = jest.fn();
      const onClick = jest.fn();
      render(<LongPressHarness onLongPress={onLongPress} onClick={onClick} />);
      const card = screen.getByTestId('card');

      fireEvent.touchStart(card, { touches: [{ clientX: 50, clientY: 50 }] });
      fireEvent.touchCancel(card);

      act(() => {
        jest.advanceTimersByTime(500);
      });
      expect(onLongPress).not.toHaveBeenCalled();

      // touchcancel 后再次轻点应能正常触发点击，不卡死
      fireEvent.touchStart(card, { touches: [{ clientX: 50, clientY: 50 }] });
      fireEvent.touchEnd(card);
      expect(onClick).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  test('BannerCarousel 移动端立即显示缓存、仅挂载当前与相邻图且请求 w780，纵滑不误切图', () => {
    const items = Array.from({ length: 8 }, (_, idx) => ({
      id: idx + 1,
      title: `电影标题 ${idx + 1}`,
      poster_path: `/poster_${idx + 1}.jpg`,
      backdrop_path: `/backdrop_${idx + 1}.jpg`,
      release_date: '2026-06-01',
      overview: '简介',
      vote_average: 8.2,
      media_type: 'movie',
      genre_ids: [28, 12],
    }));

    localStorage.setItem(
      'banner_trending_cache_TMDB',
      JSON.stringify({ data: items, timestamp: Date.now() })
    );

    const { container } = render(<BannerCarousel delayLoad={true} />);

    // 即使 delayLoad=true，有缓存应立即展示第 1 张标题
    expect(screen.getByText('电影标题 1')).toBeInTheDocument();

    // 只挂载当前(0) + 相邻(1, 7) 共 3 张图，而不是 8 张全挂
    const imgs = container.querySelectorAll('img');
    expect(imgs.length).toBe(3);
    // 移动端使用 w780，而非 original
    expect(imgs[0].getAttribute('src')).toContain('/w780/backdrop_1.jpg');

    const banner = container.firstElementChild;
    // 主要是竖向滑动（dy=120, dx=55）不应切换轮播
    fireEvent.touchStart(banner, { touches: [{ clientX: 200, clientY: 100 }] });
    fireEvent.touchMove(banner, { touches: [{ clientX: 145, clientY: 220 }] });
    fireEvent.touchEnd(banner);
    expect(screen.getByText('电影标题 1')).toBeInTheDocument();

    // 明确横向左滑应切换到第 2 张，且随后的点击不应误跳播放页
    fireEvent.touchStart(banner, { touches: [{ clientX: 240, clientY: 100 }] });
    fireEvent.touchMove(banner, { touches: [{ clientX: 120, clientY: 108 }] });
    fireEvent.touchEnd(banner);
    expect(screen.getByText('电影标题 2')).toBeInTheDocument();

    fireEvent.click(banner);
    expect(mockPush).not.toHaveBeenCalled();
  });

  test('DownloadBubble 移动端避开底部导航栏且拖拽松手不误打开下载面板', () => {
    mockDownloadState = {
      tasks: [{ id: '1' }],
      downloadingCount: 1,
      setShowDownloadPanel: mockSetShowDownloadPanel,
    };

    const { container } = render(<DownloadBubble />);
    const wrapper = container.firstElementChild;
    const topPx = parseFloat(wrapper.style.top);
    // 844 - 156 = 688，留足底部导航栏 + 安全区避让
    expect(topPx).toBeLessThanOrEqual(710);

    const btn = screen.getByRole('button');
    fireEvent.touchStart(btn, { touches: [{ clientX: 330, clientY: 688 }] });
    fireEvent.touchMove(document, { touches: [{ clientX: 280, clientY: 580 }] });
    fireEvent.touchEnd(document);
    fireEvent.click(btn);

    expect(mockSetShowDownloadPanel).not.toHaveBeenCalled();
  });
});
