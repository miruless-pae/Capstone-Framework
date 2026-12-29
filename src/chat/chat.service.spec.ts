import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ChatService } from './chat.service.js';

const CONVERSATION_ID = '3f0c5e0e-6f0b-4c57-9d0b-0f6f0f6f0f6f';

describe('ChatService', () => {
  let server: Server;
  let service: ChatService;
  let request: { method?: string; url?: string; key?: unknown; user?: unknown; body?: any };
  let reply: { status: number; body: unknown };

  const make = (env: Record<string, string>) =>
    new ChatService({ get: (key: string) => env[key] } as any);

  beforeEach(async () => {
    server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const raw = Buffer.concat(chunks).toString();
      request = {
        method: req.method,
        url: req.url,
        key: req.headers['x-internal-api-key'],
        user: req.headers['x-user-id'],
        body: raw ? JSON.parse(raw) : undefined,
      };
      res.writeHead(reply.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(reply.body));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    service = make({
      VIBR_AI_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
      VIBR_AI_INTERNAL_API_KEY: 'internal',
    });
  });

  afterEach(() => new Promise((resolve) => server.close(resolve)));

  it('meneruskan pesan dengan identitas pengguna', async () => {
    reply = { status: 200, body: { conversation_id: CONVERSATION_ID, reply: 'Halo', model: 'x' } };
    const result = await service.send('user-1', { message: 'Apa itu Vibr?' });

    expect(result).toEqual({ conversationId: CONVERSATION_ID, reply: 'Halo' });
    expect(request).toEqual({
      method: 'POST',
      url: '/api/v1/chat/',
      key: 'internal',
      user: 'user-1',
      body: { message: 'Apa itu Vibr?', conversation_id: null },
    });
  });

  it('mengirim gambar sebagai data URL sesuai isi file', async () => {
    reply = { status: 200, body: { conversation_id: CONVERSATION_ID, reply: 'ok' } };
    const png = Buffer.from('89504e470d0a1a0a00', 'hex');
    await service.send('user-1', { message: 'x' }, png);
    expect(request.body.image).toBe(`data:image/png;base64,${png.toString('base64')}`);
  });

  it('menolak file yang bukan gambar', async () => {
    await expect(
      service.send('user-1', { message: 'x' }, Buffer.from('<svg/>')),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('mengubah riwayat ke camelCase', async () => {
    reply = {
      status: 200,
      body: { conversations: [{ id: 'c', title: 'T', created_at: 'a', updated_at: 'b' }] },
    };
    expect(await service.listConversations('user-1')).toEqual([
      { id: 'c', title: 'T', createdAt: 'a', updatedAt: 'b' },
    ]);
  });

  it.each([
    [404, 404],
    [401, 502],
    [502, 502],
  ])('status %i dari agent menjadi %i', async (upstream, expected) => {
    reply = { status: upstream, body: { detail: 'x' } };
    await expect(service.getMessages('user-1', CONVERSATION_ID)).rejects.toMatchObject({
      status: expected,
    });
  });

  it('memberi 503 kalau agent belum dikonfigurasi', async () => {
    await expect(make({}).send('user-1', { message: 'x' })).rejects.toMatchObject({ status: 503 });
  });
});
