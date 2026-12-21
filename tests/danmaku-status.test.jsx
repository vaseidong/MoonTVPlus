/* eslint-env jest */
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import DanmakuStatus from '@/components/DanmakuStatus';

test('移入全屏、退出和播放器重建时只有一个弹幕提示，重试及关闭可用', () => {
  const container = document.createElement('div');
  const player = document.createElement('div');
  const next = document.createElement('div');
  document.body.append(container);
  container.append(player, next);
  const retry = jest.fn();
  const dismiss = jest.fn();
  const status = (target, error) => (
    <DanmakuStatus target={target} loading={!error} error={error} retry={retry} dismiss={dismiss} />
  );
  const view = render(status(null));
  try {
    expect(view.container).toHaveTextContent('加载弹幕中');
    view.rerender(status(player));
    document.body.append(player); // Artplayer 网页全屏只移动播放器根节点。
    expect(within(player).getByRole('status')).toHaveTextContent('加载弹幕中');
    view.rerender(status(player, 'timeout'));
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(player).toHaveTextContent('弹幕加载超时');
    fireEvent.click(within(player).getByRole('button', { name: '重试弹幕' }));
    expect(retry).toHaveBeenCalledTimes(1);
    container.append(player);
    view.rerender(status(player));
    expect(player).toHaveTextContent('加载弹幕中');
    view.rerender(status(next, 'failed'));
    expect(player).toBeEmptyDOMElement();
    expect(next).toHaveTextContent('弹幕加载失败');
    fireEvent.click(within(next).getByRole('button', { name: '关闭弹幕提示' }));
    expect(dismiss).toHaveBeenCalledTimes(1);
    view.rerender(<DanmakuStatus target={next} loading={false} retry={retry} dismiss={dismiss} />);
    expect(screen.queryByRole('status')).toBeNull();
  } finally {
    view.unmount();
    player.remove();
    container.remove();
  }
});
