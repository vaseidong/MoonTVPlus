// 获取弹幕 API 路由
import { NextRequest, NextResponse } from 'next/server';

import { getConfig } from '@/lib/config';
import { getDanmakuApiBaseUrl } from '@/lib/danmaku/config';
import { DanmakuTimeoutError, requestDanmaku } from '@/lib/danmaku/request';

export const runtime = 'nodejs';

// 解析弹幕 XML 为 JSON
function parseXmlDanmaku(
  xmlText: string
): Array<{ p: string; m: string; cid: number }> {
  const comments: Array<{ p: string; m: string; cid: number }> = [];

  // 使用正则表达式提取所有 <d> 标签
  const dTagRegex = /<d\s+p="([^"]+)"[^>]*>([^<]*)<\/d>/g;
  let match;

  while ((match = dTagRegex.exec(xmlText)) !== null) {
    const p = match[1];
    const m = match[2];

    // 从 p 属性中提取 cid（弹幕ID）
    const pParts = p.split(',');
    const cid = pParts[7] ? parseInt(pParts[7]) : 0;

    comments.push({
      p,
      m,
      cid,
    });
  }

  return comments;
}

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const episodeId = searchParams.get('episodeId');
    const url = searchParams.get('url');

    // 至少需要一个参数
    if (!episodeId && !url) {
      return NextResponse.json(
        {
          count: 0,
          comments: [],
        },
        { status: 400 }
      );
    }

    // 从数据库读取弹幕配置
    const config = await getConfig();
    const baseUrl = getDanmakuApiBaseUrl(config.SiteConfig);

    // 通过剧集 ID 或视频 URL 获取弹幕 - 优先请求 JSON 格式以直透转发
    const apiUrl = episodeId
      ? `${baseUrl}/api/v2/comment/${episodeId}?format=json`
      : `${baseUrl}/api/v2/comment?url=${encodeURIComponent(
          url ?? ''
        )}&format=json`;

    const bodyText = await requestDanmaku(
      apiUrl,
      request.signal,
      (response) => response.text(),
      24000,
      { Accept: 'application/json, application/xml, text/xml' }
    );

    const trimmedStart = bodyText.trimStart();

    // JSON 直透快路径：避免在 Worker 中做正则解析或 JSON.parse + JSON.stringify
    if (trimmedStart.startsWith('{')) {
      const jsonBody =
        bodyText.charCodeAt(0) === 0xfeff ? trimmedStart : bodyText;
      return new NextResponse(jsonBody, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
        },
      });
    }

    // XML 兼容降级路径：第三方上游忽略 format=json 仍返回 XML 时保持兼容
    if (trimmedStart.startsWith('<')) {
      const comments = parseXmlDanmaku(bodyText);
      return NextResponse.json({ count: comments.length, comments });
    }

    return NextResponse.json({ count: 0, comments: [] });
  } catch (error) {
    console.error('获取弹幕代理错误:', error);
    return NextResponse.json(
      {
        count: 0,
        comments: [],
      },
      { status: error instanceof DanmakuTimeoutError ? 504 : 500 }
    );
  }
}
