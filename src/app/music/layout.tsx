import { MUSIC_TYPE_SCALE } from '@/components/music/tokens';

import './music.css';

import MusicClient from './MusicClient';

export default function MusicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // style 里的 --music-px 是全模块的排版标尺（见 tokens.ts 的 MUSIC_TYPE_SCALE）。
    // 铺在这层而不是页面上：抽屉是 MusicClient 的同级兄弟、不在页面里，铺在页面上
    // 它就取到空值，`calc(N*var(--music-px))` 整条失效、字号退回继承。
    <div
      style={MUSIC_TYPE_SCALE}
      className='font-primary'
    >
      <MusicClient>{children}</MusicClient>
    </div>
  );
}
