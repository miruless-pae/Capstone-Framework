import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiStyle, AspectRatio } from '../common/enums.js';
import { GeminiService } from '../gemini/gemini.service.js';
import { NineRouterAiProvider } from './nine-router-ai.provider.js';

const solid = (background: string, width = 60, height = 60) =>
  sharp({ create: { width, height, channels: 3, background } });

// Server HTTP sungguhan yang meniru 9router dan storage.
describe('NineRouterAiProvider', () => {
  let server: Server;
  let origin: string;
  let body: any;
  let url: string | undefined;
  let reply: unknown;
  const putObject = vi.fn(async (input: any) => ({ storageKey: 'k/1.png', size: input.body.length }));

  const makeProvider = (over: Record<string, string> = {}) => {
    const env: Record<string, string> = {
      NINEROUTER_BASE_URL: `${origin}/v1`,
      NINEROUTER_MODEL: 'teks',
      NINEROUTER_IMAGE_MODEL: 'gemini/gambar',
      ...over,
    };
    const gemini = new GeminiService({ get: (key: string) => env[key] } as any);
    return new NineRouterAiProvider(gemini, {
      publicUrl: (key: string) => `${origin}/${key}`,
      putObject,
    } as any);
  };

  beforeEach(async () => {
    putObject.mockClear();
    const source = await solid('#ffffff').jpeg().toBuffer();
    server = createServer(async (req, res) => {
      if (req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'image/jpeg' }).end(source);
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      body = JSON.parse(Buffer.concat(chunks).toString());
      url = req.url;
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(reply));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(() => new Promise((resolve) => server.close(resolve)));

  const request = {
    brandId: 'b1',
    prompt: 'jerapah',
    style: AiStyle.ILLUSTRATION,
    toneOfVoice: 'Casual',
    aspectRatio: AspectRatio.PORTRAIT,
    referenceStorageKey: null,
  };

  it('membuat gambar lewat 9router dan menyimpannya sebagai PNG', async () => {
    const jpeg = await solid('#ff8800', 80, 100).jpeg().toBuffer();
    reply = { data: [{ b64_json: jpeg.toString('base64') }] };
    const image = await makeProvider().generateImage(request);

    expect(url).toBe('/v1/images/generations');
    expect(body).toMatchObject({ model: 'gemini/gambar', aspect_ratio: '4:5' });
    expect(body.prompt).toContain('jerapah');
    expect(body.image).toBeUndefined();
    expect(image).toMatchObject({ storageKey: 'k/1.png', mimeType: 'image/png', width: 80, height: 100 });
    expect((await sharp(putObject.mock.calls[0][0].body).metadata()).format).toBe('png');
  });

  it('hapus background: mengirim foto asli dan menyimpan PNG transparan', async () => {
    const edited = await solid('#00ff00')
      .composite([{ input: await solid('#884422', 20, 20).png().toBuffer(), left: 20, top: 20 }])
      .png()
      .toBuffer();
    reply = { data: [{ b64_json: edited.toString('base64') }] };
    const image = await makeProvider().removeBackground({
      brandId: 'b1',
      sourceStorageKey: 'foto.jpg',
      filename: 'foto.jpg',
    });
    expect(body.image).toMatch(/^data:image\/png;base64,/);
    expect(image.filename).toBe('foto-nobg.png');
    const stats = await sharp(putObject.mock.calls[0][0].body).stats();
    expect(stats.isOpaque).toBe(false);
  });

  it('gagal jelas kalau AI tidak memberi gambar atau model gambar belum diisi', async () => {
    reply = { data: [{ b64_json: '', revised_prompt: 'x' }] };
    await expect(makeProvider().generateImage(request)).rejects.toMatchObject({ status: 502 });
    await expect(
      makeProvider({ NINEROUTER_IMAGE_MODEL: '' }).generateImage(request),
    ).rejects.toMatchObject({ status: 503 });
    expect(putObject).not.toHaveBeenCalled();
  });

  it('label komentar mengikuti urutan dan mengabaikan jawaban yang tidak valid', async () => {
    const labels = [
      { i: 1, label: 'negative', confidence: 3 },
      { i: 0, label: 'ngawur' },
      { i: 9, label: 'positive' },
      { i: 2, label: 'neutral', confidence: 0.6 },
    ];
    reply = { choices: [{ message: { content: JSON.stringify({ labels }) } }] };
    expect(await makeProvider().classifyComments(['a', 'b', 'c'])).toEqual([
      null,
      { label: 'negative', confidence: 1, model: 'teks' },
      { label: 'neutral', confidence: 0.6, model: 'teks' },
    ]);
  });
});
