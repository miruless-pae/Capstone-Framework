import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Platform, PostType } from '../common/enums.js';
import { classifyGraphError, MEDIA_COMMENT, PlatformDataClient } from './platform-data.client.js';

const client = new PlatformDataClient({ get: () => 'v21.0' } as any);
const post = (platform: Platform, platformPostId = '1_2') => ({
  platform,
  accountId: '1',
  platformPostId,
  postType: PostType.POST,
  accessToken: 't',
});
const graphError = (status: number, code: number, message = 'x') =>
  Object.assign(new Error('x'), {
    isAxiosError: true,
    response: { status, data: { error: { code, message } } },
  });
const metric = (name: string, value: number) => ({ name, values: [{ value }] });

describe('PlatformDataClient', () => {
  afterEach(() => vi.restoreAllMocks());

  it('mengenali izin kurang dan token kedaluwarsa', () => {
    expect(classifyGraphError(400, 10)).toBe('permission');
    expect(classifyGraphError(403, 200)).toBe('permission');
    expect(classifyGraphError(400, 190)).toBe('expired');
    expect(classifyGraphError(400, 100)).toBe('error');
    expect(classifyGraphError(400, 100, '(#100) Missing Permission')).toBe('permission');
    expect(classifyGraphError()).toBe('error');
  });

  it('Facebook: tanpa izin tayangan, interaksi tetap terbaca dan masalahnya dilaporkan', async () => {
    vi.spyOn(axios, 'get').mockImplementation(async (url) => {
      if (url.endsWith('/insights')) throw graphError(403, 200);
      return {
        data: {
          reactions: { summary: { total_count: 4 } },
          comments: { summary: { total_count: 2 } },
        },
      };
    });
    const result = await client.fetchMetrics(post(Platform.FACEBOOK));
    expect(result).toEqual({ metrics: { likes: 4, comments: 2, shares: 0 }, issue: 'permission' });
  });

  it('Facebook: ID video diubah menjadi ID posting', async () => {
    const get = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => ({
      data: (config?.params as any)?.fields === 'post_id' ? { post_id: '77' } : {},
    }));
    await client.fetchMetrics(post(Platform.FACEBOOK, '999'));
    expect(get.mock.calls.some(([url]) => url.endsWith('/1_77/insights'))).toBe(true);
  });

  it('Threads: repost, kutipan, dan share dijumlahkan', async () => {
    vi.spyOn(axios, 'get').mockResolvedValue({
      data: {
        data: [metric('views', 100), metric('likes', 5), metric('replies', 1), metric('reposts', 2), metric('quotes', 1), { name: 'shares', total_value: { value: 3 } }],
      },
    });
    const { metrics } = await client.fetchMetrics(post(Platform.THREADS));
    expect(metrics).toEqual({ views: 100, likes: 5, comments: 1, shares: 6 });
  });

  it('komentar milik sendiri dilewati; komentar tanpa teks diberi keterangan', async () => {
    vi.spyOn(axios, 'get').mockResolvedValue({
      data: {
        data: [
          { id: '1', username: 'budi', text: 'Harganya?', timestamp: '2026-12-01T10:00:00+0000' },
          { id: '2', username: 'toko', text: 'Halo', timestamp: '2026-12-01T10:00:00+0000', is_reply_owned_by_me: true },
          { id: '3', username: 'ani', timestamp: '2026-12-01T10:00:00+0000' },
        ],
      },
    });
    const comments = await client.fetchComments(post(Platform.THREADS));
    expect(comments.map((c) => [c.platformCommentId, c.authorName, c.message])).toEqual([
      ['1', '@budi', 'Harganya?'],
      ['3', '@ani', MEDIA_COMMENT],
    ]);
  });

  it('balasan Threads dibuat lalu diterbitkan; izin kurang jadi 403', async () => {
    const send = vi
      .spyOn(axios, 'post')
      .mockResolvedValueOnce({ data: { id: 'c1' } })
      .mockResolvedValueOnce({ data: { id: 'r1' } });
    const target = { platform: Platform.THREADS, accountId: '1', accessToken: 't' };
    expect(await client.replyToComment(target, '55', 'Siap')).toBe('r1');
    expect(String(send.mock.calls[0][1])).toContain('reply_to_id=55');

    send.mockRejectedValueOnce(graphError(400, 10));
    await expect(client.replyToComment(target, '55', 'x')).rejects.toMatchObject({ status: 403 });

    send.mockRejectedValueOnce(graphError(400, 100, '(#100) Missing Permission'));
    await expect(client.replyToComment(target, '55', 'x')).rejects.toMatchObject({ status: 403 });
  });
});
