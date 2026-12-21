/** @author yangxingdong */
import { playerGestures } from '@/lib/player-gestures';

function setup() {
  const player = document.createElement('div');
  const video = document.createElement('video');
  player.append(video);
  player.getBoundingClientRect = () => ({ left: 20, top: 50, width: 400, height: 200 });
  const art = {
    template: { $player: player, $video: video },
    isRotate: false, isLock: false, muted: false, volume: 0.5,
    notice: {}, on: jest.fn(), emit: jest.fn(),
  };
  const seek = jest.fn();
  video.addEventListener('touchmove', seek);
  function touch(type, clientX, clientY, target = video, count = 1) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    event.touches = Array(count).fill({ identifier: 0, clientX, clientY });
    target.dispatchEvent(event);
    return event;
  }
  playerGestures(art);
  return { art, player, video, touch, seek };
}

test('left swipe changes picture brightness relative to the last swipe, not volume', () => {
  const { art, player, touch, seek } = setup();
  touch('touchstart', 210, 150);
  expect(touch('touchmove', 213, 200).defaultPrevented).toBe(true);
  expect(player.style.getPropertyValue('--mtv-picture-filter')).toBe('brightness(75%)');
  expect(art.notice.show).toBe('亮度 75%');
  touch('touchend');
  touch('touchstart', 70, 180);
  touch('touchmove', 70, 80);
  expect(art.notice.show).toBe('亮度 125%');
  expect(art.volume).toBe(0.5);
  expect(seek).not.toHaveBeenCalled();
});

test('right swipe adjusts volume even if the finger crosses the middle', () => {
  const { art, player, touch, seek } = setup();
  touch('touchstart', 230, 150);
  touch('touchmove', 225, 100);
  expect(art.volume).toBe(0.75);
  expect(art.notice.show).toBe('音量 75%');
  touch('touchmove', 100, 190);
  expect(art.volume).toBe(0.3);
  touch('touchmove', 100, 290);
  expect(art.volume).toBe(0);
  touch('touchmove', 300, 20);
  expect(art.volume).toBe(1);
  expect(player.style.getPropertyValue('--mtv-picture-filter')).toBe('');
  expect(seek).not.toHaveBeenCalled();
});

test('muted volume starts at zero, only an upward swipe restores sound', () => {
  const { art, touch } = setup();
  art.muted = true;
  touch('touchstart', 300, 140);
  touch('touchmove', 300, 190);
  expect(art.muted).toBe(true);
  touch('touchmove', 300, 100);
  expect(art.muted).toBe(false);
  expect(art.volume).toBe(0.2);
});

test('read-only media volume does not report a false percentage or unmute', () => {
  const { art, touch } = setup();
  Object.defineProperty(art, 'volume', { get: () => 1, set: () => {} });
  art.muted = true;
  touch('touchstart', 300, 160);
  touch('touchmove', 300, 110);
  expect(art.muted).toBe(true);
  expect(art.notice.show).toContain('音量键');
});

test('rotated web fullscreen maps the picture axes, not the physical screen', () => {
  const { art, touch } = setup();
  art.isRotate = true;
  touch('touchstart', 250, 90);
  touch('touchmove', 330, 90);
  expect(art.notice.show).toBe('亮度 120%');
  touch('touchend');
  touch('touchstart', 180, 200);
  touch('touchmove', 100, 200);
  expect(art.volume).toBe(0.3);
});

test('small initial drift does not seek, horizontal swipes still reach Artplayer', () => {
  const { art, touch, seek } = setup();
  touch('touchstart', 100, 100);
  touch('touchmove', 105, 103);
  expect(seek).not.toHaveBeenCalled();
  expect(art.notice.show).toBeUndefined();
  expect(touch('touchmove', 150, 104).defaultPrevented).toBe(false);
  expect(seek).toHaveBeenCalledTimes(1);
  touch('touchmove', 150, 200);
  expect(art.notice.show).toBeUndefined();
});

test('controls, lock, multi-touch, cancellation and teardown do not change levels', () => {
  const { art, touch, player } = setup();
  const controls = document.createElement('div');
  player.append(controls);
  touch('touchstart', 90, 100, controls);
  touch('touchmove', 90, 200, controls);
  art.isLock = true;
  touch('touchstart', 90, 100);
  touch('touchmove', 90, 200);
  art.isLock = false;
  touch('touchstart', 90, 100);
  touch('touchmove', 90, 200, undefined, 2);
  touch('touchmove', 90, 210);
  touch('touchstart', 90, 100);
  touch('touchcancel');
  touch('touchmove', 90, 200);
  art.on.mock.calls.find(([event]) => event === 'destroy')[1]();
  touch('touchstart', 90, 100);
  touch('touchmove', 90, 200);
  expect(art.notice.show).toBeUndefined();
});
