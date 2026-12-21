// @author yangxingdong
'use client';
import {
  Clock3,
  Copy,
  Dice5,
  Heart,
  Play,
  RefreshCw,
  Search,
  Shuffle,
  ThumbsDown,
  Trash2,
  X,
} from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ReactNode, useEffect, useRef, useState } from 'react';

import './under.css';

import {
  deleteFavorite,
  deleteFavorites,
  deletePlayRecords,
  saveFavorite,
} from '@/lib/db.client';
import {
  code,
  compact,
  Film,
  finished,
  identity,
  keyOf,
  progress,
} from '@/lib/under';
import { processImageUrl } from '@/lib/utils';
import { useLongPress } from '@/hooks/useLongPress';

import MobileActionSheet from '@/components/MobileActionSheet';
import PageLayout from '@/components/PageLayout';

import { useLibrary } from './useLibrary';

function when(t: number) {
  const min = Math.floor((Date.now() - t) / 60000);
  return min < 0 || min >= 2880
    ? new Date(t).toLocaleDateString('zh-CN')
    : min < 1
    ? '刚刚'
    : min < 60
    ? min + ' 分钟前'
    : min < 1440
    ? Math.floor(min / 60) + ' 小时前'
    : '昨天';
}
function Poster({ film }: { film: Film }) {
  return (
    <>
      <Play size={22} aria-hidden='true' />
      {film.cover && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={film.cover}
          loading='lazy'
          decoding='async'
          draggable={false}
          referrerPolicy='no-referrer'
          src={processImageUrl(film.cover)}
          alt=''
          onError={(e) => {
            e.currentTarget.hidden = true;
          }}
        />
      )}
    </>
  );
}

function LibraryCard({
  children,
  onHold,
}: {
  children: ReactNode;
  onHold?: () => void;
}) {
  const held = useRef(false);
  const press = useLongPress({
    onLongPress: () => {
      held.current = true;
      onHold?.();
    },
  });
  if (!onHold) return <article className='um-card'>{children}</article>;
  return (
    <article
      className='um-card um-resume'
      {...press}
      onTouchStart={(e) => {
        held.current = false;
        if (e.touches.length === 1) press.onTouchStart(e);
        else press.onTouchEnd(e);
      }}
      onTouchCancel={press.onTouchEnd}
      onClickCapture={(e) => {
        if (!held.current) return;
        held.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
      onContextMenu={(e) => {
        if ((e.target as HTMLElement).closest('[data-button]')) return;
        e.preventDefault();
        if (!held.current) onHold();
      }}
    >
      {children}
    </article>
  );
}

function LibraryRow({ children }: { children: ReactNode }) {
  const start = useRef<{ id: number; x: number; left: number } | null>(null);
  const dragged = useRef(false);

  function endDrag(e: React.PointerEvent<HTMLDivElement>) {
    if (start.current?.id !== e.pointerId) return;
    start.current = null;
    delete e.currentTarget.dataset.dragging;
  }

  return (
    <div
      className='um-row'
      onPointerDown={(e) => {
        dragged.current = false;
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        const row = e.currentTarget;
        if (row.scrollWidth <= row.clientWidth) return;
        start.current = { id: e.pointerId, x: e.clientX, left: row.scrollLeft };
      }}
      onPointerMove={(e) => {
        const origin = start.current;
        if (!origin || origin.id !== e.pointerId) return;
        const dx = e.clientX - origin.x;
        const row = e.currentTarget;
        // 超过阈值再捕获指针，避免普通点击被重定向到容器。
        if (!dragged.current) {
          if (Math.abs(dx) < 6) return;
          row.setPointerCapture(e.pointerId);
          row.dataset.dragging = 'true';
          dragged.current = true;
        }
        row.scrollLeft = origin.left - dx;
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onPointerLeave={endDrag}
      onClickCapture={(e) => {
        if (!dragged.current || e.detail === 0) return;
        dragged.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {children}
    </div>
  );
}

function Shelf({
  name,
  action,
  children,
}: {
  name: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <div className='um-heading'>
        <h2>{name}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
function Empty({
  busy,
  text = '暂时没有内容',
}: {
  busy: boolean;
  text?: string;
}) {
  return busy ? (
    <div className='um-grid' aria-label='正在加载'>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className='um-placeholder' />
      ))}
    </div>
  ) : (
    <p className='um-note'>{text}</p>
  );
}

export default function UnderLibrary() {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('um-active');
    const preventZoom = (e: Event) => e.preventDefault();
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) e.preventDefault();
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && ['+', '=', '-', '_', '0'].includes(e.key)) {
        e.preventDefault();
      }
    };
    document.addEventListener('wheel', onWheel, { passive: false });
    document.addEventListener('keydown', onKey);
    document.addEventListener('gesturestart', preventZoom, { passive: false });
    return () => {
      root.classList.remove('um-active');
      document.removeEventListener('wheel', onWheel);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('gesturestart', preventZoom);
    };
  }, []);

  const router = useRouter(),
    params = useSearchParams();
  const lib = useLibrary(params.get('q') || '');
  const {
    view: { q, round, limit },
    prefs,
    change,
    watched,
    saved,
    loading,
    searching,
    records,
    stars,
  } = lib;
  const [quick, setQuick] = useState<Film | null>(null);
  const removeRecord = (f: Film) =>
    deletePlayRecords([keyOf(f)]).catch(() => say('移除失败'));
  const [input, setInput] = useState(''),
    [focus, setFocus] = useState(false);
  const [panel, setPanel] = useState(''),
    [filter, setFilter] = useState(''),
    [selection, select] = useState<string[]>([]),
    [sources, setSources] = useState<Film[]>([]);
  const [message, say] = useState(''),
    [count, setCount] = useState(36);
  const searchInput = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null),
    trigger = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setInput(q);
    setCount(36);
  }, [q]);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => say(''), 2000);
    return () => clearTimeout(t);
  }, [message]);
  useEffect(() => {
    if (q || lib.failure || !trigger.current || loading) return;
    if (!('IntersectionObserver' in window)) {
      lib.activate();
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          lib.activate();
          io.disconnect();
        }
      },
      { rootMargin: '350px' }
    );
    io.observe(trigger.current);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, loading, lib.failure]);
  function open(name: string, films: Film[] = []) {
    setSources(films);
    setPanel(name);
    select([]);
    setFilter('');
    dialog.current?.showModal();
  }
  function close() {
    dialog.current?.close();
    setPanel('');
  }
  function search(term: string) {
    close();
    setInput(term);
    setFocus(false);
    lib.search(term);
  }
  function play(f: Film) {
    const args = new URLSearchParams({
      special: '1',
      source: f.source,
      id: f.id,
      title: f.title,
    });
    const chart = lib.view.charts;
    if (chart && [...chart.popular, ...chart.recent].some((g) => g.includes(f)))
      args.set('chart', code(f.title));
    if (f.year && f.year !== 'unknown') args.set('year', f.year);
    const record = records[keyOf(f)];
    if (record?.index) args.set('episode', String(record.index));
    lib.save(f);
    close();
    router.push('/play?' + args);
  }
  async function favorite(f: Film) {
    try {
      if (stars[keyOf(f)]) await deleteFavorite(f.source, f.id);
      else {
        lib.remember(f);
        await saveFavorite(f.source, f.id, {
          title: f.title,
          source_name: f.source_name,
          cover: f.cover,
          year: f.year,
          total_episodes: f.total_episodes,
          search_title: f.title,
          save_time: Date.now(),
          origin: 'vod',
        });
      }
    } catch {
      say('收藏同步失败，请重试');
    }
  }
  async function remove() {
    if (
      !selection.length ||
      !confirm(`确定从${panel}移除选中的 ${selection.length} 项？`)
    )
      return;
    try {
      await (panel === '我的收藏' ? deleteFavorites : deletePlayRecords)(
        selection
      );
      select([]);
    } catch {
      say('移除失败，请重试');
    }
  }
  function card(list: Film[], kind = '') {
    const f = list.find((x) => records[keyOf(x)]) || list[0];
    const fav = list.find((x) => stars[keyOf(x)]),
      id = code(f.title),
      p = progress(f);
    return (
      <LibraryCard
        key={keyOf(f)}
        onHold={kind === 'resume' ? () => setQuick(f) : undefined}
      >
        <button
          className='um-cover'
          onClick={() => play(f)}
          aria-label={'播放 ' + f.title}
        >
          <Poster film={f} />
          {f.duration && <small>{f.duration}</small>}
          {kind === 'resume' && <i style={{ width: p + '%' }} />}
        </button>
        <button
          data-button
          className={'um-star' + (fav ? ' um-on' : '')}
          aria-label={fav ? '取消收藏' : '收藏'}
          aria-pressed={!!fav}
          onClick={() => favorite(fav || f)}
        >
          <Heart size={18} fill={fav ? 'currentColor' : 'none'} />
        </button>
        {list.length > 1 && (
          <button className='um-sources' onClick={() => open('选择片源', list)}>
            {list.length} 个片源
          </button>
        )}
        <button className='um-title' title={f.title} onClick={() => play(f)}>
          {f.title}
        </button>
        <div className='um-meta'>
          {id && (
            <>
              <button className='um-id' onClick={() => search(id)}>
                {id}
              </button>
              <button
                aria-label='复制番号'
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(id);
                    say('番号已复制');
                  } catch {
                    say('复制失败');
                  }
                }}
              >
                <Copy size={15} />
              </button>
            </>
          )}
          {kind === 'latest' && <time>{when(list[0].updated)}</time>}
          {kind === 'resume' && (
            <>
              <span>{p}%</span>
              <button
                className='um-end'
                data-button
                aria-label='移除播放记录'
                onClick={() => removeRecord(f)}
              >
                <X size={17} />
              </button>
            </>
          )}
          {kind === 'pick' && (
            <button
              className='um-end'
              aria-label='不感兴趣'
              title='不感兴趣'
              onClick={() => {
                change({
                  hidden: [identity(f), ...prefs.hidden].slice(0, 150),
                });
                say('已减少此类推荐');
              }}
            >
              <ThumbsDown size={16} />
            </button>
          )}
          {id && kind === 'hit' && (
            <button className='um-end' onClick={() => search(id.split('-')[0])}>
              同系列
            </button>
          )}
        </div>
      </LibraryCard>
    );
  }
  const resume = watched.filter((f) => !finished(f));
  const managed = (panel === '我的收藏' ? saved : watched).filter((f) =>
    compact(f.title).includes(compact(filter))
  );
  const suggestions =
    focus && input.trim()
      ? Array.from(
          new Set(
            [...saved, ...watched, ...lib.pool.map((x) => x[0])]
              .filter((f) => compact(f.title).includes(compact(input)))
              .map((f) => f.title)
          )
        ).slice(0, 5)
      : [];
  return (
    <PageLayout
      activePath='/under'
      headerAction={
        <button
          className='app-icon-button'
          onClick={() => open('我的收藏')}
          aria-label='我的收藏'
          aria-haspopup='dialog'
          title='我的收藏'
        >
          <Heart size={20} aria-hidden='true' />
        </button>
      }
    >
      <div
        className='um'
        onContextMenuCapture={(e) => {
          if ((e.target as Element).closest('.um-card, .um-item'))
            e.preventDefault();
        }}
      >
        <div className='um-bar'>
          <form
            role='search'
            onSubmit={(e) => {
              e.preventDefault();
              search(input.trim());
            }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false);
            }}
          >
            <Search size={19} />
            <input
              ref={searchInput}
              aria-label='搜索专区'
              placeholder='搜索影片、番号或关键词'
              maxLength={100}
              autoComplete='off'
              type='text'
              value={input}
              onFocus={() => setFocus(true)}
              onChange={(e) => {
                setInput(e.target.value);
                setFocus(true);
                if (!e.target.value && q) search('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setFocus(false);
              }}
            />
            {(q || input) && (
              <button
                type='button'
                aria-label='清空搜索'
                onClick={() => search('')}
              >
                <X size={18} />
              </button>
            )}
            <button type='submit'>搜索</button>
            {focus && (
              <div className='um-suggest'>
                {!input && (
                  <div className='um-heading'>
                    <strong>最近搜索</strong>
                    <button
                      type='button'
                      onClick={() => change({ history: [] })}
                    >
                      清空
                    </button>
                  </div>
                )}
                {(input ? suggestions : prefs.history.slice(0, 6)).map((t) => (
                  <div className='um-suggestion' key={t}>
                    <button type='button' onClick={() => search(t)}>
                      <Clock3 size={14} />
                      <span>{t}</span>
                    </button>
                    {!input && (
                      <button
                        type='button'
                        className='um-delete-search'
                        aria-label={'删除搜索记录：' + t}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          searchInput.current?.focus({ preventScroll: true });
                          change({ history: prefs.history.filter((x) => x !== t) });
                        }}
                      >
                        <X size={16} aria-hidden='true' />
                      </button>
                    )}
                  </div>
                ))}
                {!input && (
                  <label>
                    <input
                      type='checkbox'
                      checked={prefs.remember}
                      onChange={(e) => change({ remember: e.target.checked })}
                    />
                    在此设备记录专区搜索
                  </label>
                )}
                {input && !suggestions.length && <p>按回车搜索全部专区片源</p>}
              </div>
            )}
          </form>
        </div>
        {lib.failure ? (
          <p className='um-note'>
            {lib.failure} <button onClick={lib.retry}>重试</button>
          </p>
        ) : q ? (
          <Shelf
            name={`搜索结果 · ${lib.hits.length}`}
            action={<button onClick={() => search('')}>返回片库</button>}
          >
            {searching && <p role='status'>正在检索专区片源…</p>}
            {lib.partial && <p className='um-note'>部分片源未响应</p>}
            <div className='um-grid um-results' key={q}>
              {lib.hits.slice(0, count).map((g) => card(g, 'hit'))}
            </div>
            {!searching && !lib.hits.length && (
              <p className='um-note'>没有找到匹配内容，试试缩短关键词。</p>
            )}
            {lib.hits.length > count && (
              <button className='um-more' onClick={() => setCount(count + 36)}>
                加载更多
              </button>
            )}
          </Shelf>
        ) : (
          <>
            {watched.length > 0 && (
              <Shelf
                name='继续观看'
                action={
                  <button onClick={() => open('观看记录')}>
                    全部记录与管理
                  </button>
                }
              >
                {resume.length ? (
                  <LibraryRow>
                    {resume.slice(0, 24).map((f) => card([f], 'resume'))}
                  </LibraryRow>
                ) : (
                  <p className='um-note'>最近观看的内容已看完</p>
                )}
              </Shelf>
            )}
            {(['popular', 'recent'] as const).map((chart) => {
              const groups = lib.view.charts?.[chart]?.filter(
                (group) => !group.some((f) => prefs.hidden.includes(identity(f)))
              );
              if (!groups?.length) return null;
              return (
                <Shelf key={chart} name={chart === 'popular' ? '人气精选' : '近期热门'}>
                  <LibraryRow>{groups.map((g) => card(g, 'chart'))}</LibraryRow>
                </Shelf>
              );
            })}
            <Shelf
              name='为你推荐'
              action={
                <button onClick={lib.nextPicks}>
                  <RefreshCw size={16} />
                  换一批
                </button>
              }
            >
              {lib.recommended.length ? (
                <div className='um-grid' key={round}>
                  {lib.recommended.map((g) => card(g, 'pick'))}
                </div>
              ) : (
                <Empty busy={loading} text='暂无新推荐，试试随机探索' />
              )}
            </Shelf>
            <Shelf
              name='最近更新'
              action={
                <button disabled={loading} onClick={lib.nextLatest}>
                  <RefreshCw size={16} />
                  {loading ? '加载中…' : '换一批'}
                </button>
              }
            >
              {lib.fresh.length ? (
                <div
                  className='um-grid'
                  key={`${limit}-${keyOf(lib.fresh[0][0])}`}
                >
                  {lib.fresh.map((g) => card(g, 'latest'))}
                </div>
              ) : (
                <Empty busy={loading} text='暂未获取到更新' />
              )}
            </Shelf>
            <div ref={trigger} className='um-explore'>
              <Shelf
                name='随机探索'
                action={
                  <div className='um-actions'>
                    {lib.explore.length > 0 && (
                      <button
                        onClick={() =>
                          play(
                            lib.explore[
                              Math.floor(Math.random() * lib.explore.length)
                            ][0]
                          )
                        }
                      >
                        <Dice5 size={17} />
                        随便看一部
                      </button>
                    )}
                    <button disabled={lib.rolling} onClick={lib.reroll}>
                      <Shuffle size={17} />
                      {lib.rolling ? '探索中…' : '换一批'}
                    </button>
                  </div>
                }
              >
                {lib.explore.length ? (
                  <div className='um-grid' key={keyOf(lib.explore[0][0])}>
                    {lib.explore.map((g) => card(g))}
                  </div>
                ) : (
                  <Empty
                    busy={lib.rolling || loading}
                    text='这批没有新内容，换一批试试'
                  />
                )}
              </Shelf>
            </div>
          </>
        )}
        {quick && (
          <MobileActionSheet
            isOpen
            title={quick.title}
            description={`已观看 ${progress(quick)}%`}
            onClose={() => setQuick(null)}
            actions={[
              {
                id: 'favorite',
                label: stars[keyOf(quick)] ? '取消收藏' : '添加收藏',
                icon: (
                  <Heart
                    size={20}
                    fill={stars[keyOf(quick)] ? 'currentColor' : 'none'}
                  />
                ),
                onClick: () => favorite(quick),
              },
              {
                id: 'remove',
                label: '删除记录',
                color: 'danger',
                icon: <Trash2 size={20} />,
                onClick: () => removeRecord(quick),
              },
            ]}
          />
        )}
        <dialog
          ref={dialog}
          className={
            panel === '我的收藏' || panel === '观看记录'
              ? 'um-manage-dialog'
              : undefined
          }
          aria-label={panel}
          onCancel={close}
          onClick={(e) => {
            if (e.target === dialog.current) close();
          }}
        >
          {panel && (
            <div className='um-panel'>
              <div className='um-heading'>
                <h2>{panel}</h2>
                <button onClick={close} aria-label='关闭'>
                  <X size={20} />
                </button>
              </div>
              {panel === '选择片源' ? (
                sources.map((f) => (
                  <button key={keyOf(f)} onClick={() => play(f)}>
                    <Play size={16} />
                    {f.source_name}
                    {records[keyOf(f)] ? ' · 上次观看' : ''}
                  </button>
                ))
              ) : (
                <>
                  <input
                    type='text'
                    placeholder={'搜索' + panel}
                    aria-label={'搜索' + panel}
                    value={filter}
                    onChange={(e) => {
                      select([]);
                      setFilter(e.target.value);
                    }}
                  />
                  <div className='um-heading'>
                    <button
                      onClick={() =>
                        select(selection.length ? [] : managed.map(keyOf))
                      }
                    >
                      {selection.length ? '取消选择' : '全选'}
                    </button>
                    <button disabled={!selection.length} onClick={remove}>
                      <Trash2 size={16} />
                      移除 {selection.length || ''}
                    </button>
                  </div>
                  {!managed.length && (
                    <p className='um-note'>
                      {filter ? '没有匹配结果' : '暂无' + panel}
                    </p>
                  )}
                  <div className='um-managed'>
                    {managed.map((f) => (
                      <div className='um-item' key={keyOf(f)}>
                        <label>
                          <input
                            type='checkbox'
                            aria-label={'选择 ' + f.title}
                            checked={selection.includes(keyOf(f))}
                            onChange={(e) =>
                              select(
                                e.target.checked
                                  ? [...selection, keyOf(f)]
                                  : selection.filter((k) => k !== keyOf(f))
                              )
                            }
                          />
                        </label>
                        <button onClick={() => play(f)} title={f.title}>
                          <span className='um-cover'>
                            <Poster film={f} />
                            {panel === '观看记录' && (
                              <i style={{ width: progress(f) + '%' }} />
                            )}
                          </span>
                          <span className='um-title'>{f.title}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
              {message && <p role='status'>{message}</p>}
            </div>
          )}
        </dialog>
        {message && !panel && (
          <div className='um-message' role='status'>
            {message}
          </div>
        )}
      </div>
    </PageLayout>
  );
}
