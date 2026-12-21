import { parseSeasonFromTitle } from '@/lib/season-parser';

it.each([
  ['现在就出发 第四季', 4], ['现在就出发 第 4 季', 4], ['现在就出发 第4季', 4],
  ['综艺 第二十一季', 21], ['剧 第十二部', 12], ['剧 Season4', 4], ['剧 S04', 4],
  ['剧 Season 4', 4], ['2026年特别节目', null], ['四月是你的谎言', null],
])('%s 解析季度', (title, seasonNumber) => {
  expect(parseSeasonFromTitle(title).seasonNumber).toBe(seasonNumber);
});
