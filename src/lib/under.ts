// @author yangxingdong
export type Film = {
  source: string;
  id: string;
  source_name: string;
  title: string;
  cover: string;
  year: string;
  category: string;
  updated: number;
  duration: string;
  total_episodes: number;
  index?: number;
  play_time?: number;
  total_time?: number;
  save_time?: number;
};
export const keyOf = (f: Pick<Film, 'source' | 'id'>) => `${f.source}+${f.id}`;

// 自动换源只在榜单同编号、同版本、同集数的已核验片源之间进行。
export function chartEdition(title: string) {
  return (title.normalize('NFKC').toUpperCase().match(/中文字幕|中字|字幕|无码|無碼|破解|解码|解碼|流出|剪辑|VR版|[上下中][集部篇]|(?:PART|CD|DISC)\s*[-_.]?\d+/g) || []).sort().join('|');
}
type Playback = Pick<Film, 'source' | 'id' | 'title'> & { episodes: string[] };
export function chartBackup<T extends Playback>(list: T[], id: string, current: T, tried: Set<string>) {
  if (!id || code(current.title) !== id) return;
  return list.find((x) => x.source !== current.source && !tried.has(keyOf(x)) &&
    code(x.title) === id && chartEdition(x.title) === chartEdition(current.title) &&
    x.episodes.length > 0 && x.episodes.length === current.episodes.length &&
    x.episodes[0] !== current.episodes[0]);
}
const pattern = /(?:^|[^A-Z0-9])([A-Z]{2,10})[\s_‐‑–—-]*(\d{2,8})(?![A-Z0-9])/i;
const norm = (s: string) => s.normalize('NFKC').trim().toUpperCase();
export function code(s: string) {
  const m = norm(s).match(pattern);
  return m && !/^(HD|MP|H264|UHD|FHD|HEVC|EP|AVC)$/.test(m[1])
    ? `${m[1]}-${m[2]}`
    : '';
}
export const compact = (s: string) => norm(s).replace(/[\s_‐‑–—-]/g, '');
export function queries(q: string) {
  const id = code(q);
  return id && compact(q) === compact(id)
    ? Array.from(new Set([id, compact(id), q.trim()]))
    : [q.trim()];
}
export function rank(title: string, q: string) {
  const id = code(q),
    hit = code(title);
  if (!id || compact(id) !== compact(q)) return norm(title) === norm(q) ? 0 : 3;
  if (hit === id) return compact(title) === compact(q) ? 0 : 1;
  return hit.split('-')[0] === id.split('-')[0] ? 2 : 3;
}
// 仅折叠编号的书写差异，保留版本、分段和标题，避免把相似结果误作同一部。
export function identity(f: Film) {
  const title = norm(f.title);
  return (
    code(title)
      ? title.replace(pattern, (all, prefix, num) =>
          all.replace(/[A-Z]+[\s_‐‑–—-]*\d+/, `${prefix}-${num}`)
        )
      : title
  ).replace(/\s+/g, '');
}
export function group(items: Film[]) {
  const groups = new Map<string, Film[]>(),
    seen = new Set<string>();
  for (const f of items) {
    if (seen.has(keyOf(f))) continue;
    seen.add(keyOf(f));
    const k = identity(f),
      list = groups.get(k) || [];
    if (list.some((x) => x.source === f.source))
      groups.set(k + '#' + keyOf(f), [f]);
    else {
      list.push(f);
      groups.set(k, list);
    }
  }
  return Array.from(groups.values());
}

export type Cms = Record<string, unknown>;
export function toFilm(
  row: Cms,
  site: { key: string; name: string }
): Film | null {
  const id = String(row.vod_id ?? ''),
    title = String(row.vod_name || '').trim();
  if (!id || !title || id.includes('+')) return null;
  const lines = String(row.vod_play_url || '').split('$$$');
  const episodes = Math.max(
    ...lines.map(
      (line) =>
        line.split('#').filter((ep) => /\$https?:\/\/[^$]+\.m3u8$/.test(ep))
          .length
    )
  );
  if (
    row.vod_play_url &&
    !episodes &&
    !String(row.vod_content || '').includes('.m3u8')
  )
    return null;
  const time = String(row.vod_time || '').trim();
  const updated = /^\d{10,13}$/.test(time)
    ? Number(time) * (time.length === 10 ? 1000 : 1)
    : Date.parse(
        /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d)?$/.test(time)
          ? time.replace(' ', 'T') + '+08:00'
          : time
      );
  const duration = String(row.vod_duration || '').trim();
  return {
    source: site.key,
    source_name: site.name,
    id,
    title,
    year: String(row.vod_year || '').match(/\d{4}/)?.[0] || '',
    category: String(row.type_name || ''),
    cover: String(row.vod_pic || ''),
    duration: /^[1-9]\d{0,2}$/.test(duration)
      ? duration + ' 分钟'
      : /^(?:\d{1,2}:)?\d{1,2}:\d{2}$|^\d+分钟$/.test(duration)
      ? duration
      : '',
    updated: updated || 0,
    total_episodes: episodes || 1,
  };
}
export function shuffle<T>(items: T[]) {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function fraction(key: string) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++)
    h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}
export function progress(f: Film) {
  return f.total_time
    ? Math.min(100, Math.floor((100 * (f.play_time || 0)) / f.total_time))
    : 0;
}
export function finished(f: Film) {
  return progress(f) >= 95 && (f.index || 1) >= (f.total_episodes || 1);
}
export function picks(
  pool: Film[][],
  watched: Film[],
  saved: Film[],
  hidden: string[],
  day: number,
  round: number
) {
  const excluded = new Set([
    ...watched.filter(finished).map(identity),
    ...hidden,
  ]);
  const favorites = new Set(saved.map(identity));
  const series = (f: Film) => code(f.title).split('-')[0];
  const weight = (items: Film[], get: (f: Film) => string) => {
    const count = new Map<string, number>();
    items.slice(0, 80).forEach((f) => {
      const k = get(f);
      if (k) count.set(k, (count.get(k) || 0) + 1);
    });
    const max = Math.max(1, ...Array.from(count.values()));
    return (f: Film) => (count.get(get(f)) || 0) / max;
  };
  const watch = weight(watched, (f) => f.category),
    collect = weight(saved, (f) => f.category),
    related = weight(watched.concat(saved), series);
  const ranked = pool
    .filter(([f]) => !excluded.has(identity(f)))
    .map((films, i) => {
      const f = films[0];
      const prefix = series(f);
      const disliked =
        prefix && hidden.some((t) => code(t).split('-')[0] === prefix);
      const score =
        30 * watch(f) +
        25 * collect(f) +
        20 * related(f) +
        15 * (1 - i / pool.length) +
        10 * fraction(identity(f) + day) -
        (favorites.has(identity(f)) ? 100 : 0) -
        (disliked ? 25 : 0);
      return { films, score };
    })
    .sort((a, b) => b.score - a.score);
  const buckets = new Map<string, typeof ranked>();
  for (const row of ranked) {
    const s = row.films[0].source;
    const list = buckets.get(s) || [];
    list.push(row);
    buckets.set(s, list);
  }
  const balanced = ranked
    .map((row) => ({
      row,
      score:
        row.score -
        9 *
          Math.floor((buckets.get(row.films[0].source)?.indexOf(row) ?? 0) / 3),
    }))
    .sort((a, b) => b.score - a.score);
  const start = (round * 12) % Math.max(1, balanced.length);
  return balanced
    .slice(start)
    .concat(balanced.slice(0, start))
    .slice(0, 12)
    .map((x) => x.row.films);
}
