import { createServer, IncomingMessage, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GeminiService } from './gemini.service.js';

// Server HTTP sungguhan yang meniru 9router, supaya bentuk request ikut teruji.
describe('GeminiService lewat 9router', () => {
  let server: Server;
  let origin: string;
  let request: { url?: string; auth?: string; body?: any };
  let reply: { status: number; content?: unknown };

  const readBody = async (req: IncomingMessage) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    return JSON.parse(Buffer.concat(chunks).toString());
  };

  const makeService = (over: Record<string, string> = {}) => {
    const env: Record<string, string> = {
      NINEROUTER_BASE_URL: `${origin}/v1/`,
      NINEROUTER_API_KEY: 'test-key',
      NINEROUTER_MODEL: 'vibr-combo',
      ...over,
    };
    return new GeminiService({ get: (key: string) => env[key] } as any);
  };

  beforeEach(async () => {
    request = {};
    reply = { status: 200 };
    server = createServer(async (req, res) => {
      if (req.url === '/img.png') {
        res.writeHead(200, { 'content-type': 'image/png' }).end(Buffer.from('png'));
        return;
      }
      request = { url: req.url, auth: req.headers.authorization, body: await readBody(req) };
      res.writeHead(reply.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: reply.content } }] }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(() => new Promise((resolve) => server.close(resolve)));

  it('mengirim gambar sebagai data URL dan membaca JSON dalam code fence', async () => {
    reply.content = '```json\n{"caption":" Halo ","hashtags":["#kopi","pagi"]}\n```';
    const result = await makeService().captionFromImage({ imageUrl: `${origin}/img.png` });

    expect(result).toEqual({ caption: 'Halo', hashtags: ['kopi', 'pagi'] });
    expect(request.url).toBe('/v1/chat/completions');
    expect(request.auth).toBe('Bearer test-key');
    expect(request.body).toMatchObject({ model: 'vibr-combo', stream: false });
    expect(request.body.messages[1].content[0].image_url.url).toBe(
      `data:image/png;base64,${Buffer.from('png').toString('base64')}`,
    );
  });

  it('menghasilkan DesignSpec dengan dimensi sesuai rasio', async () => {
    reply.content = JSON.stringify({
      title: 't',
      designType: 'post',
      dimensions: { width: 1, height: 1, unit: 'px' },
      style: {},
      layout: {},
      content: {},
    });
    const spec = await makeService().optimizePrompt({ prompt: 'promo', aspectRatio: '4:5' } as any);
    expect(spec.dimensions).toEqual({ width: 1080, height: 1350, unit: 'px' });
  });

  it.each([
    [401, 503],
    [429, 429],
    [500, 503],
    [400, 502],
  ])('status %i dari 9router menjadi %i', async (upstream, expected) => {
    reply.status = upstream;
    await expect(makeService().optimizePrompt({ prompt: 'x' } as any)).rejects.toMatchObject({
      status: expected,
    });
  });

  it.each(['bukan json', '', undefined])('menolak jawaban tidak valid: %s', async (content) => {
    reply.content = content;
    await expect(makeService().optimizePrompt({ prompt: 'x' } as any)).rejects.toMatchObject({
      status: 502,
    });
  });

  it('memberi 503 kalau belum dikonfigurasi', async () => {
    await expect(
      makeService({ NINEROUTER_BASE_URL: '' }).optimizePrompt({ prompt: 'x' } as any),
    ).rejects.toMatchObject({ status: 503 });
  });
});
