/** @author yangxingdong */
import type Artplayer from 'artplayer';

import {
  calculateSeekTime,
  DEFAULT_SEEK_STEP_SECONDS,
  formatSeekDuration,
  loadStoredSeconds,
  normalizeStoredSeconds,
  SEEK_STEP_STORAGE_KEY,
} from '@/lib/player-seek-settings';

export const DOUBLE_CLICK_SEEK_ZONE_RATIO = 0.3;
export const DOUBLE_CLICK_SEEK_DELAY_MS = 300;
export const DOUBLE_CLICK_SEEK_COMBO_MS = 500;

export interface PlayerGesturesOptions {
  /** 动态获取快进/快退步长（秒），默认读取本地 seekStepSeconds（兜底 10 秒） */
  getSeekStep?: () => number;
  /** 左右双击区域的画面宽度比例（0 < ratio < 0.5），默认 0.3（左 30% / 中 40% / 右 30%） */
  zoneRatio?: number;
  /** 双击判定窗口（毫秒），默认沿用 Artplayer.DBCLICK_TIME（300ms） */
  doubleClickDelay?: number;
  /** 同侧连续快退/快进连击窗口（毫秒），默认 500ms */
  comboWindow?: number;
}

export function createPlayerGestures(options: PlayerGesturesOptions = {}) {
  const zoneRatio =
    typeof options.zoneRatio === 'number' &&
    Number.isFinite(options.zoneRatio) &&
    options.zoneRatio > 0 &&
    options.zoneRatio < 0.5
      ? options.zoneRatio
      : DOUBLE_CLICK_SEEK_ZONE_RATIO;

  const comboWindow =
    typeof options.comboWindow === 'number' &&
    Number.isFinite(options.comboWindow) &&
    options.comboWindow > 0
      ? options.comboWindow
      : DOUBLE_CLICK_SEEK_COMBO_MS;

  return function playerGesturesPlugin(art: Artplayer) {
    const { $player: player, $video: video } = art.template;
    let destroyed = false;
    let brightness = 100;
    let swipe: {
      x: number;
      y: number;
      height: number;
      left: boolean;
      active: boolean;
      start: number;
    } | null = null;

    const replayedClicks = new WeakSet<Event>();
    let pendingClick: {
      side: -1 | 1;
      target: HTMLVideoElement | HTMLCanvasElement;
      clientX: number;
      clientY: number;
      timer: ReturnType<typeof setTimeout>;
    } | null = null;
    let combo: {
      side: -1 | 1;
      totalSeconds: number;
      timer: ReturnType<typeof setTimeout>;
    } | null = null;
    let lastPictureZone: -1 | 0 | 1 | null = null;
    let blockNextDblClickUntil = 0;

    function isPictureTarget(
      target: EventTarget | null
    ): target is HTMLVideoElement | HTMLCanvasElement {
      return (
        target === video ||
        (target instanceof HTMLCanvasElement &&
          target.hasAttribute('data-mtv-picture'))
      );
    }

    function clearPendingClick() {
      if (!pendingClick) return;
      clearTimeout(pendingClick.timer);
      pendingClick = null;
    }

    function clearCombo() {
      if (!combo) return;
      clearTimeout(combo.timer);
      combo = null;
    }

    function resetSwipe() {
      swipe = null;
    }

    function resolveDoubleClickDelay(): number {
      if (
        typeof options.doubleClickDelay === 'number' &&
        Number.isFinite(options.doubleClickDelay) &&
        options.doubleClickDelay > 0
      ) {
        return options.doubleClickDelay;
      }
      const ctorDelay = (
        art.constructor as { DBCLICK_TIME?: unknown } | undefined
      )?.DBCLICK_TIME;
      if (
        typeof ctorDelay === 'number' &&
        Number.isFinite(ctorDelay) &&
        ctorDelay > 0
      ) {
        return ctorDelay;
      }
      return DOUBLE_CLICK_SEEK_DELAY_MS;
    }

    function resolveSeekStep(): number {
      const custom = options.getSeekStep?.();
      if (typeof custom === 'number') {
        const normalized = normalizeStoredSeconds(custom);
        if (normalized !== null) return normalized;
      }
      return loadStoredSeconds(
        SEEK_STEP_STORAGE_KEY,
        DEFAULT_SEEK_STEP_SECONDS
      );
    }

    function canDoubleClickSeek(): boolean {
      if (destroyed || art.isLock || art.option?.isLive) return false;
      if (art.setting?.show || art.contextmenu?.show) return false;
      const duration = art.duration;
      return (
        typeof duration === 'number' &&
        Number.isFinite(duration) &&
        duration > 0
      );
    }

    function resolveSeekZone(
      clientX: number,
      clientY: number
    ): -1 | 0 | 1 | null {
      const rect = player.getBoundingClientRect();
      // 网页全屏顺时针旋转 90° 时，屏幕纵向对应画面横向（上为左、下为右）。
      const span = art.isRotate ? rect.height : rect.width;
      const cross = art.isRotate ? rect.width : rect.height;
      if (!span || !cross) return null;
      const alongPos = art.isRotate ? clientY - rect.top : clientX - rect.left;
      const crossPos = art.isRotate ? clientX - rect.left : clientY - rect.top;
      if (alongPos < 0 || alongPos > span || crossPos < 0 || crossPos > cross) {
        return null;
      }
      const ratio = alongPos / span;
      if (ratio < zoneRatio) return -1;
      if (ratio > 1 - zoneRatio) return 1;
      return 0;
    }

    function performSeek(direction: -1 | 1) {
      const step = resolveSeekStep();
      const currentTime = Number.isFinite(art.currentTime)
        ? art.currentTime
        : 0;
      art.currentTime = calculateSeekTime(
        currentTime,
        art.duration,
        direction,
        step
      );

      const totalSeconds =
        combo && combo.side === direction ? combo.totalSeconds + step : step;
      clearCombo();
      combo = {
        side: direction,
        totalSeconds,
        timer: setTimeout(clearCombo, comboWindow),
      };
      art.notice.show = `${
        direction < 0 ? '快退' : '快进'
      } ${formatSeekDuration(totalSeconds)}`;
    }

    function onClick(event: MouseEvent) {
      if (replayedClicks.has(event)) return;
      if (event.button !== 0) return;

      if (!isPictureTarget(event.target)) {
        clearPendingClick();
        clearCombo();
        lastPictureZone = null;
        return;
      }

      if (!canDoubleClickSeek()) {
        clearPendingClick();
        clearCombo();
        lastPictureZone = null;
        return;
      }

      const zone = resolveSeekZone(event.clientX, event.clientY);
      if (zone === null || zone === 0) {
        const hadSideInteraction =
          pendingClick !== null ||
          combo !== null ||
          (lastPictureZone !== null && lastPictureZone !== 0);
        clearPendingClick();
        clearCombo();
        if (hadSideInteraction) {
          blockNextDblClickUntil = Date.now() + resolveDoubleClickDelay();
        }
        lastPictureZone = zone;
        return;
      }

      // 拦截左右侧点击，避免第一次点击就误触播放/暂停或移动端控制栏闪烁。
      event.stopPropagation();
      lastPictureZone = zone;

      if (combo && combo.side === zone) {
        clearPendingClick();
        blockNextDblClickUntil = Date.now() + resolveDoubleClickDelay();
        performSeek(zone);
        return;
      }

      if (combo && combo.side !== zone) {
        clearCombo();
      }

      if (pendingClick && pendingClick.side === zone) {
        clearPendingClick();
        blockNextDblClickUntil = Date.now() + resolveDoubleClickDelay();
        performSeek(zone);
        return;
      }

      clearPendingClick();
      const target = event.target;
      const { clientX, clientY } = event;
      const delay = resolveDoubleClickDelay();
      pendingClick = {
        side: zone,
        target,
        clientX,
        clientY,
        timer: setTimeout(() => {
          const current = pendingClick;
          pendingClick = null;
          if (!current || destroyed || art.isLock) return;
          if (!player.contains(current.target)) return;
          const synthetic = new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            clientX: current.clientX,
            clientY: current.clientY,
            button: 0,
          });
          replayedClicks.add(synthetic);
          current.target.dispatchEvent(synthetic);
        }, delay),
      };
    }

    function onDblClick(event: MouseEvent) {
      if (!isPictureTarget(event.target)) return;
      if (!canDoubleClickSeek()) return;
      const zone = resolveSeekZone(event.clientX, event.clientY);
      if (zone === -1 || zone === 1 || Date.now() <= blockNextDblClickUntil) {
        event.stopPropagation();
        if (event.cancelable) event.preventDefault();
      }
    }

    function start(event: TouchEvent) {
      resetSwipe();
      if (art.isLock || event.touches.length !== 1) {
        clearPendingClick();
        clearCombo();
        return;
      }
      if (!isPictureTarget(event.target)) {
        clearPendingClick();
        clearCombo();
        return;
      }
      const rect = player.getBoundingClientRect();
      const { clientX: x, clientY: y } = event.touches[0];
      const left = art.isRotate
        ? y < rect.top + rect.height / 2
        : x < rect.left + rect.width / 2;
      const height = art.isRotate ? rect.width : rect.height;
      if (!height) return;
      const volume = art.muted ? 0 : Math.round(art.volume * 100);
      swipe = {
        x,
        y,
        height,
        left,
        active: false,
        start: left ? brightness : volume,
      };
    }

    function setVolume(value: number) {
      const percent = Math.max(0, Math.min(100, value));
      const fallback = '请使用设备音量键调节';
      try {
        if (Math.round(art.volume * 100) !== percent) {
          art.volume = percent / 100;
        }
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
      if (art.isLock || event.touches.length !== 1) {
        clearPendingClick();
        clearCombo();
        return resetSwipe();
      }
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
        clearPendingClick();
        clearCombo();
        if (Math.abs(up) <= Math.abs(across)) return resetSwipe();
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

    function end() {
      if (player.classList.contains('art-fast-forward')) {
        clearPendingClick();
        clearCombo();
      }
      resetSwipe();
    }

    function cancel() {
      resetSwipe();
      clearPendingClick();
      clearCombo();
    }

    player.addEventListener('click', onClick, true);
    player.addEventListener('dblclick', onDblClick, true);
    player.addEventListener('touchstart', start, {
      capture: true,
      passive: true,
    });
    player.addEventListener('touchmove', move, {
      capture: true,
      passive: false,
    });
    player.addEventListener('touchend', end, true);
    player.addEventListener('touchcancel', cancel, true);
    art.on('destroy', () => {
      destroyed = true;
      clearPendingClick();
      clearCombo();
      resetSwipe();
      player.removeEventListener('click', onClick, true);
      player.removeEventListener('dblclick', onDblClick, true);
      player.removeEventListener('touchstart', start, true);
      player.removeEventListener('touchmove', move, true);
      player.removeEventListener('touchend', end, true);
      player.removeEventListener('touchcancel', cancel, true);
      player.style.removeProperty('--mtv-picture-filter');
    });
    return { name: 'playerGestures' };
  };
}

export function playerGestures(art: Artplayer) {
  return createPlayerGestures()(art);
}
