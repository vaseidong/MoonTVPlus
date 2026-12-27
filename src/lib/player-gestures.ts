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
export const DEFAULT_LONG_PRESS_DELAY_MS = 400;
export const DEFAULT_LONG_PRESS_RATE = 2;

export interface LongPressSpeedOptions {
  /** 是否由本插件接管长按倍速（建议配合 ArtPlayer fastForward: false） */
  enabled?: boolean;
  /** 触发长按倍速的按住时长（毫秒），默认 400ms */
  delayMs?: number;
  /** 长按倍速倍率，默认 2x */
  rate?: number;
  /** 是否禁用长按倍速（如观影室房员模式） */
  shouldDisable?: () => boolean;
}

export interface PlayerGesturesOptions {
  /** 动态获取快进/快退步长（秒），默认读取本地 seekStepSeconds（兜底 10 秒） */
  getSeekStep?: () => number;
  /** 左右双击区域的画面宽度比例（0 < ratio < 0.5），默认 0.3（左 30% / 中 40% / 右 30%） */
  zoneRatio?: number;
  /** 双击判定窗口（毫秒），默认沿用 Artplayer.DBCLICK_TIME（300ms） */
  doubleClickDelay?: number;
  /** 同侧连续快退/快进连击窗口（毫秒），默认 500ms */
  comboWindow?: number;
  /** 仅在全屏（原生/网页/iOS PWA 沉浸式全屏）时响应纵滑亮度与音量，非全屏归还页面滚动 */
  verticalSwipeOnlyFullscreen?: boolean;
  /** 接管横向滑动进度（拖动仅预览、松手才 seek，避免 ArtPlayer 原生按 50% 总片长跳变与卡顿） */
  horizontalSeek?: boolean;
  /** 是否禁用横向拖动与双击 seek（如观影室房员模式） */
  shouldDisableSeek?: () => boolean;
  /** 自定义长按倍速配置 */
  longPressSpeed?: LongPressSpeedOptions;
}

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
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

  const verticalOnlyFullscreen = Boolean(options.verticalSwipeOnlyFullscreen);
  const enableHorizontalSeek = Boolean(options.horizontalSeek);
  const longPressEnabled = Boolean(options.longPressSpeed?.enabled);
  const longPressDelay =
    typeof options.longPressSpeed?.delayMs === 'number' &&
    options.longPressSpeed.delayMs > 0
      ? options.longPressSpeed.delayMs
      : DEFAULT_LONG_PRESS_DELAY_MS;
  const longPressRate =
    typeof options.longPressSpeed?.rate === 'number' &&
    options.longPressSpeed.rate > 1
      ? options.longPressSpeed.rate
      : DEFAULT_LONG_PRESS_RATE;

  return function playerGesturesPlugin(art: Artplayer) {
    const { $player: player, $video: video } = art.template;
    let destroyed = false;
    let brightness = 100;
    let swipe: {
      x: number;
      y: number;
      width: number;
      height: number;
      left: boolean;
      mode: 'vertical' | 'horizontal' | null;
      start: number;
      startTime: number;
      duration: number;
      pendingSeek: number | null;
      allowVertical: boolean;
      allowHorizontal: boolean;
      reportedReadOnlyVolume: boolean;
    } | null = null;

    let longPressTimer: ReturnType<typeof setTimeout> | null = null;
    let longPressActive = false;
    let savedPlaybackRate = 1;
    let suppressClickUntil = 0;

    let seekHudEl: HTMLDivElement | null = null;
    let speedHudEl: HTMLDivElement | null = null;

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

    function isAnyFullscreen(): boolean {
      const a = art as unknown as {
        fullscreen?: boolean;
        fullscreenWeb?: boolean;
      };
      return Boolean(
        a.fullscreen ||
          a.fullscreenWeb ||
          player.classList.contains('art-fullscreen') ||
          player.classList.contains('art-fullscreen-web') ||
          player.closest('.ios-pwa-immersive')
      );
    }

    function isPictureTarget(
      target: EventTarget | null
    ): target is HTMLVideoElement | HTMLCanvasElement {
      return (
        target === video ||
        (target instanceof HTMLCanvasElement &&
          target.hasAttribute('data-mtv-picture'))
      );
    }

    function ensureSeekHud(): HTMLDivElement {
      if (seekHudEl && player.contains(seekHudEl)) return seekHudEl;
      const el = document.createElement('div');
      el.className = 'mtv-gesture-pill mtv-gesture-seek';
      el.setAttribute('aria-hidden', 'true');
      player.appendChild(el);
      seekHudEl = el;
      return el;
    }

    function hideSeekHud() {
      if (seekHudEl) {
        seekHudEl.style.display = 'none';
      }
    }

    function showSeekHud(targetTime: number, duration: number, delta: number) {
      const el = ensureSeekHud();
      const sign = delta >= 0 ? '+' : '-';
      const deltaLabel =
        delta === 0 ? '0秒' : `${sign}${formatSeekDuration(Math.abs(delta))}`;
      const pct = duration > 0 ? Math.min(100, Math.max(0, (targetTime / duration) * 100)) : 0;
      el.style.display = 'flex';
      el.innerHTML =
        `<div class="mtv-gesture-seek-delta">${deltaLabel}</div>` +
        `<div class="mtv-gesture-seek-time">${formatClock(targetTime)} / ${formatClock(duration)}</div>` +
        `<div class="mtv-gesture-seek-bar"><span style="width:${pct.toFixed(1)}%"></span></div>`;
    }

    function ensureSpeedHud(): HTMLDivElement {
      if (speedHudEl && player.contains(speedHudEl)) return speedHudEl;
      const el = document.createElement('div');
      el.className = 'mtv-gesture-pill mtv-gesture-speed';
      el.setAttribute('aria-hidden', 'true');
      player.appendChild(el);
      speedHudEl = el;
      return el;
    }

    function hideSpeedHud() {
      if (speedHudEl) {
        speedHudEl.style.display = 'none';
      }
    }

    function clearLongPressTimer() {
      if (longPressTimer !== null) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
      }
    }

    function stopLongPress() {
      clearLongPressTimer();
      if (!longPressActive) return;
      longPressActive = false;
      player.classList.remove('art-fast-forward');
      hideSpeedHud();
      try {
        art.playbackRate = savedPlaybackRate;
      } catch {
        // 忽略销毁期间的赋值异常
      }
      delete player.dataset.mtvTempRate;
      suppressClickUntil = Date.now() + 350;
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
      hideSeekHud();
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
      if (options.shouldDisableSeek?.()) return false;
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
      if (Date.now() < suppressClickUntil) {
        event.stopPropagation();
        if (event.cancelable) event.preventDefault();
        return;
      }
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
      clearLongPressTimer();
      if (art.isLock || event.touches.length !== 1) {
        stopLongPress();
        clearPendingClick();
        clearCombo();
        return;
      }
      if (!isPictureTarget(event.target)) {
        stopLongPress();
        clearPendingClick();
        clearCombo();
        return;
      }
      const rect = player.getBoundingClientRect();
      const { clientX: x, clientY: y } = event.touches[0];
      const left = art.isRotate
        ? y < rect.top + rect.height / 2
        : x < rect.left + rect.width / 2;
      const width = art.isRotate ? rect.height : rect.width;
      const height = art.isRotate ? rect.width : rect.height;
      if (!height || !width) return;

      const allowVertical = !verticalOnlyFullscreen || isAnyFullscreen();
      const duration =
        typeof art.duration === 'number' && Number.isFinite(art.duration)
          ? art.duration
          : 0;
      const allowHorizontal =
        enableHorizontalSeek &&
        !art.option?.isLive &&
        !options.shouldDisableSeek?.() &&
        duration > 0;
      const startTime = Number.isFinite(art.currentTime) ? art.currentTime : 0;
      const volume = art.muted ? 0 : Math.round(art.volume * 100);

      swipe = {
        x,
        y,
        width,
        height,
        left,
        mode: null,
        start: left ? brightness : volume,
        startTime,
        duration,
        pendingSeek: null,
        allowVertical,
        allowHorizontal,
        reportedReadOnlyVolume: false,
      };

      if (
        longPressEnabled &&
        !art.option?.isLive &&
        !art.setting?.show &&
        !art.contextmenu?.show &&
        !options.longPressSpeed?.shouldDisable?.() &&
        !video.paused
      ) {
        longPressTimer = setTimeout(() => {
          longPressTimer = null;
          if (destroyed || art.isLock || video.paused || !swipe || swipe.mode) {
            return;
          }
          clearPendingClick();
          clearCombo();
          savedPlaybackRate =
            typeof art.playbackRate === 'number' &&
            Number.isFinite(art.playbackRate) &&
            art.playbackRate > 0
              ? art.playbackRate
              : 1;
          longPressActive = true;
          player.dataset.mtvTempRate = '1';
          player.classList.add('art-fast-forward');
          try {
            art.playbackRate = longPressRate;
          } catch {
            // 忽略异常
          }
          const hud = ensureSpeedHud();
          hud.textContent = `▶▶ ${longPressRate.toFixed(1)}x 倍速播放中`;
          hud.style.display = 'flex';
        }, longPressDelay);
      }
    }

    function setVolume(value: number) {
      const percent = Math.max(0, Math.min(100, value));
      const fallback = '请使用设备音量键调节';
      const notifyReadOnly = () => {
        if (swipe?.reportedReadOnlyVolume) return;
        if (swipe) swipe.reportedReadOnlyVolume = true;
        art.notice.show = fallback;
      };
      try {
        if (Math.round(art.volume * 100) !== percent) {
          art.volume = percent / 100;
        }
      } catch {
        notifyReadOnly();
        return;
      }
      // 部分 iOS 浏览器静默忽略 volume 赋值，不要误报音量或突然解除静音。
      if (Math.round(art.volume * 100) !== percent) {
        notifyReadOnly();
        return;
      }
      if (percent > 0 && art.muted) art.muted = false;
      art.notice.show = `音量 ${percent}%`;
    }

    function move(event: TouchEvent) {
      if (longPressActive) {
        if (event.cancelable) event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (!swipe) return;
      if (art.isLock || event.touches.length !== 1) {
        clearLongPressTimer();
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
      if (!swipe.mode) {
        if (Math.max(Math.abs(up), Math.abs(across)) < 8) {
          if (swipe.allowVertical || !verticalOnlyFullscreen) {
            event.stopPropagation();
          }
          return;
        }
        clearLongPressTimer();
        clearPendingClick();
        clearCombo();
        if (Math.abs(up) <= Math.abs(across)) {
          if (!swipe.allowHorizontal) return resetSwipe();
          swipe.mode = 'horizontal';
          art.emit('document:touchmove', event);
        } else {
          if (!swipe.allowVertical) return resetSwipe();
          swipe.mode = 'vertical';
          // 截获纵滑后，仍通知 Artplayer 取消长按加速。
          art.emit('document:touchmove', event);
        }
      }

      if (event.cancelable) event.preventDefault();
      event.stopPropagation();

      if (swipe.mode === 'horizontal') {
        const spanSeconds = Math.min(
          Math.max(swipe.duration * 0.25, 45),
          180
        );
        const effectiveSpan = Math.min(swipe.duration, spanSeconds);
        const deltaSec = Math.round((across / swipe.width) * effectiveSpan);
        const targetTime = Math.max(
          0,
          Math.min(swipe.duration, swipe.startTime + deltaSec)
        );
        swipe.pendingSeek = targetTime;
        showSeekHud(
          targetTime,
          swipe.duration,
          Math.round(targetTime - swipe.startTime)
        );
        return;
      }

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
      const wasLongPress = longPressActive;
      stopLongPress();
      if (wasLongPress || player.classList.contains('art-fast-forward')) {
        clearPendingClick();
        clearCombo();
      }
      if (swipe?.mode === 'horizontal' && swipe.pendingSeek !== null) {
        art.currentTime = swipe.pendingSeek;
        suppressClickUntil = Date.now() + 300;
      } else if (swipe?.mode === 'vertical') {
        suppressClickUntil = Date.now() + 250;
      }
      resetSwipe();
    }

    function cancel() {
      stopLongPress();
      resetSwipe();
      clearPendingClick();
      clearCombo();
    }

    function onVisibilityChange() {
      if (document.hidden) {
        stopLongPress();
        resetSwipe();
      }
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
    document.addEventListener('visibilitychange', onVisibilityChange);
    art.on('destroy', () => {
      destroyed = true;
      stopLongPress();
      clearPendingClick();
      clearCombo();
      resetSwipe();
      seekHudEl?.remove();
      speedHudEl?.remove();
      seekHudEl = null;
      speedHudEl = null;
      player.removeEventListener('click', onClick, true);
      player.removeEventListener('dblclick', onDblClick, true);
      player.removeEventListener('touchstart', start, true);
      player.removeEventListener('touchmove', move, true);
      player.removeEventListener('touchend', end, true);
      player.removeEventListener('touchcancel', cancel, true);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      player.style.removeProperty('--mtv-picture-filter');
      delete player.dataset.mtvTempRate;
    });
    return { name: 'playerGestures' };
  };
}

export function playerGestures(art: Artplayer) {
  return createPlayerGestures()(art);
}
