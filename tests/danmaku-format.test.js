/* eslint-env jest */
import { convertDanmakuFormat } from '@/lib/danmaku/api';

jest.mock('@/lib/danmaku/traditional-to-simplified', () => ({
  convertDanmakuText: jest.fn((text) => text),
}));

import { convertDanmakuText } from '@/lib/danmaku/traditional-to-simplified';

beforeEach(() => {
  jest.clearAllMocks();
});

test('支持 4 字段 dandanplay / danmu-api JSON 格式（含平台标识、纯数字 uid 和黑色 0）', () => {
  const result = convertDanmakuFormat([
    { cid: 1, p: '0.00,1,16777215,[qq]', m: '默认白字滚动' },
    { cid: 2, p: '12.5,5,16711680,12345', m: '红色顶部' },
    { cid: 3, p: '25.25,4,65280,987654321', m: '绿色底部' },
    { cid: 4, p: '5.2,1,0,[qq]', m: '黑色平台来源' },
    { cid: 5, p: '6.0,4,0,12345', m: '黑色数字uid' },
  ]);

  expect(result).toEqual([
    { text: '默认白字滚动', time: 0, color: '#ffffff', border: false, mode: 0 },
    { text: '红色顶部', time: 12.5, color: '#ff0000', border: false, mode: 1 },
    { text: '绿色底部', time: 25.25, color: '#00ff00', border: false, mode: 2 },
    { text: '黑色平台来源', time: 5.2, color: '#000000', border: false, mode: 0 },
    { text: '黑色数字uid', time: 6, color: '#000000', border: false, mode: 2 },
  ]);
  expect(convertDanmakuText).toHaveBeenCalledTimes(5);
});

test('兼容截断的 4 字段 Bilibili 格式而不误判超大数字 uid', () => {
  const result = convertDanmakuFormat([
    { cid: 1, p: '1,1,25,16777215', m: '截断白字' },
    { cid: 2, p: '2.5,5,25,16711680', m: '截断红字顶部' },
    { cid: 3, p: '3,1,25,987654321', m: '非颜色范围数字uid' },
  ]);

  expect(result).toEqual([
    { text: '截断白字', time: 1, color: '#ffffff', border: false, mode: 0 },
    { text: '截断红字顶部', time: 2.5, color: '#ff0000', border: false, mode: 1 },
    {
      text: '非颜色范围数字uid',
      time: 3,
      color: '#000019',
      border: false,
      mode: 0,
    },
  ]);
});

test('支持 8 字段 Bilibili XML 格式（含黑色 0 及顶部/底部类型）', () => {
  const result = convertDanmakuFormat([
    {
      cid: 999,
      p: '12.5,1,25,16711680,1700000000,0,abc123,999',
      m: 'XML 红字滚动',
    },
    {
      cid: 1000,
      p: '15,4,25,0,1700000000,0,abc123,1000',
      m: 'XML 黑字底部',
    },
    {
      cid: 1001,
      p: '20.5,5,25,255,1700000000,0,abc123,1001',
      m: 'XML 蓝字顶部',
    },
  ]);

  expect(result).toEqual([
    { text: 'XML 红字滚动', time: 12.5, color: '#ff0000', border: false, mode: 0 },
    { text: 'XML 黑字底部', time: 15, color: '#000000', border: false, mode: 2 },
    { text: 'XML 蓝字顶部', time: 20.5, color: '#0000ff', border: false, mode: 1 },
  ]);
});

test('支持 3 字段与 2 字段精简格式、非法颜色回落及空字段防御', () => {
  const result = convertDanmakuFormat([
    { cid: 1, p: '3.5,1,16776960', m: '3字段黄字' },
    { cid: 2, p: '4.0,1,0', m: '3字段黑字' },
    { cid: 3, p: '1,1', m: '2字段精简' },
    { cid: 4, p: '2,5,-1,[qq]', m: '负数颜色回落' },
    { cid: 5, p: '3,4,16777216,[qq]', m: '超界颜色回落' },
    { cid: 6, p: '4,1,not-a-color,[qq]', m: '非法颜色字符串' },
    { cid: 7, p: '', m: '' },
    { cid: 8, p: undefined, m: undefined },
  ]);

  expect(result).toEqual([
    { text: '3字段黄字', time: 3.5, color: '#ffff00', border: false, mode: 0 },
    { text: '3字段黑字', time: 4, color: '#000000', border: false, mode: 0 },
    { text: '2字段精简', time: 1, color: '#ffffff', border: false, mode: 0 },
    { text: '负数颜色回落', time: 2, color: '#ffffff', border: false, mode: 1 },
    { text: '超界颜色回落', time: 3, color: '#ffffff', border: false, mode: 2 },
    { text: '非法颜色字符串', time: 4, color: '#ffffff', border: false, mode: 0 },
    { text: '', time: 0, color: '#ffffff', border: false, mode: 0 },
    { text: '', time: 0, color: '#ffffff', border: false, mode: 0 },
  ]);
});
