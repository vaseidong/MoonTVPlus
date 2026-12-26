import { ArrowLeft, ArrowRight, Moon } from 'lucide-react';
import { cookies } from 'next/headers';
import Link from 'next/link';

import { getConfig } from '@/lib/config';
import {
  SPECIAL_SOURCE_COOKIE,
  SPECIAL_SOURCE_PATH,
} from '@/lib/special-source.client';

import SpecialSourceToggle from './SpecialSourceToggle';

export const dynamic = 'force-dynamic';

/**
 * 特殊源入口说明页（/sp）。
 * 开关是本机开关（cookie），任何用户都能自己打开，只对自己这台设备生效。
 */
export default async function SpecialPage() {
  const config = await getConfig();
  const enabled = cookies().get(SPECIAL_SOURCE_COOKIE)?.value === '1';
  const specialCount = (config.SpecialSourceApis || []).length;

  return (
    <main className='app-shell min-h-screen'>
      <section className='mx-auto flex min-h-screen w-full max-w-xl items-center px-5 py-10'>
        <div className='library-dialog w-full p-6 sm:p-8'>
          <div className='flex items-center gap-3'>
            <span className='inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--selection)] text-[var(--app-accent)]'>
              <Moon className='h-5 w-5' aria-hidden='true' />
            </span>
            <div>
              <h1 className='text-2xl font-semibold tracking-tight text-[var(--app-text)]'>
                月之暗面
              </h1>
              <p className='mt-0.5 text-xs text-[var(--app-muted)]'>
                本机独立开关，仅对当前浏览器生效
              </p>
            </div>
          </div>

          <div className='mt-7 flex items-center justify-between rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-soft)] p-4'>
            <div>
              <div className='text-sm text-[var(--app-muted)]'>本机状态</div>
              <div className='mt-1 text-lg font-medium text-[var(--app-text)]'>
                {enabled ? '已开启' : '已关闭'}
              </div>
              <div className='mt-1 text-xs text-[var(--app-muted)]'>
                已标记特殊源 {specialCount} 个
              </div>
            </div>

            <SpecialSourceToggle initialEnabled={enabled} />
          </div>

          <p className='mt-4 text-xs leading-5 text-[var(--app-muted)]'>
            此开关对 TVBox、OrionTV、WebTV 渠道无效，这些渠道始终无法使用特殊源。
          </p>

          <div className='mt-7 flex flex-col gap-3 sm:flex-row'>
            <Link
              href='/'
              className='inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] px-4 py-3 text-sm font-medium text-[var(--app-muted)] transition hover:border-[var(--app-accent)] hover:text-[var(--app-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-focus)]'
            >
              <ArrowLeft className='h-4 w-4' aria-hidden='true' />
              返回首页
            </Link>
            {enabled ? (
              <Link
                href={SPECIAL_SOURCE_PATH}
                className='app-primary inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-focus)]'
              >
                <Moon className='h-4 w-4' aria-hidden='true' />
                前往月之暗面
                <ArrowRight className='h-4 w-4' aria-hidden='true' />
              </Link>
            ) : (
              <button
                type='button'
                disabled
                aria-disabled='true'
                title='请先打开上方开关'
                className='inline-flex flex-1 cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-soft)] px-4 py-3 text-sm font-medium text-[var(--app-muted)] opacity-60'
              >
                <Moon className='h-4 w-4' aria-hidden='true' />
                前往月之暗面
              </button>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
