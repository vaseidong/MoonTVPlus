/* eslint-env jest */
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import DanmakuStatus, {
  DanmakuSourceOverlay,
  PlayerFullscreenOverlay,
} from '@/components/DanmakuStatus';

test('选源弹窗随播放器进出网页全屏、容器全屏，按钮不触发播放器点击', async () => {
  const player = document.createElement('div');
  document.body.append(player);
  const hit = jest.fn();
  const pick = jest.fn();
  const view = render(
    <div onClick={hit}>
      <DanmakuSourceOverlay target={player}>
        <button onClick={pick}>选择本集</button>
      </DanmakuSourceOverlay>
    </div>
  );
  try {
    expect(view.container).toHaveTextContent('选择本集');
    for (const mode of ['art-fullscreen-web', 'art-fullscreen']) {
      player.classList.add(mode);
      const button = await within(player).findByRole('button');
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      fireEvent.click(button);
      expect(hit).not.toHaveBeenCalled();
      player.classList.remove(mode);
      await within(view.container).findByRole('button');
      expect(player).toBeEmptyDOMElement();
    }
    expect(pick).toHaveBeenCalledTimes(2);
  } finally {
    view.unmount();
    player.remove();
  }
});

test('弹幕已载入但隐藏时提示数量，可直接打开而不重试', () => {
  const reveal = jest.fn();
  const retry = jest.fn();
  render(<DanmakuStatus target={null} hiddenCount={12} reveal={reveal} retry={retry} dismiss={jest.fn()} />);
  expect(screen.getByRole('status')).toHaveTextContent('12');
  fireEvent.click(screen.getByRole('button', { name: '显示弹幕' }));
  expect(reveal).toHaveBeenCalledTimes(1);
  expect(retry).not.toHaveBeenCalled();
});

test('空结果给出明确提示，无法匹配时全屏可点选择而不是重试', () => {
  const player = document.createElement('div');
  document.body.append(player);
  const retry = jest.fn();
  const choose = jest.fn();
  const show = (notice) => (
    <DanmakuStatus target={player} loading={false} notice={notice} retry={retry} choose={choose} dismiss={jest.fn()} />
  );
  const view = render(show('notFound'));
  try {
    expect(within(player).getByRole('status')).toHaveTextContent('未找到相关弹幕');
    view.rerender(show('empty'));
    expect(player).toHaveTextContent('本集暂无弹幕');
    view.rerender(show('unmatched'));
    expect(player).toHaveTextContent('未能自动匹配');
    fireEvent.click(within(player).getByRole('button', { name: '点击选择' }));
    expect(choose).toHaveBeenCalledTimes(1);
    expect(retry).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    player.remove();
  }
});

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

test('DanmakuSourceOverlay 点击遮罩关闭且 PlayerFullscreenOverlay 全屏时 Portal 进宿主', async () => {
  const player = document.createElement('div');
  document.body.append(player);
  const dismiss = jest.fn();
  const view = render(
    <>
      <DanmakuSourceOverlay target={player} onDismiss={dismiss}>
        <button type='button'>内部选项</button>
      </DanmakuSourceOverlay>
      <PlayerFullscreenOverlay target={player}>
        <div data-testid='fs-err'>重试播放</div>
      </PlayerFullscreenOverlay>
    </>
  );
  try {
    fireEvent.click(screen.getByText('内部选项'));
    expect(dismiss).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('dialog', { name: '选择弹幕源' }));
    expect(dismiss).toHaveBeenCalledTimes(1);

    expect(within(view.container).getByTestId('fs-err')).toBeTruthy();
    player.classList.add('art-fullscreen-web');
    expect(await within(player).findByTestId('fs-err')).toBeTruthy();
    player.classList.remove('art-fullscreen-web');
    expect(await within(view.container).findByTestId('fs-err')).toBeTruthy();
  } finally {
    view.unmount();
    player.remove();
  }
});
