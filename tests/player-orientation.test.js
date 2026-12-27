/* eslint-env jest */
import { syncWebOrientation, watchWebOrientation } from '@/lib/player-orientation';

test('旋转监听只作用于移动端当前播放器，销毁后不再触发', () => {
  const handlers = {};
  const art = { plugins: { autoOrientation: {} }, template: { $video: {}, $player: document.createElement('div') }, on: (name, fn) => { handlers[name] = fn; } };
  watchWebOrientation(art);
  const read = jest.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(390);
  try {
    window.dispatchEvent(new Event('resize'));
    expect(read).toHaveBeenCalledTimes(1);
    handlers.destroy();
    window.dispatchEvent(new Event('resize'));
    expect(read).toHaveBeenCalledTimes(1);
  } finally {
    read.mockRestore();
  }
});

test('横竖屏切换同步旋转和弹幕可用尺寸，重复事件不触发递归刷新', () => {
  const root = document.createElement('div');
  const art = {
    fullscreenWeb: true,
    template: { $player: root, $video: { videoWidth: 1920, videoHeight: 1080 } },
    emit: jest.fn(),
  };
  syncWebOrientation(art, 390, 844);
  expect(root.style.width).toBe('844px');
  expect(art.isRotate).toBe(true);
  syncWebOrientation(art, 390, 795);
  expect(root.style.width).toBe('795px');
  syncWebOrientation(art, 844, 390);
  expect(art.isRotate).toBe(false);
  expect(root.style.transform).toBe('');
  expect(root.style.width).toBe('100%');
  expect(root.classList.contains('art-auto-orientation')).toBe(false);
  syncWebOrientation(art, 844, 390);
  art.fullscreenWeb = false;
  syncWebOrientation(art, 390, 844);
  expect(art.emit).toHaveBeenCalledTimes(3);
});

test('iOS PWA 沉浸式全屏容器同样支持自动与手动旋转及复位', () => {
  const host = document.createElement('div');
  host.className = 'ios-pwa-immersive';
  const root = document.createElement('div');
  host.append(root);
  const art = {
    fullscreenWeb: false,
    template: { $player: root, $video: { videoWidth: 1920, videoHeight: 1080 } },
    emit: jest.fn(),
  };
  syncWebOrientation(art, 390, 844);
  expect(art.isRotate).toBe(true);
  expect(root.style.width).toBe('844px');
  syncWebOrientation(art, 390, 844, false);
  expect(art.isRotate).toBe(false);
  expect(root.style.transform).toBe('');
});
