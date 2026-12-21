import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';

import { SPECIAL_SOURCE_COOKIE } from '@/lib/special-source.client';

import UnderLibrary from './UnderLibrary';

export const dynamic = 'force-dynamic';

/** 特殊源单页；数据权限在 /api/under 再校验。 @author yangxingdong */
export default function UnderPage() {
  // 本机开关（在 /sp 切换）没开时，这个入口等于不存在
  if (cookies().get(SPECIAL_SOURCE_COOKIE)?.value !== '1') {
    notFound();
  }

  return (
    <Suspense>
      <UnderLibrary />
    </Suspense>
  );
}
