import type { DanmakuAnime, DanmakuSelection } from './types';

// 只保存用户选择的身份，不保存搜索排名或整个搜索响应。
const prefix = 'danmaku_selection_v3:';
type Choice = {
  source?: Pick<DanmakuAnime, 'animeId' | 'animeTitle' | 'startDate'>;
  keyword?: string;
  manual?: DanmakuSelection;
  upload?: boolean;
};

export function readChoice(scope: string): Choice | null {
  try {
    const raw = sessionStorage.getItem(prefix + scope);
    if (!raw) return null;
    const choice: Choice = JSON.parse(raw);
    const item = choice.source || choice.manual;
    if (
      item &&
      (!Number.isSafeInteger(item.animeId) ||
        typeof item.animeTitle !== 'string')
    )
      return null;
    if (choice.manual && !Number.isSafeInteger(choice.manual.episodeId))
      return null;
    if (choice.keyword && typeof choice.keyword !== 'string') return null;
    return choice;
  } catch {
    return null;
  }
}

export function saveChoice(scope: string, choice: Choice | null) {
  try {
    if (choice) sessionStorage.setItem(prefix + scope, JSON.stringify(choice));
    else sessionStorage.removeItem(prefix + scope);
  } catch {
    // 隐私模式或存储满时仍可播放本次手选的弹幕。
  }
}
