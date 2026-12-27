import type Artplayer from 'artplayer';

function isImmersiveHost(player: HTMLElement): boolean {
  return Boolean(player.closest?.('.ios-pwa-immersive'));
}

export function resetWebOrientation(art: Artplayer) {
  const { $player } = art.template;
  const style = $player.style;
  style.width = '';
  style.height = '';
  style.transformOrigin = '';
  style.transform = '';
  $player.classList.remove('art-auto-orientation');
  (art as { isRotate: boolean }).isRotate = false;
  art.emit('resize');
}

// Artplayer 5.4 只在进入网页全屏时计算一次旋转，转屏后旧 transform 会裁掉弹幕和控件；
// 同时扩展支持 iOS PWA 自绘全屏（.ios-pwa-immersive）与手动强制旋转。
export function syncWebOrientation(
  art: Artplayer,
  width: number,
  height: number,
  forceRotate?: boolean
) {
  const { $player, $video } = art.template;
  const { videoWidth, videoHeight } = $video;
  const inWebLike = Boolean(art.fullscreenWeb || isImmersiveHost($player));
  if (!inWebLike || !width || !height) return;
  if (typeof forceRotate !== 'boolean' && (!videoWidth || !videoHeight)) return;
  const rotate =
    typeof forceRotate === 'boolean'
      ? forceRotate
      : (videoWidth - videoHeight) * (width - height) < 0;
  const style = $player.style;
  if (!rotate && !art.isRotate) return;
  if (
    rotate &&
    art.isRotate &&
    style.width === `${height}px` &&
    style.height === `${width}px`
  ) {
    return;
  }
  style.width = rotate ? `${height}px` : '100%';
  style.height = rotate ? `${width}px` : '100%';
  style.transformOrigin = rotate ? '0 0' : '';
  style.transform = rotate ? `rotate(90deg) translate(0, -${width}px)` : '';
  $player.classList.toggle('art-auto-orientation', rotate);
  // 5.4 的类型标为只读，但内置插件写入这个实例字段，手势也依赖它。
  (art as { isRotate: boolean }).isRotate = rotate;
  art.emit('resize');
}

export function watchWebOrientation(art: Artplayer) {
  if (!art.plugins.autoOrientation) return;
  const sync = () => {
    const { clientWidth, clientHeight } = document.documentElement;
    syncWebOrientation(art, clientWidth, clientHeight);
  };
  window.addEventListener('resize', sync);
  art.on('video:loadedmetadata', sync);
  art.on('resize', sync);
  art.on('destroy', () => window.removeEventListener('resize', sync));
}
