/** @author yangxingdong */
import type Artplayer from 'artplayer';

export function playerGestures(art: Artplayer) {
  const { $player: player, $video: video } = art.template;
  let brightness = 100;
  let swipe: {
    x: number;
    y: number;
    height: number;
    left: boolean;
    active: boolean;
    start: number;
  } | null = null;

  function reset() {
    swipe = null;
  }

  function start(event: TouchEvent) {
    reset();
    if (art.isLock || event.touches.length !== 1) return;
    const target = event.target;
    const isPictureCanvas =
      target instanceof HTMLCanvasElement && target.hasAttribute('data-mtv-picture');
    if (target !== video && !isPictureCanvas) return;
    const rect = player.getBoundingClientRect();
    const { clientX: x, clientY: y } = event.touches[0];
    const left = art.isRotate
      ? y < rect.top + rect.height / 2
      : x < rect.left + rect.width / 2;
    const height = art.isRotate ? rect.width : rect.height;
    if (!height) return;
    const volume = art.muted ? 0 : Math.round(art.volume * 100);
    swipe = { x, y, height, left, active: false, start: left ? brightness : volume };
  }

  function setVolume(value: number) {
    const percent = Math.max(0, Math.min(100, value));
    const fallback = '请使用设备音量键调节';
    try {
      if (Math.round(art.volume * 100) !== percent) art.volume = percent / 100;
    } catch {
      art.notice.show = fallback;
      return;
    }
    // 部分 iOS 浏览器静默忽略 volume 赋值，不要误报音量或突然解除静音。
    if (Math.round(art.volume * 100) !== percent) {
      art.notice.show = fallback;
      return;
    }
    if (percent > 0 && art.muted) art.muted = false;
    art.notice.show = `音量 ${percent}%`;
  }

  function move(event: TouchEvent) {
    if (!swipe) return;
    if (art.isLock || event.touches.length !== 1) return reset();
    const { clientX, clientY } = event.touches[0];
    const dx = clientX - swipe.x;
    const dy = clientY - swipe.y;
    // 网页全屏会顺时针旋转 90°，这时屏幕向右才是画面向上。
    const up = art.isRotate ? dx : -dy;
    const across = art.isRotate ? dy : dx;
    if (!swipe.active) {
      if (Math.max(Math.abs(up), Math.abs(across)) < 8) {
        event.stopPropagation();
        return;
      }
      if (Math.abs(up) <= Math.abs(across)) return reset();
      swipe.active = true;
      // 截获纵滑后，仍通知 Artplayer 取消长按加速。
      art.emit('document:touchmove', event);
    }
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
    const value = swipe.start + Math.round((up / swipe.height) * 100);
    if (!swipe.left) return setVolume(value);
    brightness = Math.max(20, Math.min(200, value));
    player.style.setProperty(
      '--mtv-picture-filter',
      brightness === 100 ? 'none' : `brightness(${brightness}%)`
    );
    art.notice.show = `亮度 ${brightness}%`;
  }

  player.addEventListener('touchstart', start, { capture: true, passive: true });
  player.addEventListener('touchmove', move, { capture: true, passive: false });
  player.addEventListener('touchend', reset, true);
  player.addEventListener('touchcancel', reset, true);
  art.on('destroy', () => {
    player.removeEventListener('touchstart', start, true);
    player.removeEventListener('touchmove', move, true);
    player.removeEventListener('touchend', reset, true);
    player.removeEventListener('touchcancel', reset, true);
    player.style.removeProperty('--mtv-picture-filter');
  });
  return { name: 'playerGestures' };
}
