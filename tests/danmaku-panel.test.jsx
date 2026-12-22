import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import DanmakuPanel from '@/components/DanmakuPanel';
import { getEpisodes, searchAnime } from '@/lib/danmaku/api';

jest.mock('@/lib/danmaku/api', () => ({
  getEpisodes: jest.fn(),
  searchAnime: jest.fn(),
}));
const sources = [
  { animeId: 1, animeTitle: '甲源' },
  { animeId: 2, animeTitle: '乙源' },
];
const response = (id) => ({
  success: true,
  bangumi: {
    animeTitle: sources[id - 1].animeTitle,
    episodes: [{ episodeId: id, episodeTitle: '分集' + id }],
  },
});

test('自动匹配失败后沿用补搜候选，打开手选面板不发搜索或擅选分集', async () => {
  const choose = jest.fn();
  searchAnime.mockClear();
  getEpisodes.mockResolvedValue(response(2));
  render(<DanmakuPanel initialResults={[sources[1]]} currentEpisodeIndex={0} videoTitle='旅途' currentSelection={null} onDanmakuSelect={choose} />);
  fireEvent.click(screen.getByText('乙源', { selector: 'p' }));
  const episode = await screen.findByText('分集2');
  expect(searchAnime).not.toHaveBeenCalled();
  expect(choose).not.toHaveBeenCalled();
  fireEvent.click(episode);
  expect(choose).toHaveBeenCalledWith(expect.objectContaining({ episodeId: 2, searchKeyword: '旅途' }), response(2).bangumi.episodes);
});

test('手选分集同时保留原搜索身份与实际目录身份', async () => {
  const item = { ...sources[1], animeTitle: '乙源(2026)', startDate: '2026-01-01' };
  searchAnime.mockResolvedValue({ success: true, animes: [item] });
  getEpisodes.mockResolvedValue(response(2));
  const choose = jest.fn();
  render(<DanmakuPanel currentEpisodeIndex={0} videoTitle='旅途' currentSelection={null} onDanmakuSelect={choose} />);
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
  fireEvent.click(await screen.findByText('乙源(2026)', { selector: 'p' }));
  fireEvent.click(await screen.findByText('分集2'));
  expect(choose).toHaveBeenCalledWith(expect.objectContaining({
    animeTitle: '乙源', searchTitle: '乙源(2026)', startDate: '2026-01-01', episodeId: 2,
  }), response(2).bangumi.episodes);
});

test('片源条目多于弹幕时仍能手选短目录；迟到的旧源目录不覆盖新源', async () => {
  let finish;
  searchAnime.mockResolvedValue({ success: true, animes: sources });
  getEpisodes.mockImplementation((id) =>
    id === 1
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : Promise.resolve(response(2))
  );
  const choose = jest.fn();
  render(
    <DanmakuPanel
      currentEpisodeIndex={112}
      videoTitle='旅途'
      currentSelection={null}
      onDanmakuSelect={choose}
    />
  );
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
  fireEvent.click(await screen.findByText('甲源', { selector: 'p' }));
  fireEvent.click(screen.getByText(/返回搜索结果/));
  await act(async () => {
    fireEvent.click(screen.getByText('乙源', { selector: 'p' }));
  });
  await act(async () => {
    finish(response(1));
  });
  expect(screen.queryByText('分集1')).toBeNull();
  fireEvent.click(screen.getByText('分集2'));
  expect(choose).toHaveBeenCalledWith(
    expect.objectContaining({ animeId: 2, episodeId: 2 }),
    response(2).bangumi.episodes
  );
});
