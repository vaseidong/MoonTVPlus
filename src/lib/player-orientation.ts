import type Artplayer from 'artplayer';

// Artplayer 5.4 只在进入网页全屏时计算一次旋转，转屏后旧 transform 会裁掉弹幕和控件。
export function syncWebOrientation(art: Artplayer, width: number, height: number) {
  const { $player, $video } = art.template;
  const { videoWidth, videoHeight } = $video;
  if (!art.fullscreenWeb || !width || !height || !videoWidth || !videoHeight) return;
  const rotate = (videoWidth - videoHeight) * (width - height) < 0;
  const style = $player.style;
  if (!rotate && !art.isRotate) return;
  if (rotate && art.isRotate && style.width === `${height}px` && style.height === `${width}px`) return;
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
