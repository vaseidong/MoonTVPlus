'use client';

import { ArrowDownUp, Check, Settings, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';

import { useModalBackHandler } from '@/hooks/useModalBackHandler';
import type { SearchResult } from '@/lib/types';
import type { VarietyGroup, VarietyRow } from '@/lib/variety';
import { varietyGroups, varietyRows } from '@/lib/variety';

interface ListProps {
  rows: VarietyRow[];
  group: VarietyGroup;
  changeGroup: (group: VarietyGroup) => void;
  select: (index: number) => void;
  active?: number;
  watched?: Set<number>;
  hidden?: (number: number) => boolean;
  settings?: () => void;
}

// @author yangxingdong 筛选和倒序仅改变展示；播放、进度、屏蔽始终用片源原序。
export default function VarietyList({ rows, group, changeGroup, select, active, watched, hidden, settings }: ListProps) {
  const [descending, setDescending] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const available = useMemo(() => rows.filter(row => !hidden?.(row.index + 1)), [rows, hidden]);
  const visible = useMemo(() => {
    const items = available.filter(row => group === '全部' || row.group === group);
    return descending ? items.reverse() : items;
  }, [available, group, descending]);

  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const current = box.querySelector<HTMLElement>('[aria-current="true"]');
    if (!current) { box.scrollTop = 0; return; }
    const top = current.getBoundingClientRect().top - box.getBoundingClientRect().top;
    if (top < 0 || top + current.offsetHeight > box.clientHeight) {
      box.scrollTop += top - (box.clientHeight - current.offsetHeight) / 2;
    }
  }, [visible, active]);

  return (
    <div className='flex flex-col flex-1 min-h-0 min-w-0 text-ink' aria-label='综艺选集'>
      <div className='flex items-center gap-0.5 py-1.5 mb-2 shrink-0 border-b border-line'>
        <div className='flex flex-1 gap-1 min-w-0 overflow-x-auto scrollbar-hide' role='group' aria-label='节目分类'>
          {varietyGroups.map(name => {
            const count = name === '全部' ? available.length : available.filter(r => r.group === name).length;
            return (
              <button type='button' key={name} aria-pressed={group === name}
                className={`min-h-[34px] flex-1 whitespace-nowrap rounded-lg px-1 text-[13px] font-medium ${group === name ? 'bg-accent/15 text-accent' : 'text-muted hover:text-ink'}`}
                onClick={() => changeGroup(name)}>
                {name}<span className='ml-0.5 text-[10px] tabular-nums opacity-80'>{count}</span>
              </button>
            );
          })}
        </div>
        <button type='button' aria-label={descending ? '正序排列' : '倒序排列'} aria-pressed={descending}
          className={`flex shrink-0 items-center justify-center w-8 h-9 rounded-lg hover:text-accent ${descending ? 'text-accent' : 'text-muted'}`}
          onClick={() => setDescending(v => !v)}><ArrowDownUp size={16} /></button>
        {settings && <button type='button' title='集数屏蔽' className='flex shrink-0 items-center justify-center w-8 h-9 text-muted hover:text-accent' onClick={settings}><Settings size={16} /></button>}
      </div>
      <div ref={scroller} className='min-h-0 flex-1 overflow-y-auto overscroll-auto lg:overscroll-contain pb-2 space-y-1.5'>
        {visible.length === 0 && <p className='text-center text-sm text-muted py-5'>暂无可显示的{group === '全部' ? '条目' : group}，请检查分类或屏蔽设置</p>}
        {visible.map(row => {
          const selected = row.index === active;
          const seen = watched?.has(row.index + 1);
          return (
            <button key={row.index} type='button' title={row.title} disabled={selected}
              aria-current={selected ? 'true' : undefined} onClick={() => select(row.index)}
              className={`w-full flex gap-2 items-center px-2.5 py-2 min-h-[46px] rounded-lg border text-left ${selected ? 'bg-accent/10 border-accent text-accent' : 'bg-panel border-line hover:border-accent/60'}`}>
              <span className={`shrink-0 rounded px-1.5 py-1 text-xs ${selected ? 'bg-accent text-on-accent' : row.kind === '正片' ? 'bg-accent/10 text-accent' : 'text-muted bg-canvas'}`}>{row.kind}</span>
              <span className='flex-1 min-w-0 break-all text-sm leading-5 font-medium'>{row.title}</span>
              {seen && !selected && <Check size={14} className='shrink-0 text-emerald-500' aria-label='已看过' />}
              <span className='text-[11px] text-muted tabular-nums shrink-0' aria-label={`片源第${row.index + 1}条`}>#{row.index + 1}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export interface VarietyPrompt {
  target: SearchResult;
  original: string;
  finish: (index: number | null) => void;
}

export function VarietyPicker({ target, original, finish }: VarietyPrompt) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [group, setGroup] = useState<VarietyGroup>('全部');
  const rows = useMemo(() => varietyRows(target), [target]);
  useModalBackHandler(true, () => finish(null));
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog ref={dialog} aria-label='选择新片源的节目' onCancel={e => { e.preventDefault(); finish(null); }}
      onKeyDown={e => e.stopPropagation()}
      className='m-auto w-[min(94vw,28rem)] h-[min(80dvh,36rem)] p-0 bg-panel text-ink border border-line rounded-2xl backdrop:bg-black/60'>
      <div className='flex flex-col h-full p-4'>
        <div className='flex items-center gap-3 justify-between'>
          <strong className='break-all'>{target.source_name} · 选择节目</strong>
          <button type='button' className='p-2 text-muted' aria-label='取消换源' onClick={() => finish(null)}><X size={20} /></button>
        </div>
        <p className='text-sm break-all text-muted mb-2'>未能唯一匹配「{original}」。请手选，所选视频将从头播放。</p>
        <VarietyList rows={rows} group={group} changeGroup={setGroup} select={finish} />
      </div>
    </dialog>
  );
}
