/** @author yangxingdong */
import {
  createPlayerGestures,
  DOUBLE_CLICK_SEEK_COMBO_MS,
  DOUBLE_CLICK_SEEK_DELAY_MS,
  playerGestures,
} from '@/lib/player-gestures';
import {
  formatSeekDuration,
  SEEK_STEP_STORAGE_KEY,
} from '@/lib/player-seek-settings';

function setup(overrides = {}, options) {
  const player = document.createElement('div');
  const video = document.createElement('video');
  player.append(video);
  player.getBoundingClientRect = () => ({
    left: 20,
    top: 50,
    width: 400,
    height: 200,
  });
  const art = {
    template: { $player: player, $video: video },
    option: { isLive: false },
    setting: { show: false },
    contextmenu: { show: false },
    isRotate: false,
    isLock: false,
    muted: false,
    volume: 0.5,
    currentTime: 50,
    duration: 120,
    notice: {},
    on: jest.fn(),
    emit: jest.fn(),
    ...overrides,
  };
  const seek = jest.fn();
  const videoClick = jest.fn();
  const videoDblClick = jest.fn();
  video.addEventListener('touchmove', seek);
  video.addEventListener('click', videoClick);
  video.addEventListener('dblclick', videoDblClick);

  function touch(type, clientX, clientY, target = video, count = 1) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    event.touches = Array(count).fill({ identifier: 0, clientX, clientY });
    target.dispatchEvent(event);
    return event;
  }

  function click(clientX, clientY, target = video, init = {}) {
    const event = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      clientX,
      clientY,
      button: 0,
      ...init,
    });
    target.dispatchEvent(event);
    return event;
  }

  function dblclick(clientX, clientY, target = video, init = {}) {
    const event = new MouseEvent('dblclick', {
      bubbles: true,
      cancelable: true,
      clientX,
      clientY,
      button: 0,
      ...init,
    });
    target.dispatchEvent(event);
    return event;
  }

  if (options) {
    createPlayerGestures(options)(art);
  } else {
    playerGestures(art);
  }

  return {
    art,
    player,
    video,
    touch,
    click,
    dblclick,
    seek,
    videoClick,
    videoDblClick,
  };
}

afterEach(() => {
  jest.useRealTimers();
  window.localStorage.removeItem(SEEK_STEP_STORAGE_KEY);
});

test('left swipe changes picture brightness relative to the last swipe, not volume', () => {
  const { art, player, touch, seek } = setup();
  touch('touchstart', 210, 150);
  expect(touch('touchmove', 213, 200).defaultPrevented).toBe(true);
  expect(player.style.getPropertyValue('--mtv-picture-filter')).toBe(
    'brightness(75%)'
  );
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

test('double-clicking left rewinds and right fast-forwards without triggering play/pause or fullscreen', () => {
  jest.useFakeTimers();
  const { art, click, dblclick, videoClick, videoDblClick } = setup({
    currentTime: 50,
    duration: 120,
  });

  // Left zone: rect.left=20, width=400 -> [20, 140)
  click(80, 120);
  jest.advanceTimersByTime(150);
  click(85, 122);
  expect(dblclick(85, 122).defaultPrevented).toBe(true);

  expect(art.currentTime).toBe(40);
  expect(art.notice.show).toBe('快退 10秒');
  expect(videoClick).not.toHaveBeenCalled();
  expect(videoDblClick).not.toHaveBeenCalled();

  jest.advanceTimersByTime(DOUBLE_CLICK_SEEK_COMBO_MS + 50);

  // Right zone: (300, 420]
  click(360, 120);
  jest.advanceTimersByTime(150);
  click(365, 120);
  expect(dblclick(365, 120).defaultPrevented).toBe(true);

  expect(art.currentTime).toBe(50);
  expect(art.notice.show).toBe('快进 10秒');
  expect(videoClick).not.toHaveBeenCalled();
  expect(videoDblClick).not.toHaveBeenCalled();

  jest.advanceTimersByTime(DOUBLE_CLICK_SEEK_DELAY_MS + 100);
  expect(videoClick).not.toHaveBeenCalled();
});

test('double-click seek clamps within [0, duration] and follows configured seek step', () => {
  jest.useFakeTimers();
  let step = 15;
  const { art, click } = setup(
    { currentTime: 8, duration: 100 },
    { getSeekStep: () => step }
  );

  // Clamps to 0 when rewinding past start
  click(60, 100);
  click(60, 100);
  expect(art.currentTime).toBe(0);
  expect(art.notice.show).toBe('快退 15秒');

  jest.advanceTimersByTime(DOUBLE_CLICK_SEEK_COMBO_MS + 50);

  // Clamps to duration when fast-forwarding past end, and formats >= 60s
  step = 90;
  art.currentTime = 40;
  click(380, 100);
  click(380, 100);
  expect(art.currentTime).toBe(100);
  expect(art.notice.show).toBe(`快进 ${formatSeekDuration(90)}`);
  expect(art.notice.show).toBe('快进 1分30秒');
});

test('default playerGestures reads seekStepSeconds from localStorage dynamically', () => {
  jest.useFakeTimers();
  window.localStorage.setItem(SEEK_STEP_STORAGE_KEY, '25');
  const { art, click } = setup({ currentTime: 60, duration: 200 });

  click(360, 120);
  click(360, 120);
  expect(art.currentTime).toBe(85);
  expect(art.notice.show).toBe('快进 25秒');
});

test('rapid consecutive clicks on the same side accumulate combo seeks and reset on side switch or timeout', () => {
  jest.useFakeTimers();
  const { art, click, videoClick } = setup({ currentTime: 30, duration: 200 });

  // Double-click right -> +10s
  click(360, 120);
  jest.advanceTimersByTime(120);
  click(360, 120);
  expect(art.currentTime).toBe(40);
  expect(art.notice.show).toBe('快进 10秒');

  // 3rd click within combo window -> +20s total
  jest.advanceTimersByTime(200);
  click(360, 120);
  expect(art.currentTime).toBe(50);
  expect(art.notice.show).toBe('快进 20秒');

  // 4th click within combo window -> +30s total
  jest.advanceTimersByTime(200);
  click(360, 120);
  expect(art.currentTime).toBe(60);
  expect(art.notice.show).toBe('快进 30秒');

  // Switching to left side cancels right combo and requires a fresh double-click
  jest.advanceTimersByTime(150);
  click(60, 120);
  expect(art.currentTime).toBe(60);
  jest.advanceTimersByTime(120);
  click(60, 120);
  expect(art.currentTime).toBe(50);
  expect(art.notice.show).toBe('快退 10秒');
  expect(videoClick).not.toHaveBeenCalled();

  // After combo window expires, a single click replays normally
  jest.advanceTimersByTime(DOUBLE_CLICK_SEEK_COMBO_MS + 50);
  click(60, 120);
  jest.advanceTimersByTime(DOUBLE_CLICK_SEEK_DELAY_MS);
  expect(videoClick).toHaveBeenCalledTimes(1);
});

test('single-click on left or right replays after delay, while center passes through immediately', () => {
  jest.useFakeTimers();
  const { art, click, dblclick, videoClick, videoDblClick } = setup({
    currentTime: 50,
    duration: 120,
  });

  // Center zone: [140, 300] passes straight through without delay
  click(220, 120);
  expect(videoClick).toHaveBeenCalledTimes(1);
  click(220, 120);
  expect(videoClick).toHaveBeenCalledTimes(2);
  expect(dblclick(220, 120).defaultPrevented).toBe(false);
  expect(videoDblClick).toHaveBeenCalledTimes(1);
  expect(art.currentTime).toBe(50);

  // Left single-click waits for double-click window, then replays to video
  click(60, 120);
  expect(videoClick).toHaveBeenCalledTimes(2);
  jest.advanceTimersByTime(DOUBLE_CLICK_SEEK_DELAY_MS - 1);
  expect(videoClick).toHaveBeenCalledTimes(2);
  jest.advanceTimersByTime(1);
  expect(videoClick).toHaveBeenCalledTimes(3);
  expect(art.currentTime).toBe(50);

  // Left click followed immediately by center click cancels pending left click and blocks cross-zone dblclick
  click(60, 120);
  jest.advanceTimersByTime(100);
  click(220, 120);
  expect(videoClick).toHaveBeenCalledTimes(4);
  expect(dblclick(220, 120).defaultPrevented).toBe(true);
  expect(videoDblClick).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(DOUBLE_CLICK_SEEK_DELAY_MS + 50);
  expect(videoClick).toHaveBeenCalledTimes(4);
});

test('double-click seek works on Anime4K picture canvas and rotated web fullscreen', () => {
  jest.useFakeTimers();
  const { art, player, click, dblclick } = setup({
    currentTime: 50,
    duration: 120,
  });
  const canvas = document.createElement('canvas');
  canvas.dataset.mtvPicture = '1';
  player.append(canvas);
  const canvasClick = jest.fn();
  const canvasDblClick = jest.fn();
  canvas.addEventListener('click', canvasClick);
  canvas.addEventListener('dblclick', canvasDblClick);

  // Normal orientation on picture canvas
  click(360, 120, canvas);
  click(360, 120, canvas);
  expect(dblclick(360, 120, canvas).defaultPrevented).toBe(true);
  expect(art.currentTime).toBe(60);
  expect(canvasClick).not.toHaveBeenCalled();
  expect(canvasDblClick).not.toHaveBeenCalled();

  jest.advanceTimersByTime(DOUBLE_CLICK_SEEK_COMBO_MS + 50);

  // Rotated web fullscreen: top of rect (y in [50, 110)) is left of picture (rewind)
  // bottom of rect (y in (190, 250]) is right of picture (forward)
  art.isRotate = true;
  click(220, 70, canvas);
  click(220, 70, canvas);
  expect(art.currentTime).toBe(50);
  expect(art.notice.show).toBe('快退 10秒');

  jest.advanceTimersByTime(DOUBLE_CLICK_SEEK_COMBO_MS + 50);

  click(220, 230, canvas);
  click(220, 230, canvas);
  expect(art.currentTime).toBe(60);
  expect(art.notice.show).toBe('快进 10秒');

  // Rotated center (y = 150) passes through immediately
  click(220, 150, canvas);
  expect(canvasClick).toHaveBeenCalledTimes(1);
});

test('mobile double-tap seeks even with tiny finger jitter, while swipe cancels pending single-tap', () => {
  jest.useFakeTimers();
  const { art, touch, click, videoClick } = setup({
    currentTime: 50,
    duration: 120,
  });

  // Mobile double-tap on right side with small (< 8px) jitter
  touch('touchstart', 360, 120);
  touch('touchmove', 363, 122);
  touch('touchend');
  click(363, 122);

  jest.advanceTimersByTime(140);
  touch('touchstart', 365, 124);
  touch('touchend');
  click(365, 124);

  expect(art.currentTime).toBe(60);
  expect(art.notice.show).toBe('快进 10秒');
  expect(videoClick).not.toHaveBeenCalled();

  jest.advanceTimersByTime(DOUBLE_CLICK_SEEK_COMBO_MS + 50);

  // Tap on left, then immediately swipe vertically -> cancels pending single-click
  touch('touchstart', 80, 150);
  touch('touchend');
  click(80, 150);
  jest.advanceTimersByTime(80);
  touch('touchstart', 80, 150);
  touch('touchmove', 80, 100);
  touch('touchend');
  jest.advanceTimersByTime(DOUBLE_CLICK_SEEK_DELAY_MS + 50);

  expect(videoClick).not.toHaveBeenCalled();
  expect(art.notice.show).toBe('亮度 125%');
});

test('controls, lock, live, invalid duration, open menus, secondary button and destroy bypass double-click seek', () => {
  jest.useFakeTimers();
  const { art, player, click, dblclick, videoClick, videoDblClick } = setup({
    currentTime: 50,
    duration: 120,
  });

  // Controls / overlays inside player are never intercepted
  const controls = document.createElement('div');
  const button = document.createElement('button');
  controls.append(button);
  player.append(controls);
  const btnClick = jest.fn();
  button.addEventListener('click', btnClick);
  click(60, 120, button);
  click(60, 120, button);
  expect(btnClick).toHaveBeenCalledTimes(2);
  expect(art.currentTime).toBe(50);

  // Locked player bypasses double-click seek
  art.isLock = true;
  click(60, 120);
  click(60, 120);
  expect(videoClick).toHaveBeenCalledTimes(2);
  expect(art.currentTime).toBe(50);
  art.isLock = false;

  // Live player bypasses double-click seek
  art.option.isLive = true;
  click(60, 120);
  click(60, 120);
  expect(videoClick).toHaveBeenCalledTimes(4);
  expect(art.currentTime).toBe(50);
  art.option.isLive = false;

  // Unloaded / zero duration bypasses double-click seek
  art.duration = 0;
  click(60, 120);
  click(60, 120);
  expect(videoClick).toHaveBeenCalledTimes(6);
  art.duration = 120;

  // Open setting panel bypasses double-click seek so click closes panel immediately
  art.setting.show = true;
  click(60, 120);
  expect(videoClick).toHaveBeenCalledTimes(7);
  art.setting.show = false;

  // Open context menu bypasses double-click seek
  art.contextmenu.show = true;
  click(60, 120);
  expect(videoClick).toHaveBeenCalledTimes(8);
  art.contextmenu.show = false;

  // Right-click (button !== 0) is not intercepted
  click(60, 120, undefined, { button: 2 });
  expect(videoClick).toHaveBeenCalledTimes(9);

  // Destroy removes listeners and cancels pending single-click timer
  click(60, 120);
  art.on.mock.calls.find(([event]) => event === 'destroy')[1]();
  jest.advanceTimersByTime(DOUBLE_CLICK_SEEK_DELAY_MS + 50);
  expect(videoClick).toHaveBeenCalledTimes(9);

  click(60, 120);
  click(60, 120);
  dblclick(60, 120);
  expect(videoClick).toHaveBeenCalledTimes(11);
  expect(videoDblClick).toHaveBeenCalledTimes(1);
  expect(art.currentTime).toBe(50);
});

test('verticalSwipeOnlyFullscreen leaves inline vertical swipes to page scroll and enables them in fullscreen', () => {
  const { art, touch } = setup(
    { fullscreen: false, fullscreenWeb: false },
    { verticalSwipeOnlyFullscreen: true }
  );

  touch('touchstart', 80, 150);
  expect(touch('touchmove', 80, 100).defaultPrevented).toBe(false);
  expect(art.notice.show).toBeUndefined();
  touch('touchend');

  art.fullscreenWeb = true;
  touch('touchstart', 80, 150);
  expect(touch('touchmove', 80, 100).defaultPrevented).toBe(true);
  expect(art.notice.show).toBe('亮度 125%');
});

test('horizontalSeek previews without seeking mid-drag and commits a single seek on touchend', () => {
  const { art, player, touch, seek } = setup(
    { currentTime: 100, duration: 7200 },
    { horizontalSeek: true }
  );

  touch('touchstart', 100, 120);
  // 拖动 40px（屏幕宽 400px -> 10% -> +18s），拖动中不改变 currentTime
  expect(touch('touchmove', 140, 122).defaultPrevented).toBe(true);
  expect(art.currentTime).toBe(100);
  expect(seek).not.toHaveBeenCalled();
  expect(player.querySelector('.mtv-gesture-seek')?.textContent).toContain('+18秒');

  touch('touchend');
  expect(art.currentTime).toBe(118);
});

test('longPressSpeed activates 2x after 400ms with HUD and restores original rate on touchend or touchcancel', () => {
  jest.useFakeTimers();
  const { art, player, video, touch } = setup(
    { playbackRate: 1.25 },
    { longPressSpeed: { enabled: true, delayMs: 400, rate: 2 } }
  );
  Object.defineProperty(video, 'paused', { value: false, configurable: true });

  touch('touchstart', 200, 120);
  jest.advanceTimersByTime(399);
  expect(art.playbackRate).toBe(1.25);

  jest.advanceTimersByTime(1);
  expect(art.playbackRate).toBe(2);
  expect(player.dataset.mtvTempRate).toBe('1');
  expect(player.querySelector('.mtv-gesture-speed')?.textContent).toContain('2.0x');

  touch('touchcancel');
  expect(art.playbackRate).toBe(1.25);
  expect(player.dataset.mtvTempRate).toBeUndefined();
});
