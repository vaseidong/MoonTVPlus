'use client';

import {
  Clock,
  ExternalLink,
  MessageSquare,
  RotateCcw,
  Sliders,
  Smartphone,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { useModalBackHandler } from '@/hooks/useModalBackHandler';
import type { DanmakuSettings } from '@/lib/danmaku/types';
import { normalizeStoredSeconds } from '@/lib/player-seek-settings';

function useSheetEsc(isOpen: boolean, onClose: () => void) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);
}

function SheetShell({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  footer,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  useSheetEsc(isOpen, onClose);
  useModalBackHandler(isOpen, onClose);
  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className='fixed inset-0 z-[10000] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs sm:p-4'
      role='dialog'
      aria-modal='true'
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className='relative flex w-full sm:max-w-md max-h-[85dvh] flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 shadow-2xl'
        onClick={(e) => e.stopPropagation()}
      >
        <div className='flex-shrink-0 flex items-center justify-between gap-2 border-b border-gray-200 dark:border-gray-800 px-4 py-3.5'>
          <div className='min-w-0 flex-1'>
            <h3 className='text-base font-semibold truncate'>{title}</h3>
            {subtitle && (
              <p className='mt-0.5 text-xs text-gray-500 dark:text-gray-400'>
                {subtitle}
              </p>
            )}
          </div>
          <button
            type='button'
            aria-label='关闭'
            onClick={onClose}
            className='flex-shrink-0 rounded-full p-2 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800 transition-colors'
          >
            <X className='h-5 w-5' />
          </button>
        </div>

        <div className='flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4'>
          {children}
        </div>

        {footer && (
          <div
            className='flex-shrink-0 border-t border-gray-200 dark:border-gray-800 px-4 pt-3'
            style={{
              paddingBottom: 'max(0.85rem, env(safe-area-inset-bottom))',
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

/** 快捷快进 / 快进倒退时长配置抽屉 */
export function SecondsSettingSheet({
  isOpen,
  onClose,
  title,
  description,
  label,
  value,
  presets = [5, 10, 15, 30, 60, 90],
  onSave,
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description: string;
  label: string;
  value: number;
  presets?: number[];
  onSave: (seconds: number) => void;
}) {
  const [raw, setRaw] = useState(String(value));
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setRaw(String(value));
      setError('');
    }
  }, [isOpen, value]);

  const handleSave = () => {
    const normalized = normalizeStoredSeconds(Number(raw));
    if (normalized === null) {
      setError('请输入大于 0 的有效秒数');
      return;
    }
    onSave(normalized);
    onClose();
  };

  return (
    <SheetShell
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      subtitle={description}
      footer={
        <div className='flex gap-2.5'>
          <button
            type='button'
            onClick={onClose}
            className='flex-1 min-h-[42px] rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-sm font-medium text-gray-700 dark:text-gray-300 transition-colors'
          >
            取消
          </button>
          <button
            type='button'
            onClick={handleSave}
            className='flex-1 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-sm font-medium text-white transition-colors'
          >
            保存
          </button>
        </div>
      }
    >
      <div className='space-y-4'>
        <div>
          <label className='block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5'>
            {label}
          </label>
          <input
            type='number'
            inputMode='numeric'
            min={1}
            step={1}
            value={raw}
            onChange={(e) => {
              setRaw(e.target.value);
              setError('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSave();
            }}
            className='w-full min-h-[44px] rounded-xl border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 px-3.5 text-base text-gray-900 dark:text-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20'
          />
          {error && <p className='mt-1.5 text-xs text-red-500'>{error}</p>}
        </div>

        <div className='flex flex-wrap gap-2'>
          {presets.map((sec) => (
            <button
              key={sec}
              type='button'
              onClick={() => {
                setRaw(String(sec));
                setError('');
              }}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium border transition-colors ${
                Number(raw) === sec
                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300'
              }`}
            >
              {sec >= 60 && sec % 60 === 0 ? `${sec / 60}分钟` : `${sec}秒`}
            </button>
          ))}
        </div>
      </div>
    </SheetShell>
  );
}

/** 跳过片头片尾配置抽屉 */
export function SkipConfigSheet({
  isOpen,
  onClose,
  introTime,
  outroTime,
  getCurrentTime,
  getDuration,
  onSave,
  onClear,
}: {
  isOpen: boolean;
  onClose: () => void;
  introTime: number;
  outroTime: number;
  getCurrentTime: () => number;
  getDuration: () => number;
  onSave: (introSeconds: number, outroSeconds: number) => void;
  onClear: () => void;
}) {
  const [intro, setIntro] = useState(String(introTime || 0));
  const [outro, setOutro] = useState(String(Math.abs(outroTime || 0)));

  useEffect(() => {
    if (isOpen) {
      setIntro(String(introTime || 0));
      setOutro(String(Math.abs(outroTime || 0)));
    }
  }, [isOpen, introTime, outroTime]);

  const handleConfirm = () => {
    const introVal = Math.max(0, Math.floor(parseFloat(intro) || 0));
    const outroVal = Math.max(0, Math.floor(parseFloat(outro) || 0));
    onSave(introVal, outroVal);
    onClose();
  };

  return (
    <SheetShell
      isOpen={isOpen}
      onClose={onClose}
      title='跳过片头片尾'
      subtitle='到达设定时间后自动跳过，点「当前时间」可一键填入'
      footer={
        <div className='flex gap-2'>
          <button
            type='button'
            onClick={onClose}
            className='flex-1 min-h-[42px] rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-sm font-medium text-gray-700 dark:text-gray-300'
          >
            取消
          </button>
          <button
            type='button'
            onClick={() => {
              onClear();
              onClose();
            }}
            className='px-4 min-h-[42px] rounded-xl bg-red-500/15 hover:bg-red-500/25 text-sm font-medium text-red-600 dark:text-red-400'
          >
            清除
          </button>
          <button
            type='button'
            onClick={handleConfirm}
            className='flex-1 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-sm font-medium text-white'
          >
            确定
          </button>
        </div>
      }
    >
      <div className='space-y-4'>
        <div>
          <label className='block text-sm font-medium text-gray-800 dark:text-gray-200'>
            片头时长（秒）
          </label>
          <p className='text-xs text-gray-500 dark:text-gray-400 mb-1.5'>
            从影片开始跳过的时长，例如 90 表示跳过前 1 分 30 秒
          </p>
          <div className='flex gap-2'>
            <input
              type='number'
              inputMode='numeric'
              min={0}
              step={1}
              value={intro}
              onChange={(e) => setIntro(e.target.value)}
              placeholder='如: 90'
              className='flex-1 min-w-0 min-h-[44px] rounded-xl border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 px-3 text-base text-gray-900 dark:text-white focus:border-emerald-500 focus:outline-none'
            />
            <button
              type='button'
              onClick={() => {
                const t = Math.floor(getCurrentTime() || 0);
                if (t > 0) setIntro(String(t));
              }}
              className='flex-shrink-0 inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-medium text-white whitespace-nowrap'
            >
              <Clock className='h-3.5 w-3.5' />
              当前时间
            </button>
          </div>
        </div>

        <div>
          <label className='block text-sm font-medium text-gray-800 dark:text-gray-200'>
            片尾时长（秒）
          </label>
          <p className='text-xs text-gray-500 dark:text-gray-400 mb-1.5'>
            从影片结尾向前跳过的时长，例如 120 表示跳过最后 2 分钟
          </p>
          <div className='flex gap-2'>
            <input
              type='number'
              inputMode='numeric'
              min={0}
              step={1}
              value={outro}
              onChange={(e) => setOutro(e.target.value)}
              placeholder='如: 120'
              className='flex-1 min-w-0 min-h-[44px] rounded-xl border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 px-3 text-base text-gray-900 dark:text-white focus:border-emerald-500 focus:outline-none'
            />
            <button
              type='button'
              onClick={() => {
                const dur = getDuration() || 0;
                const cur = getCurrentTime() || 0;
                const rem = Math.floor(dur - cur);
                if (rem > 0) setOutro(String(rem));
              }}
              className='flex-shrink-0 inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-medium text-white whitespace-nowrap'
            >
              <Clock className='h-3.5 w-3.5' />
              当前时间
            </button>
          </div>
        </div>
      </div>
    </SheetShell>
  );
}

/** 移动端独立弹幕设置抽屉（脱离 300px 播放器裁切与 :hover 限制） */
export function DanmakuSettingsSheet({
  isOpen,
  onClose,
  visible,
  onToggleVisible,
  settings,
  onChangeSettings,
  onOpenFilter,
  heatmapEnabled,
  heatmapAvailable,
  onToggleHeatmap,
}: {
  isOpen: boolean;
  onClose: () => void;
  visible: boolean;
  onToggleVisible: (next: boolean) => void;
  settings: DanmakuSettings;
  onChangeSettings: (next: DanmakuSettings) => void;
  onOpenFilter: () => void;
  heatmapEnabled: boolean;
  heatmapAvailable: boolean;
  onToggleHeatmap: (next: boolean) => void;
}) {
  const areaPresets = [
    { label: '1/4 屏', bottom: '75%' },
    { label: '半屏', bottom: '50%' },
    { label: '3/4 屏', bottom: '25%' },
    { label: '全屏', bottom: '5%' },
  ];

  const handleReset = () => {
    onChangeSettings({
      opacity: 1,
      fontSize: 20,
      speed: 7.5,
      marginTop: 10,
      marginBottom: '50%',
      synchronousPlayback: true,
    });
  };

  return (
    <SheetShell
      isOpen={isOpen}
      onClose={onClose}
      title='弹幕设置'
      footer={
        <div className='flex gap-2.5'>
          <button
            type='button'
            onClick={handleReset}
            className='inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-gray-800 dark:hover:bg-gray-700 text-sm font-medium text-gray-700 dark:text-gray-300'
          >
            <RotateCcw className='h-4 w-4' />
            默认
          </button>
          <button
            type='button'
            onClick={() => {
              onClose();
              onOpenFilter();
            }}
            className='inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-teal-600/15 hover:bg-teal-600/25 text-sm font-medium text-teal-700 dark:text-teal-300'
          >
            <Sliders className='h-4 w-4' />
            屏蔽词管理
          </button>
          <button
            type='button'
            onClick={onClose}
            className='flex-1 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-sm font-medium text-white'
          >
            完成
          </button>
        </div>
      }
    >
      <div className='space-y-4'>
        {/* 弹幕开关 */}
        <div className='flex items-center justify-between rounded-xl bg-gray-50 dark:bg-gray-800/80 px-3.5 py-3'>
          <div className='flex items-center gap-2.5'>
            <MessageSquare className='h-4 w-4 text-emerald-500' />
            <span className='text-sm font-medium'>显示弹幕</span>
          </div>
          <button
            type='button'
            role='switch'
            aria-checked={visible}
            onClick={() => onToggleVisible(!visible)}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              visible ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-gray-600'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                visible ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        {/* 不透明度 */}
        <div className='space-y-1.5'>
          <div className='flex items-center justify-between text-xs'>
            <span className='font-medium text-gray-700 dark:text-gray-300'>
              不透明度
            </span>
            <span className='tabular-nums text-gray-500 dark:text-gray-400'>
              {Math.round((settings.opacity ?? 1) * 100)}%
            </span>
          </div>
          <input
            type='range'
            min={0.1}
            max={1}
            step={0.05}
            value={settings.opacity ?? 1}
            onChange={(e) =>
              onChangeSettings({
                ...settings,
                opacity: parseFloat(e.target.value),
              })
            }
            className='w-full accent-emerald-500'
          />
        </div>

        {/* 字体大小 */}
        <div className='space-y-1.5'>
          <div className='flex items-center justify-between text-xs'>
            <span className='font-medium text-gray-700 dark:text-gray-300'>
              字体大小
            </span>
            <span className='tabular-nums text-gray-500 dark:text-gray-400'>
              {settings.fontSize ?? 20}px
            </span>
          </div>
          <input
            type='range'
            min={12}
            max={36}
            step={1}
            value={settings.fontSize ?? 20}
            onChange={(e) =>
              onChangeSettings({
                ...settings,
                fontSize: parseInt(e.target.value, 10),
              })
            }
            className='w-full accent-emerald-500'
          />
        </div>

        {/* 滚动时长（速度） */}
        <div className='space-y-1.5'>
          <div className='flex items-center justify-between text-xs'>
            <span className='font-medium text-gray-700 dark:text-gray-300'>
              弹幕时长（越小越快）
            </span>
            <span className='tabular-nums text-gray-500 dark:text-gray-400'>
              {Number(settings.speed ?? 7.5).toFixed(1)}s
            </span>
          </div>
          <input
            type='range'
            min={3}
            max={14}
            step={0.5}
            value={settings.speed ?? 7.5}
            onChange={(e) =>
              onChangeSettings({
                ...settings,
                speed: parseFloat(e.target.value),
              })
            }
            className='w-full accent-emerald-500'
          />
        </div>

        {/* 显示区域 */}
        <div className='space-y-1.5'>
          <span className='block text-xs font-medium text-gray-700 dark:text-gray-300'>
            显示区域
          </span>
          <div className='grid grid-cols-4 gap-2'>
            {areaPresets.map((preset) => {
              const active = String(settings.marginBottom) === preset.bottom;
              return (
                <button
                  key={preset.label}
                  type='button'
                  onClick={() =>
                    onChangeSettings({
                      ...settings,
                      marginBottom: preset.bottom,
                    })
                  }
                  className={`min-h-[36px] rounded-lg border text-xs font-medium transition-colors ${
                    active
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 倍速同步 & 弹幕热力 */}
        <div className='grid grid-cols-2 gap-2 pt-1'>
          <button
            type='button'
            aria-pressed={Boolean(settings.synchronousPlayback)}
            onClick={() =>
              onChangeSettings({
                ...settings,
                synchronousPlayback: !settings.synchronousPlayback,
              })
            }
            className={`min-h-[40px] rounded-xl border px-3 text-xs font-medium transition-colors ${
              settings.synchronousPlayback
                ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300'
            }`}
          >
            倍速同步：{settings.synchronousPlayback ? '开' : '关'}
          </button>
          {heatmapAvailable && (
            <button
              type='button'
              aria-pressed={heatmapEnabled}
              onClick={() => onToggleHeatmap(!heatmapEnabled)}
              className={`min-h-[40px] rounded-xl border px-3 text-xs font-medium transition-colors ${
                heatmapEnabled
                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300'
              }`}
            >
              弹幕热力：{heatmapEnabled ? '开' : '关'}
            </button>
          )}
        </div>
      </div>
    </SheetShell>
  );
}

export interface ExternalPlayerItem {
  id: string;
  name: string;
  desc: string;
  iconSrc?: string;
  onClick: () => void;
}

/** 移动端外部播放器选择抽屉 */
export function ExternalPlayersSheet({
  isOpen,
  onClose,
  players,
  externalAdBlock,
  onToggleExternalAdBlock,
}: {
  isOpen: boolean;
  onClose: () => void;
  players: ExternalPlayerItem[];
  externalAdBlock: boolean;
  onToggleExternalAdBlock: () => void;
}) {
  return (
    <SheetShell
      isOpen={isOpen}
      onClose={onClose}
      title='外部播放'
      subtitle='拉起已安装的第三方播放器观看当前剧集'
      footer={
        <div className='flex items-center justify-between gap-3'>
          <div className='min-w-0'>
            <div className='text-xs font-medium text-gray-800 dark:text-gray-200'>
              外部链接去广告代理
            </div>
            <div className='text-[11px] text-gray-500 dark:text-gray-400'>
              仅影响外部播放器与复制链接
            </div>
          </div>
          <button
            type='button'
            role='switch'
            aria-checked={externalAdBlock}
            onClick={onToggleExternalAdBlock}
            className={`relative flex-shrink-0 inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              externalAdBlock ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-gray-600'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                externalAdBlock ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>
      }
    >
      <div className='grid grid-cols-2 gap-2.5'>
        {players.map((p) => (
          <button
            key={p.id}
            type='button'
            onClick={() => {
              p.onClick();
              onClose();
            }}
            className='flex items-center gap-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/80 p-3 text-left hover:border-emerald-500 active:scale-[0.98] transition-all'
          >
            <div className='flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-700'>
              {p.iconSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.iconSrc} alt={p.name} className='h-5 w-5' />
              ) : p.id === 'app' ? (
                <Smartphone className='h-4 w-4 text-blue-500' />
              ) : (
                <ExternalLink className='h-4 w-4 text-emerald-500' />
              )}
            </div>
            <div className='min-w-0 flex-1'>
              <div className='text-sm font-medium truncate'>{p.name}</div>
              <div className='text-[11px] text-gray-500 dark:text-gray-400 truncate'>
                {p.desc}
              </div>
            </div>
          </button>
        ))}
      </div>
    </SheetShell>
  );
}
