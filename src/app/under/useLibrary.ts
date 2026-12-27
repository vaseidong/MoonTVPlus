// @author yangxingdong
import { useEffect, useMemo, useRef, useState } from 'react';

import { getAuthInfoFromBrowserCookie } from '@/lib/auth';
import { isModalBackPopState } from '@/lib/modal-back-stack';
import {
  Favorite,
  fetchWithAuth,
  getAllFavorites,
  getAllPlayRecords,
  PlayRecord,
  subscribeToDataUpdates,
} from '@/lib/db.client';
import {
  Film,
  finished,
  group,
  identity,
  keyOf,
  picks,
  rank,
  shuffle,
} from '@/lib/under';

export type Prefs = {
  // 旧设备首次上传已有偏好，之后只提交尚未确认的增量。
  pending?: import('@/lib/types').UnderPreferences;
  history: string[];
  remember: boolean;
  hidden: string[];
  categories: Record<string, string>;
};
const defaults: Prefs = {
  history: [],
  remember: true,
  hidden: [],
  categories: {},
};
function account() {
  return 'under:v1:' + getAuthInfoFromBrowserCookie()?.username;
}
function read() {
  try {
    return {
      ...defaults,
      ...JSON.parse(localStorage.getItem(account()) || '{}'),
    } as Prefs;
  } catch {
    return defaults;
  }
}
function write(p: Prefs) {
  try {
    localStorage.setItem(account(), JSON.stringify(p));
  } catch {
    /* 禁用存储时仍可使用内存 */
  }
}
async function request(body: object, signal: AbortSignal) {
  const r = await fetchWithAuth('/api/under', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
    cache: 'no-store',
  });
  if (!r.ok) throw Error('request');
  return r.json() as Promise<{ keys: string[]; films: Film[]; failed: number }>;
}
function snapshot(watched: Film[], saved: Film[]) {
  return {
    watched,
    saved,
    day: Math.floor((Date.now() + 28800000) / 86400000),
  };
}
type View = {
  charts?: { popular: Film[][]; recent: Film[][] };
  // 播放返回时沿用这批的排序依据，不让新进度挤掉原来的影片。
  ranking?: { watched: Film[]; saved: Film[]; day: number };
  latest: Film[];
  random: Film[];
  results: Film[];
  q: string;
  limit: number;
  round: number;
  page: number;
};
const blank: View = {
  latest: [],
  random: [],
  results: [],
  q: '',
  limit: 12,
  round: 0,
  page: 1,
};
// 仅在去播放页时保留当前视图，不把搜索结果写入持久存储。
let back:
  | {
      account: string;
      expires: number;
      view: View;
      y: number;
      home: number;
      keys: string[];
    }
  | undefined;
export function scroll(y: number) {
  document.body.scrollTop = y;
  document.documentElement.scrollTop = y;
}
const position = () => document.body.scrollTop || window.scrollY;
export function useLibrary(initial: string) {
  const [prefs, setPrefs] = useState(defaults),
    [view, setView] = useState(blank);
  const [keys, setKeys] = useState<string[]>([]),
    [failure, setFailure] = useState('');
  const [active, setActive] = useState(false),
    [loading, setLoading] = useState(true),
    [chartsLoading, setChartsLoading] = useState(false),
    [searching, setSearching] = useState(false),
    [rolling, setRolling] = useState(false);
  const [retry, setRetry] = useState(0),
    [roll, setRoll] = useState(0),
    [searchTick, setSearchTick] = useState(0),
    [failedCount, setFailedCount] = useState(0),
    [searchProgress, setSearchProgress] = useState({ done: 0, total: 0 });
  const [records, setRecords] = useState<Record<string, PlayRecord>>({}),
    [stars, setStars] = useState<Record<string, Favorite>>({});
  const [personalReady, setPersonalReady] = useState(false);
  const home = useRef(0),
    restore = useRef<number | null>(null),
    resumed = useRef(false),
    initialRef = useRef(initial),
    chartsRequested = useRef(false);
  const { page, q, round, limit, latest, random, results, charts } = view;
  useEffect(() => {
    if (!keys.length || q || charts || chartsRequested.current) return;
    chartsRequested.current = true;
    const ctrl = new AbortController();
    setChartsLoading(true);
    void fetchWithAuth('/api/under', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'charts' }), signal: ctrl.signal, cache: 'no-store',
    }).then(async (r) => {
      if (!r.ok) return;
      const next = await r.json();
      if (!ctrl.signal.aborted && Array.isArray(next.popular) && Array.isArray(next.recent))
        setView((v) => ({ ...v, charts: next }));
    }).catch(() => undefined).finally(() => {
      if (!ctrl.signal.aborted) setChartsLoading(false);
    });
    return () => {
      ctrl.abort();
      chartsRequested.current = false;
    };
  }, [keys, q, charts]);
  const update = (patch: Partial<View>) => setView((v) => ({ ...v, ...patch }));
  const live = useRef(defaults);
  const owner = useRef('');
  function apply(next: Prefs) {
    live.current = next;
    setPrefs(next);
    write(next);
  }
  async function sync(signal?: AbortSignal) {
    const id = owner.current;
    if (!id || id !== account() || !getAuthInfoFromBrowserCookie()?.username) return;
    const before = live.current;
    const {hidden,categories} = before.pending ?? before;
    const res = await fetchWithAuth('/api/under', {
      method:'POST', headers:{'Content-Type':'application/json'},cache:'no-store',
      body:JSON.stringify({mode:'preferences',hidden,categories}),
      signal: signal ?? AbortSignal.timeout(6000),
    });
    if (!res.ok) return;
    const remote = await res.json();
    if (signal?.aborted || account() !== id || live.current.pending !== before.pending || !Array.isArray(remote.hidden) || !remote.categories) return;
    apply({...live.current,hidden:remote.hidden,categories:remote.categories,pending:{hidden:[],categories:{}}});
  }
  function change(patch: Partial<Prefs>) {
    if (account() !== owner.current) return;
    const prev = live.current;
    const next = { ...prev, ...patch };
    if (patch.hidden || patch.categories) {
      const pending = prev.pending ?? prev;
      const changed = Object.entries(patch.categories ?? {}).filter(([k,v]) => prev.categories[k] !== v);
      next.pending = {
        hidden: Array.from(new Set([...(patch.hidden?.slice(0,1) ?? []),...pending.hidden])).slice(0,150),
        categories:Object.fromEntries([...Object.entries(pending.categories),...changed].slice(-500)),
      };
    }
    apply(next);
    if (patch.hidden || patch.categories) void sync().catch(() => undefined);
  }
  function remember(f: Film) {
    if (f.category)
      change({
        categories: Object.fromEntries(
          [...Object.entries(prefs.categories), [keyOf(f), f.category]].slice(
            -500
          )
        ),
      });
  }
  function save(f: Film) {
    remember(f);
    back = {
      account: account(),
      view,
      y: position(),
      home: home.current,
      keys,
      expires: Date.now() + 600000,
    };
  }
  function syncUrlQuery(term: string) {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      if (term) url.searchParams.set('q', term);
      else url.searchParams.delete('q');
      const nextHref = url.pathname + url.search + url.hash;
      const currHref =
        window.location.pathname +
        window.location.search +
        window.location.hash;
      if (nextHref !== currHref) {
        window.history.pushState({ underQ: term }, '', nextHref);
      }
    } catch {
      /* 受限环境下忽略历史栈同步 */
    }
  }
  function search(input: string) {
    const term = input.trim().slice(0, 100);
    if (!q && term) home.current = position();
    if (term && prefs.remember)
      change({
        history: [term, ...prefs.history.filter((x) => x !== term)].slice(
          0,
          20
        ),
      });
    if (term !== q) {
      syncUrlQuery(term);
      update({ q: term, results: [] });
    }
    requestAnimationFrame(() => scroll(term ? 0 : home.current));
  }
  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      if (isModalBackPopState(event)) return;
      const nextQ = (
        new URLSearchParams(window.location.search).get('q') || ''
      )
        .trim()
        .slice(0, 100);
      setView((v) => {
        if (v.q === nextQ) return v;
        if (!v.q && nextQ) home.current = position();
        return { ...v, q: nextQ, results: [] };
      });
      requestAnimationFrame(() => scroll(nextQ ? 0 : home.current));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  useEffect(() => {
    const nextQ = initial.trim().slice(0, 100);
    if (nextQ === initialRef.current.trim().slice(0, 100)) return;
    initialRef.current = initial;
    setView((v) => (v.q === nextQ ? v : { ...v, q: nextQ, results: [] }));
  }, [initial]);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    owner.current = account();
    live.current = read();
    setPrefs(live.current);
    const refreshPrefs = () => { void sync(signal).catch(() => undefined); };
    window.addEventListener('focus', refreshPrefs);
    window.addEventListener('online', refreshPrefs);
    signal.addEventListener('abort', () => {
      owner.current = '';
      window.removeEventListener('focus', refreshPrefs);
      window.removeEventListener('online', refreshPrefs);
    });
    setFailure('');
    setLoading(true);
    const off1 = subscribeToDataUpdates<Record<string, Favorite>>(
      'favoritesUpdated',
      setStars
    );
    const off2 = subscribeToDataUpdates<Record<string, PlayRecord>>(
      'playRecordsUpdated',
      setRecords
    );
    setPersonalReady(false);
    void Promise.allSettled([
      sync(signal),
      getAllFavorites().then((x) => {
        if (!signal.aborted) setStars(x);
      }),
      getAllPlayRecords().then((x) => {
        if (!signal.aborted) setRecords(x);
      }),
    ]).then(() => {
      if (!signal.aborted) setPersonalReady(true);
    });
    const initQ = initialRef.current.trim().slice(0, 100);
    const hasCachedCharts = !!(
      back &&
      back.account === account() &&
      back.expires > Date.now() &&
      back.view.charts
    );
    if (!initQ && !hasCachedCharts) {
      chartsRequested.current = true;
      setChartsLoading(true);
      void fetchWithAuth('/api/under', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'charts' }),
        signal,
        cache: 'no-store',
      })
        .then(async (r) => {
          if (!r.ok) return;
          const next = await r.json();
          if (
            !signal.aborted &&
            Array.isArray(next.popular) &&
            Array.isArray(next.recent)
          )
            setView((v) => (v.charts ? v : { ...v, charts: next }));
        })
        .catch(() => undefined)
        .finally(() => {
          if (!signal.aborted) setChartsLoading(false);
        });
    }
    request({ mode: 'sources' }, signal)
      .then(({ keys: list }) => {
        if (signal.aborted) return;
        if (!list.length) {
          setFailure('当前账号暂无可用的专区片源');
          setLoading(false);
          return;
        }
        if (
          back &&
          back.account === account() &&
          back.expires > Date.now() &&
          JSON.stringify(back.keys) === JSON.stringify(list)
        ) {
          setView(back.view);
          home.current = back.home;
          restore.current = back.y;
          resumed.current = true;
          setLoading(false);
        } else {
          setView((v) => ({
            ...blank,
            charts: v.charts,
            q: v.q || initQ,
          }));
        }
        back = undefined;
        setKeys(list);
      })
      .catch(() => {
        if (!signal.aborted) {
          setFailure('片源列表加载失败');
          setLoading(false);
        }
      });
    return () => {
      controller.abort();
      chartsRequested.current = false;
      off1();
      off2();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retry]);
  useEffect(() => {
    if (!keys.length) return;
    if (restore.current !== null) {
      const y = restore.current;
      restore.current = null;
      requestAnimationFrame(() => scroll(y));
    }
    if (resumed.current) {
      resumed.current = false;
      return;
    }
    const c = new AbortController();
    setLoading(true);
    const incoming: Film[] = [];
    void batches(keys, 'latest', '', page, c.signal, (films) => {
      if (page === 1)
        setView((v) => ({ ...v, latest: v.latest.concat(films) }));
      else incoming.push(...films);
    }).then(() => {
      if (c.signal.aborted) return;
      if (page > 1) {
        setView((v) => {
          const latest = v.latest.concat(incoming);
          const size = group(latest.filter((f) => f.updated > 0)).length;
          return { ...v, latest, limit: size > v.limit ? v.limit + 12 : 12 };
        });
      }
      setLoading(false);
    });
    return () => c.abort();
  }, [keys, page]);
  useEffect(() => {
    if (!keys.length || !q) {
      setSearching(false);
      setFailedCount(0);
      setSearchProgress({ done: 0, total: 0 });
      return;
    }
    if (results.length && searchTick === 0) return;
    const c = new AbortController();
    setSearching(true);
    setFailedCount(0);
    setSearchProgress({ done: 0, total: keys.length });
    void batches(
      keys,
      'search',
      q,
      1,
      c.signal,
      (films) =>
        setView((v) =>
          v.q === q ? { ...v, results: v.results.concat(films) } : v
        ),
      (delta) =>
        setSearchProgress((p) => ({
          ...p,
          done: Math.min(p.total, p.done + delta),
        }))
    ).then((n) => {
      if (!c.signal.aborted) {
        setSearching(false);
        setFailedCount(n);
      }
    });
    return () => c.abort();
    // 结果分批返回不能重启同一次检索。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, q, searchTick]);
  useEffect(() => {
    if (!keys.length || !active || (!roll && random.length)) return;
    const c = new AbortController();
    setRolling(true);
    void request(
      { mode: 'random', sources: shuffle(keys).slice(0, 4) },
      c.signal
    )
      .then(({ films }) => {
        if (!c.signal.aborted)
          setView((v) => {
            const prev = new Set(v.random.slice(0, 12).map(identity));
            return {
              ...v,
              random: shuffle(films).sort(
                (a, b) =>
                  Number(prev.has(identity(a))) - Number(prev.has(identity(b)))
              ),
            };
          });
      })
      .catch(() => {
        if (!c.signal.aborted) update({ random: [] });
      })
      .finally(() => {
        if (!c.signal.aborted) setRolling(false);
      });
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, active, roll]);
  const personal = useMemo(() => {
    const convert = (map: Record<string, Favorite | PlayRecord>) =>
      Object.entries(map)
        .filter(([k]) => keys.includes(k.split('+')[0]))
        .sort((a, b) => b[1].save_time - a[1].save_time)
        .map(([k, x]) => {
          const [source, id] = k.split('+');
          return {
            ...x,
            source,
            id,
            updated: 0,
            duration: '',
            category: prefs.categories[k] || '',
          } as Film;
        });
    return {
      watched: convert(records),
      saved: convert(stars),
    };
  }, [prefs.categories, keys, records, stars]);
  const { watched, saved } = personal;
  const { ranking } = view;
  useEffect(() => {
    if (!personalReady || !keys.length || ranking) return;
    const batch = snapshot(watched, saved);
    setView((v) => (v.ranking ? v : { ...v, ranking: batch }));
  }, [personalReady, keys, ranking, watched, saved]);
  const pool = useMemo(
    () => group(latest.slice().sort((a, b) => b.updated - a.updated)),
    [latest]
  );
  const recommended = useMemo(
    () =>
      ranking
        ? picks(
            pool,
            ranking.watched,
            ranking.saved,
            prefs.hidden,
            ranking.day,
            round
          )
        : [],
    [pool, ranking, prefs.hidden, round]
  );
  const dated = useMemo(() => pool.filter(([f]) => f.updated > 0), [pool]);
  const fresh = dated.slice(limit - 12, limit);
  const shown = new Set(
    [
      ...watched.filter(finished),
      ...recommended.map((x) => x[0]),
      ...fresh.map((x) => x[0]),
    ]
      .map(identity)
      .concat(prefs.hidden)
  );
  const explore = group(random.filter((f) => !shown.has(identity(f)))).slice(
    0,
    12
  );
  const hits = useMemo(
    () =>
      group(results).sort((a, b) => rank(a[0].title, q) - rank(b[0].title, q)),
    [results, q]
  );
  return {
    prefs,
    change,
    remember,
    save,
    search,
    update,
    view,
    records,
    stars,
    watched,
    saved,
    pool,
    recommended,
    fresh,
    explore,
    hits,
    failure,
    loading,
    chartsLoading,
    searching,
    searchProgress,
    failedCount,
    partial: failedCount > 0,
    rolling,
    nextPicks: () =>
      update({ round: round + 1, ranking: snapshot(watched, saved) }),
    nextLatest: () => {
      if (loading) return;
      if (limit < dated.length) update({ limit: limit + 12 });
      else if (page < 100) update({ page: page + 1 });
      else update({ limit: 12 });
    },
    activate: () => setActive(true),
    reroll: () => setRoll((n) => n + 1),
    retrySearch: () => {
      update({ results: [] });
      setSearchTick((n) => n + 1);
    },
    retry: () => {
      setKeys([]);
      setRetry((n) => n + 1);
    },
  };
}
async function batches(
  keys: string[],
  mode: string,
  q: string,
  page: number,
  signal: AbortSignal,
  accept: (films: Film[]) => void,
  onProgress?: (delta: number) => void
) {
  let failures = 0;
  const task = async (sources: string[]) => {
    try {
      const data = await request({ mode, sources, q, page }, signal);
      if (!signal.aborted) {
        accept(data.films);
        failures += data.failed;
      }
    } catch {
      failures += sources.length;
    } finally {
      if (!signal.aborted) onProgress?.(sources.length);
    }
  };
  for (let i = 0; i < keys.length && !signal.aborted; i += 8) {
    const slice = keys.slice(i, i + 8);
    await Promise.all([
      task(slice.slice(0, 4)),
      ...(slice.length > 4 ? [task(slice.slice(4))] : []),
    ]);
  }
  return failures;
}
