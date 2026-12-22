import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import EpisodeSelector from '@/components/EpisodeSelector';
import { VarietyPicker } from '@/components/VarietyList';

test('未能匹配时允许取消或在新目录中手动选择，返回真实索引', () => {
  HTMLDialogElement.prototype.showModal = function () {this.open=true};
  HTMLDialogElement.prototype.close = function () {this.open=false};
  const finish=jest.fn();
  render(<VarietyPicker original='旧源节目' target={{source_name:'新源',episodes:titles,episodes_titles:titles}} finish={finish} />);
  expect(finish).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'取消换源'}));
  expect(finish).toHaveBeenCalledWith(null);
  fireEvent.click(screen.getByTitle(titles[53]));
  expect(finish).toHaveBeenLastCalledWith(53);
});
import { stepEpisode, varietyRows } from '@/lib/variety';

jest.mock('next/navigation', () => ({useRouter: () => ({})}));
jest.mock('@/components/DanmakuPanel', () => () => null);
jest.mock('@/components/EpisodeTitleCorrectDialog', () => () => null);
jest.mock('@/components/EpisodeFilterSettings', () => () => null);
jest.mock('@/components/ProxyImage', () => () => null);
jest.mock('@/lib/utils', () => ({}));
jest.mock('@/lib/db.client', () => ({getCachedPlayRecordsSnapshot:()=>({}), generateStorageKey:()=>''}));
jest.mock('@/lib/tvbox-bridge.client', () => ({}));
const titles = [...Array.from({length:51},(_,i)=>`回顾特辑${i}`),'20261010第1期上','20261010第1期上纯享', '20261011第1期下', '20261012加更第1期'];
const rows = varietyRows({episodes:titles,episodes_titles:titles});
const props = {totalEpisodes:titles.length,episodes_titles:titles,richEpisodeNames:['第1期上：出发！森林大冒险'],value:1};
const scroll = Element.prototype.scrollTo;
beforeAll(()=>{Element.prototype.scrollTo=jest.fn()});
afterAll(()=>{Element.prototype.scrollTo=scroll});

test('综艺用片源真名，筛选不受 50 条分页、倒序或屏蔽影响，下标不变', () => {
  const onChange=jest.fn();
  const filter={rules:[{type:'normal',keyword:'纯享',enabled:true}]};
  function Test() {
    const [group,setGroup]=React.useState('全部');
    return <EpisodeSelector {...props} variety={rows} varietyGroup={group} onVarietyGroup={setGroup} episodeFilterConfig={filter} onChange={onChange} />;
  }
  render(<Test />);
  expect(screen.queryByText(/森林大冒险/)).toBeNull();
  expect(screen.getByTitle('回顾特辑0')).toBeDisabled();
  expect(screen.queryByTitle(titles[52])).toBeNull();
  fireEvent.click(screen.getByRole('button',{pressed:false,name:/^正片/}));
  expect(screen.queryByTitle('回顾特辑0')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'倒序排列'}));
  const visible=screen.getAllByTitle(/2026/);
  expect(visible.map(e=>e.title)).toEqual([titles[53],titles[51]]);
  fireEvent.click(visible[0]); expect(onChange).toHaveBeenCalledWith(53);
  fireEvent.click(screen.getByRole('button',{pressed:false,name:/^加更/}));
  fireEvent.click(screen.getByTitle(titles[54]));expect(onChange).toHaveBeenCalledWith(54);
  fireEvent.click(screen.getByRole('button',{pressed:false,name:/^其他/}));
  expect(screen.queryByTitle(titles[54])).toBeNull();
});

test('正片列表和连播跳过沉浸版；其他分组保留原名和片源下标', () => {
  const labels = [
    '第20261112期上', '沉浸版第5期上', '第20261113期沉浸版下',
    '20261113沉浸版上', '第20261113期沉浸下', '第20261112期下',
  ];
  const items = varietyRows({episodes:labels, episodes_titles:labels});
  const onChange = jest.fn();
  function Test() {
    const [group, setGroup] = React.useState('正片');
    return <EpisodeSelector value={1} totalEpisodes={labels.length} episodes_titles={labels}
      variety={items} varietyGroup={group} onVarietyGroup={setGroup} onChange={onChange} />;
  }
  render(<Test />);
  expect(screen.getAllByTitle(/期|沉浸/).map(el => el.title)).toEqual([labels[0], labels[5]]);
  expect(stepEpisode(items, 0, 1, '正片')).toBe(5);
  expect(stepEpisode(items, 5, -1, '正片')).toBe(0);
  fireEvent.click(screen.getByRole('button', {pressed:false, name:/^其他/}));
  expect(screen.getAllByTitle(/沉浸/).map(el => el.title)).toEqual(labels.slice(1, 5));
  fireEvent.click(screen.getByTitle(labels[3]));
  expect(onChange).toHaveBeenCalledWith(3);
});

test('纯日期正片保留片源序号，筛选与全部连播只跳转到下一条正片', () => {
  const labels = ['第20261010期', '第20261010期纯享', '第20261010期捣蛋',
    '第20261011期', '第20261011期纯享', '第20261012期加更', '第20261013期（下）'];
  const items = varietyRows({ episodes: labels, episodes_titles: labels });
  const onChange = jest.fn();
  render(<EpisodeSelector value={1} totalEpisodes={labels.length} episodes_titles={labels}
    variety={items} varietyGroup='正片' onVarietyGroup={jest.fn()} onChange={onChange} />);
  expect(screen.getAllByTitle(/2026/).map(el => el.title)).toEqual([labels[0], labels[3], labels[6]]);
  fireEvent.click(screen.getByTitle(labels[3]));
  expect(onChange).toHaveBeenCalledWith(3);
  expect(stepEpisode(items, 0, 1, '全部')).toBe(3);
  expect(stepEpisode(items, 3, -1, '正片')).toBe(0);
  expect(stepEpisode(items, 0, 1, '正片', t => t === labels[3])).toBe(6);
  expect(stepEpisode(items, 6, 1, '全部')).toBe(-1);
});

test('剧集仍可用 TMDB 或弹幕列表名与原分页', () => {
  render(<EpisodeSelector {...props} />);
  expect(screen.getByText(/森林大冒险/)).toBeInTheDocument();
  expect(screen.getByText('51-55')).toBeInTheDocument();
});
