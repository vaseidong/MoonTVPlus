// @author yangxingdong
import React from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import UnderLibrary from '@/app/under/UnderLibrary';
import {
  deleteFavorite,
  deleteFavorites,
  deletePlayRecords,
  fetchWithAuth,
  getAllPlayRecords,
  saveFavorite,
} from '@/lib/db.client';

const mockEvents = {};

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: mockPush }),
}));
jest.mock('@/components/PageLayout', () => ({ children, headerAction }) => (
  <>
    <header>{headerAction}</header>
    {children}
  </>
));
jest.mock('@/lib/utils', () => ({
  processImageUrl: (x) => x,
  ensureBangumiImagePrimaryProbed: async () => true,
  tryApplyDoubanImageFallback: () => false,
  tryApplyBangumiImageFallback: () => false,
  clearBangumiImageFallbackCacheIfFailed: () => false,
}));
jest.mock('@/lib/auth', () => ({
  getAuthInfoFromBrowserCookie: () => ({ username: 'test' }),
}));
jest.mock('@/lib/db.client', () => ({
  fetchWithAuth: jest.fn(),
  getAllPlayRecords: jest.fn(async () => ({
    'a+10': {
      title: '续播测试',
      cover: '/history.jpg',
      index: 2,
      total_episodes: 3,
      play_time: 6,
      total_time: 10,
    },
    'normal+11': { title: '普通记录' },
  })),
  getAllFavorites: async () => ({
    'a+100': { title: '收藏测试', cover: '/test.jpg' },
  }),
  subscribeToDataUpdates: (event, cb) => {
    mockEvents[event] = cb;
    return () => delete mockEvents[event];
  },
  saveFavorite: jest.fn().mockResolvedValue(undefined),
  deleteFavorite: jest.fn().mockResolvedValue(undefined),
  deleteFavorites: jest.fn().mockResolvedValue(undefined),
  deletePlayRecords: jest.fn().mockResolvedValue(undefined),
}));

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  window.history.replaceState(null, '', '/under');
  window.scrollTo = jest.fn();
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  fetchWithAuth.mockImplementation(async (url, opts) => {
    const body = JSON.parse(opts.body);
    if (body.mode === 'preferences') return {
      ok: true, json: async () => ({ hidden: ['remote'], categories: {'a+10':'test'} })
    };
    const film = {
      id: '1',
      title: 'ABC-123 示例',
      source_name: '甲',
      source: 'a',
      category: 'test',
      updated: Date.now(),
    };
    const films =
      body.mode === 'random'
        ? [{ ...film, id: '22', title: '抽取测试' }]
        : body.mode === 'search'
        ? [film, { ...film, source: 'b', source_name: '乙' }]
        : Array.from({ length: 24 }, (_, i) => ({
            ...film,
            id: String(i + 101),
            category: i % 2 ? 'test' : 'other',
            title: `推荐示例 ${i + 1}`,
          }));
    return {
      ok: true,
      json: async () => ({ keys: ['a', 'b'], films, failed: 0 }),
    };
  });
});

test('matched charts use draggable rows and open a specific source, not title search',async()=>{
  const request=fetchWithAuth.getMockImplementation();
  fetchWithAuth.mockImplementation(async (url,opts)=>{
    const item={title:'XYZ-001 正片',source:'a',id:'7',category:'',cover:'poster.jpg'};
    if(JSON.parse(opts.body).mode==='charts')return {ok:true,json:async()=>({popular:[[item,{...item,source:'b',id:'8'}]],recent:[[{...item,id:'9',title:'XYZ-002 正片'}]]})};
    return request(url,opts);
  });
  const first=render(<UnderLibrary/>);
  await screen.findByText('抽取测试');
  expect(screen.getAllByRole('heading').map(n=>n.textContent).slice(0,4)).toEqual(['继续观看','人气精选','近期热门','为你推荐']);
  const btn=screen.getByText('人气精选').closest('section').querySelector('.um-row .um-cover');
  fireEvent.click(btn);
  const params=new URL(mockPush.mock.calls[0][0],'https://site.invalid').searchParams;
  expect(Object.fromEntries(params)).toMatchObject({source:'a',id:'7',special:'1',chart:'XYZ-001'});
  first.unmount();
  render(<UnderLibrary/>);
  await screen.findByText('近期热门');
});
test('imports account preferences without uploading search terms', async () => {
  const key = 'under:v1:test';
  localStorage.setItem(key, JSON.stringify({ history: ['private'] }));
  render(<UnderLibrary />);
  await screen.findByText('抽取测试');
  expect(JSON.parse(localStorage.getItem(key))).toMatchObject({history:['private'],hidden:['remote'],categories:{'a+10':'test'}});
  expect(JSON.stringify(fetchWithAuth.mock.calls)).not.toContain('private');
});

test.each(['为你推荐', '随机探索', '最近更新'])(
  '%s keeps its batch when returning from playback',
  async (name) => {
    const first = render(<UnderLibrary />);
    await screen.findByText('抽取测试');
    const section = () => screen.getByText(name).closest('section');
    const titles = () =>
      Array.from(
        section().querySelectorAll('.um-title'),
        (el) => el.textContent
      );
    const before = titles();
    fireEvent.click(section().querySelector('.um-cover'));
    const params = new URL(mockPush.mock.calls[0][0], 'https://example.org')
      .searchParams;
    const record = {
      title: before[0],
      index: 1,
      total_episodes: 1,
      play_time: 20,
      total_time: 100,
    };
    const records = { ['a+' + params.get('id')]: record };
    first.unmount();
    getAllPlayRecords.mockResolvedValueOnce(records);
    render(<UnderLibrary />);
    const resume = (await screen.findByText('继续观看')).closest('section');
    expect(within(resume).getByText(before[0])).toBeTruthy();
    expect(titles()).toEqual(before);
    act(() =>
      mockEvents.playRecordsUpdated({
        ...records,
        'a+22': { ...record, title: '抽取测试' },
      })
    );
    expect(titles()).toEqual(before);
  }
);

test.each(['为你推荐', '随机探索', '最近更新'])(
  '%s keeps cards in place on favorite updates',
  async (name) => {
    render(<UnderLibrary />);
    await screen.findByText('抽取测试');
    const shelf = within(screen.getByText(name).closest('section'));
    const titles = () =>
      shelf
        .queryAllByRole('article')
        .map((el) => el.querySelector('.um-title').textContent);
    const before = titles();
    fireEvent.click(shelf.getAllByLabelText('收藏')[0]);
    const [source, id, data] = saveFavorite.mock.calls[0];
    act(() => mockEvents.favoritesUpdated({ [`${source}+${id}`]: data }));
    expect(titles()).toEqual(before);
    fireEvent.click(shelf.getByLabelText('取消收藏'));
    expect(deleteFavorite).toHaveBeenCalledWith(source, id);
    act(() => mockEvents.favoritesUpdated({}));
    expect(titles()).toEqual(before);
  }
);

test('live progress does not reshuffle recommendations', async () => {
  render(<UnderLibrary />);
  await screen.findByText('抽取测试');
  const shelf = screen.getByText('为你推荐').closest('section');
  const titles = () =>
    Array.from(shelf.querySelectorAll('.um-title'), (el) => el.textContent);
  const before = titles();
  fireEvent.click(shelf.querySelector('.um-star'));
  const [source, id, { title }] = saveFavorite.mock.calls[0];
  act(() =>
    mockEvents.playRecordsUpdated({
      [`${source}+${id}`]: {
        title,
        play_time: 2,
        total_time: 50,
        index: 1,
        total_episodes: 1,
      },
    })
  );
  expect(titles()).toEqual(before);
});

test('zoom shortcuts are blocked only while the library is mounted', async () => {
  const { unmount } = render(<UnderLibrary />);
  await screen.findByText('抽取测试');
  const zoom = () => fireEvent.wheel(document, { ctrlKey: true, deltaY: 1 });
  expect(zoom()).toBe(false);
  expect(fireEvent.wheel(document, { deltaY: 1 })).toBe(true);
  expect(fireEvent.keyDown(document, { key: '+', ctrlKey: true })).toBe(false);
  expect(fireEvent.keyDown(document, { key: 'v', ctrlKey: true })).toBe(true);
  unmount();
  expect(zoom()).toBe(true);
});

test('poster menus are blocked without disabling input or resume actions', async () => {
  const { container } = render(<UnderLibrary />);
  await screen.findByText('抽取测试');
  fireEvent.click(screen.getByLabelText('我的收藏'));
  const poster = screen.getByRole('dialog').querySelector('img');
  expect(fireEvent.contextMenu(poster)).toBe(false);
  fireEvent.click(screen.getByLabelText('关闭'));
  for (const el of container.querySelectorAll(
    '.um-card:not(.um-resume) .um-cover'
  )) {
    expect(fireEvent.contextMenu(el)).toBe(false);
  }
  expect(screen.queryByText('删除记录')).toBeNull();
  expect(fireEvent.contextMenu(screen.getByLabelText('搜索专区'))).toBe(true);
  fireEvent.click(screen.getByText('全部记录与管理'));
  expect(
    fireEvent.contextMenu(screen.getByRole('dialog').querySelector('img'))
  ).toBe(false);
  fireEvent.click(screen.getByLabelText('关闭'));
  expect(fireEvent.contextMenu(screen.getByLabelText('播放 续播测试'))).toBe(
    false
  );
  expect(await screen.findByText('删除记录')).toBeTruthy();
  expect(mockPush).not.toHaveBeenCalled();
});

test('history and favorites share the same fixed controls outside the list', async () => {
  render(<UnderLibrary />);
  await screen.findByText('抽取测试');
  for (const [name, open] of [
    ['观看记录', screen.getByText('全部记录与管理')],
    ['我的收藏', screen.getByLabelText('我的收藏')],
  ]) {
    fireEvent.click(open);
    const dialog = screen.getByRole('dialog', { name });
    expect(dialog.classList.contains('um-manage-dialog')).toBe(true);
    const list = dialog.querySelector('.um-managed');
    const close = within(dialog).getByLabelText('关闭');
    expect(list.contains(close)).toBe(false);
    expect(list.contains(within(dialog).getByLabelText('搜索' + name))).toBe(false);
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    fireEvent.click(within(dialog).getByText('管理'));
    expect(list.contains(within(dialog).getByText('全选'))).toBe(false);
    expect(within(dialog).getAllByRole('checkbox').length).toBeGreaterThan(0);
    fireEvent.click(close);
  }
});

test('deleting one recent search keeps the other terms without running a search', async () => {
  const key = 'under:v1:test';
  localStorage.setItem(key, JSON.stringify({ history: ['甲', '乙', '丙'] }));
  render(<UnderLibrary />);
  await screen.findByText('抽取测试');
  const input = screen.getByLabelText('搜索专区');
  act(() => input.focus());
  const form = within(screen.getByRole('search'));
  const remove = form.queryByLabelText('删除搜索记录：乙');
  expect(remove).toBeTruthy();
  act(() => remove.focus());
  fireEvent.click(remove);
  expect(form.queryByText('乙')).toBeNull();
  expect(form.getByText('甲')).toBeTruthy();
  expect(document.activeElement).toBe(input);
  expect(input.value).toBe('');
  expect(JSON.parse(localStorage.getItem(key)).history).toEqual(['甲', '丙']);
  expect(fetchWithAuth.mock.calls.some(([, opts]) => JSON.parse(opts.body).mode === 'search')).toBe(false);
  fireEvent.click(form.getByText('清空'));
  expect(JSON.parse(localStorage.getItem(key)).history).toEqual([]);
});

test('saved films are only listed in the header dialog', async () => {
  render(<UnderLibrary />);
  await screen.findByText('抽取测试');
  expect(screen.queryByRole('heading', { name: '我的收藏' })).toBeNull();
  expect(screen.queryByText('全部收藏与管理')).toBeNull();
  expect(screen.queryByText('收藏测试')).toBeNull();
  fireEvent.click(within(screen.getByRole('banner')).getByLabelText('我的收藏'));
  const dialog = screen.getByRole('dialog', { name: '我的收藏' });
  const list = dialog.querySelector('.um-managed');
  expect(within(list).getByText('收藏测试')).toBeTruthy();
  expect(list.contains(within(dialog).getByLabelText('关闭'))).toBe(false);
  expect(list.contains(within(dialog).getByLabelText('搜索我的收藏'))).toBe(false);
  expect(within(dialog).queryByRole('checkbox')).toBeNull();
  expect(list.contains(within(dialog).getByText('管理'))).toBe(false);
  fireEvent.click(within(dialog).getByLabelText('关闭'));
  expect(screen.queryByText('收藏测试')).toBeNull();
});

test(
  'resume: mouse drag scrolls without playing, small movements still click',
  async () => {
    render(<UnderLibrary />);
    await screen.findByText('抽取测试');
    const cover = screen.getByLabelText('播放 续播测试');
    const row = cover.closest('.um-row');
    Object.defineProperties(row, {
      clientWidth: { value: 600 },
      scrollWidth: { value: 1200 },
    });
    row.setPointerCapture = jest.fn();
    // jsdom 没有 PointerEvent，用鼠标事件补齐指针字段。
    const pointer = (type, clientX, pointerType = 'mouse') => {
      const event = new MouseEvent(type, { bubbles: true, clientX });
      fireEvent(cover, Object.assign(event, { pointerId: 1, pointerType }));
    };
    pointer('pointerdown', 180);
    pointer('pointermove', 80);
    pointer('pointerup', 80);
    fireEvent.click(cover, { detail: 1 });
    expect(row.scrollLeft).toBe(100);
    expect(mockPush).not.toHaveBeenCalled();

    pointer('pointerdown', 80, 'touch');
    pointer('pointermove', 10, 'touch');
    pointer('pointerup', 10, 'touch');
    pointer('pointerdown', 80);
    pointer('pointermove', 82);
    pointer('pointerup', 82);
    fireEvent.click(cover, { detail: 1 });
    expect(row.scrollLeft).toBe(100);
    expect(mockPush).toHaveBeenCalledTimes(1);
  }
);

test('resume long press opens actions without playing, swipe cancels', async () => {
  render(<UnderLibrary />);
  await screen.findByText('抽取测试');
  const cover = screen.getByLabelText('播放 续播测试');
  const start = () =>
    fireEvent.touchStart(cover, { touches: [{ clientX: 90, clientY: 40 }] });
  jest.useFakeTimers();
  try {
    start();
    fireEvent.touchMove(cover, { touches: [{ clientX: 25, clientY: 40 }] });
    act(() => jest.advanceTimersByTime(550));
    fireEvent.touchEnd(cover);
    expect(screen.queryByText('删除记录')).toBeNull();
    const hold = () => {
      start();
      act(() => jest.advanceTimersByTime(510));
      fireEvent.touchEnd(cover);
      fireEvent.click(cover);
    };
    hold();
    expect(screen.queryByText('添加收藏')).toBeTruthy();
    fireEvent.click(screen.getByText('添加收藏'));
    expect(saveFavorite).toHaveBeenCalledWith('a', '10', expect.anything());
    act(() =>
      mockEvents.favoritesUpdated({ 'a+10': saveFavorite.mock.calls[0][2] })
    );
    hold();
    fireEvent.click(screen.getByText('取消收藏'));
    expect(deleteFavorite).toHaveBeenCalledWith('a', '10');
    hold();
    fireEvent.click(screen.getByText('删除记录'));
    expect(deletePlayRecords).toHaveBeenCalledWith(['a+10']);
    expect(mockPush).not.toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

test('latest replaces twelve cards instead of appending', async () => {
  render(<UnderLibrary />);
  await screen.findByText('抽取测试');
  const latest = within(screen.getByText('最近更新').closest('section'));
  const next = latest.queryByText('换一批');
  expect(next).toBeTruthy();
  fireEvent.click(next);
  expect(latest.queryByText('推荐示例 1')).toBeNull();
  expect(latest.getByText('推荐示例 13')).toBeTruthy();
  expect(latest.getAllByRole('article')).toHaveLength(12);
  fireEvent.click(next);
  expect(await latest.findByText('推荐示例 1')).toBeTruthy();
});

test('single page: scoped data, header favorites, search, source picker and resume', async () => {
  render(<UnderLibrary />);
  await screen.findByText('续播测试');
  await screen.findByText('抽取测试');
  expect(screen.queryByText('普通记录')).toBeNull();
  expect(screen.queryByLabelText('隐藏内容')).toBeNull();
  expect(screen.queryByText('月之暗面')).toBeNull();
  fireEvent.click(screen.getByText('全部记录与管理'));
  const history = screen.getByRole('dialog');
  expect(history.querySelector('img')?.getAttribute('src')).toBe(
    '/history.jpg'
  );
  expect(history.textContent).toContain('续播测试');
  fireEvent.click(screen.getByLabelText('关闭'));
  const shortcut = screen.getByLabelText('我的收藏');
  expect(shortcut.closest('header')).toBeTruthy();
  fireEvent.click(shortcut);
  const filter = screen.getByLabelText('搜索我的收藏');
  const dialog = screen.getByRole('dialog');
  expect(dialog.querySelector('img')?.getAttribute('src')).toBe('/test.jpg');
  expect(dialog.textContent).toContain('收藏测试');
  expect(screen.queryByLabelText('选择 收藏测试')).toBeNull();
  fireEvent.click(within(dialog).getByText('管理'));
  fireEvent.click(screen.getByLabelText('选择 收藏测试'));
  expect(screen.getByText('移除 1')).toBeTruthy();
  fireEvent.change(filter, { target: { value: '未匹配' } });
  expect(dialog.querySelector('img')).toBeNull();
  expect(screen.getByText('没有匹配结果')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('关闭'));
  fireEvent.change(screen.getByLabelText('搜索专区'), {
    target: { value: 'abc123' },
  });
  fireEvent.submit(screen.getByRole('search'));
  const picker = await screen.findByText('2 个片源');
  expect(picker.closest('.um-results')).toBeTruthy();
  fireEvent.click(picker);
  expect(screen.getByText('乙')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('关闭'));
  fireEvent.click(screen.getByLabelText('收藏'));
  expect(saveFavorite).toHaveBeenCalledWith(
    'a',
    '1',
    expect.objectContaining({ title: 'ABC-123 示例' })
  );
  fireEvent.click(screen.getByText('返回片库'));
  fireEvent.click(screen.getByText('续播测试'));
  await waitFor(() =>
    expect(mockPush).toHaveBeenCalledWith(
      expect.stringMatching(/special=1&source=a&id=10&.*episode=2/)
    )
  );
  expect(fetchWithAuth.mock.calls.every(([url]) => url === '/api/under')).toBe(
    true
  );
});

test('search dropdown hides clear button when empty and supports / shortcut and keyboard arrows', async () => {
  render(<UnderLibrary />);
  await screen.findByText('抽取测试');
  const input = screen.getByLabelText('搜索专区');
  fireEvent.keyDown(window, { key: '/' });
  expect(document.activeElement).toBe(input);
  const form = within(screen.getByRole('search'));
  expect(form.getByText('暂无搜索记录')).toBeTruthy();
  expect(form.queryByText('清空')).toBeNull();

  localStorage.setItem(
    'under:v1:test',
    JSON.stringify({ history: ['SONE-100', 'IPZZ-200'] })
  );
  fireEvent.blur(input);
  const rerendered = render(<UnderLibrary />);
  await rerendered.findByText('抽取测试');
  const input2 = rerendered.getAllByLabelText('搜索专区')[1];
  act(() => input2.focus());
  fireEvent.keyDown(input2, { key: 'ArrowDown' });
  fireEvent.keyDown(input2, { key: 'Enter' });
  await waitFor(() =>
    expect(window.location.search).toContain('q=SONE-100')
  );
});

test('clicking outside focused search dismisses dropdown without playing underlying cards and syncs visualViewport offset', async () => {
  const listeners = {};
  const mockVV = {
    offsetTop: 105,
    height: 480,
    addEventListener: jest.fn((ev, cb) => {
      listeners[ev] = cb;
    }),
    removeEventListener: jest.fn((ev) => {
      delete listeners[ev];
    }),
  };
  const originalVV = window.visualViewport;
  Object.defineProperty(window, 'visualViewport', {
    value: mockVV,
    configurable: true,
  });
  try {
    const { container } = render(<UnderLibrary />);
    await screen.findByText('抽取测试');

    expect(document.documentElement.classList.contains('um-vv-shifted')).toBe(
      true
    );
    expect(
      document.documentElement.style.getPropertyValue('--um-vv-top')
    ).toBe('105px');

    const input = screen.getByLabelText('搜索专区');
    act(() => input.focus());
    expect(screen.getByText('暂无搜索记录')).toBeTruthy();

    // 点击遮罩层：收起搜索下拉，不误播卡片
    const backdrop = container.querySelector('.um-search-backdrop');
    expect(backdrop).toBeTruthy();
    fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);
    expect(screen.queryByText('暂无搜索记录')).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();

    // 模拟移动浏览器提前 blur 导致遮罩已卸载后，紧随其后的穿透点击落在卡片上也被拦截
    act(() => input.focus());
    const backdrop2 = container.querySelector('.um-search-backdrop');
    fireEvent.touchStart(backdrop2);
    fireEvent.blur(input);
    const resumeCover = screen.getByLabelText('播放 续播测试');
    fireEvent.click(resumeCover);
    expect(mockPush).not.toHaveBeenCalled();

    // 再次正常点击卡片即可播放
    fireEvent.click(resumeCover);
    expect(mockPush).toHaveBeenCalledTimes(1);
  } finally {
    Object.defineProperty(window, 'visualViewport', {
      value: originalVV,
      configurable: true,
    });
  }
});

test('search syncs URL query and browser popstate returns to library home', async () => {
  render(<UnderLibrary />);
  await screen.findByText('抽取测试');
  fireEvent.change(screen.getByLabelText('搜索专区'), {
    target: { value: 'abc123' },
  });
  fireEvent.submit(screen.getByRole('search'));
  await screen.findByText('2 个片源');
  expect(window.location.search).toBe('?q=abc123');

  window.history.replaceState(null, '', '/under');
  act(() => {
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await screen.findByText('为你推荐');
  expect(screen.queryByText('返回片库')).toBeNull();
});

test('source picker uses compact dialog and management removal uses inline confirmation instead of window.confirm', async () => {
  const confirmSpy = jest.spyOn(window, 'confirm').mockImplementation(() => true);
  try {
    render(<UnderLibrary />);
    await screen.findByText('抽取测试');

    // 顶栏收藏徽标 + 默认无复选框（点管理后开启多选，点完成退出）+ 内联确认删除
    const favBtn = within(screen.getByRole('banner')).getByLabelText('我的收藏');
    expect(favBtn.textContent).toContain('1');
    fireEvent.click(favBtn);
    const manageDialog = screen.getByRole('dialog', { name: '我的收藏' });
    expect(within(manageDialog).queryByRole('checkbox')).toBeNull();
    fireEvent.click(within(manageDialog).getByText('管理'));
    expect(within(manageDialog).getByLabelText('选择 收藏测试')).toBeTruthy();
    fireEvent.click(within(manageDialog).getByText('收藏测试'));
    expect(mockPush).not.toHaveBeenCalled();
    fireEvent.click(within(manageDialog).getByText('完成'));
    expect(within(manageDialog).queryByRole('checkbox')).toBeNull();
    fireEvent.click(within(manageDialog).getByText('管理'));
    fireEvent.click(within(manageDialog).getByText('收藏测试'));
    fireEvent.click(within(manageDialog).getByText('移除 1'));
    expect(confirmSpy).not.toHaveBeenCalled();
    const confirmBar = within(manageDialog).getByRole('alertdialog', {
      name: '确认移除',
    });
    fireEvent.click(within(confirmBar).getByText('确认移除'));
    await waitFor(() => {
      expect(deleteFavorites).toHaveBeenCalledWith(['a+100']);
      expect(within(manageDialog).queryByRole('checkbox')).toBeNull();
    });
    fireEvent.click(within(manageDialog).getByText('收藏测试'));
    expect(mockPush).toHaveBeenCalledWith(
      expect.stringMatching(/special=1&source=a&id=100/)
    );

    // 搜索结果筛选与紧凑片源选择器
    fireEvent.change(screen.getByLabelText('搜索专区'), {
      target: { value: 'abc123' },
    });
    fireEvent.submit(screen.getByRole('search'));
    const pickerBtn = await screen.findByText('2 个片源');
    expect(screen.getByText('乙 (1)')).toBeTruthy();
    fireEvent.click(pickerBtn);
    const sourceDialog = screen.getByRole('dialog', { name: '选择片源' });
    expect(sourceDialog.classList.contains('um-source-dialog')).toBe(true);
    expect(within(sourceDialog).getByText('乙')).toBeTruthy();
  } finally {
    confirmSpy.mockRestore();
  }
});

test('scrollable desktop row exposes step buttons and non-resume card context menu opens quick actions without delete record', async () => {
  render(<UnderLibrary />);
  await screen.findByText('抽取测试');
  const cover = screen.getByLabelText('播放 续播测试');
  const row = cover.closest('.um-row');
  Object.defineProperties(row, {
    clientWidth: { value: 600, configurable: true },
    scrollWidth: { value: 1400, configurable: true },
  });
  fireEvent.scroll(row);
  const nextBtn = screen.getByLabelText('向右滚动');
  fireEvent.click(nextBtn);
  expect(row.scrollLeft).toBeGreaterThan(0);

  const pickCover = screen
    .getByText('为你推荐')
    .closest('section')
    .querySelector('.um-cover');
  expect(fireEvent.contextMenu(pickCover)).toBe(false);
  expect(await screen.findByText('立即播放')).toBeTruthy();
  expect(screen.queryByText('删除记录')).toBeNull();

  // 从续播卡快捷菜单点击「查看封面」与点击缩略图均可打开全屏封面查看器
  fireEvent.click(screen.getByText('立即播放'));
  mockPush.mockClear();
  expect(fireEvent.contextMenu(cover)).toBe(false);
  fireEvent.click(await screen.findByText('查看封面'));
  let viewer = await screen.findByRole('dialog', { name: '续播测试' });
  expect(viewer.querySelector('img')?.getAttribute('src')).toBe('/history.jpg');
  expect(mockPush).not.toHaveBeenCalled();
  fireEvent.click(within(viewer).getByLabelText('关闭'));

  expect(fireEvent.contextMenu(cover)).toBe(false);
  fireEvent.click(await screen.findByLabelText('查看封面大图'));
  viewer = await screen.findByRole('dialog', { name: '续播测试' });
  expect(viewer.querySelector('img')?.getAttribute('src')).toBe('/history.jpg');
  expect(mockPush).not.toHaveBeenCalled();

  // 双指捏合放大到 200%，松手不误关闭，点击还原可回到 100%
  fireEvent.touchStart(viewer, {
    touches: [
      { clientX: 100, clientY: 200 },
      { clientX: 200, clientY: 200 },
    ],
  });
  fireEvent.touchMove(viewer, {
    touches: [
      { clientX: 50, clientY: 200 },
      { clientX: 250, clientY: 200 },
    ],
  });
  fireEvent.touchEnd(viewer, { touches: [] });
  expect(within(viewer).getByLabelText('还原缩放').textContent).toContain('200%');
  fireEvent.click(viewer);
  expect(screen.getByRole('dialog', { name: '续播测试' })).toBeTruthy();
  fireEvent.click(within(viewer).getByLabelText('还原缩放'));
  expect(within(viewer).getByLabelText('还原缩放').textContent).toContain('100%');

  // 双击图片可快速放大与还原
  const img = viewer.querySelector('img');
  fireEvent.doubleClick(img, { clientX: 160, clientY: 160 });
  expect(within(viewer).getByLabelText('还原缩放').textContent).toContain('250%');
  fireEvent.doubleClick(img, { clientX: 160, clientY: 160 });
  expect(within(viewer).getByLabelText('还原缩放').textContent).toContain('100%');
});
