import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiStyle, AspectRatio } from '../common/enums.js';
import { GeminiService } from '../gemini/gemini.service.js';
import { CloudflareImageService } from './cloudflare-image.service.js';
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
  let worker: { form?: FormData; auth?: string; status: number; type: string; body: Buffer };
  const putObject = vi.fn(async (input: any) => ({ storageKey: 'k/1.png', size: input.body.length }));

  const makeProvider = (over: Record<string, string> = {}) => {
    const env: Record<string, string> = {
      NINEROUTER_BASE_URL: `${origin}/v1`,
      NINEROUTER_MODEL: 'teks',
      NINEROUTER_IMAGE_MODEL: 'gemini/gambar',
      ...over,
    };
    const config = { get: (key: string) => env[key] } as any;
    const gemini = new GeminiService(config);
    return new NineRouterAiProvider(gemini, {
      publicUrl: (key: string) => `${origin}/${key}`,
      putObject,
    } as any, new CloudflareImageService(config));
  };

  beforeEach(async () => {
    putObject.mockClear();
    const source = await solid('#ffffff').jpeg().toBuffer();
    const large = await solid('#ffffff', 1200, 800).jpeg().toBuffer();
    server = createServer(async (req, res) => {
      if (req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'image/jpeg' }).end(req.url === '/besar.jpg' ? large : source);
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      if (req.url === '/worker') {
        worker.auth = req.headers.authorization;
        worker.form = await new Response(Buffer.concat(chunks), {
          headers: { 'content-type': req.headers['content-type']! },
        }).formData();
        res.writeHead(worker.status, { 'content-type': worker.type }).end(worker.body);
        return;
      }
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
    referenceStorageKeys: [] as string[],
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

  describe('Cloudflare Worker', () => {
    const cloudflare = () =>
      makeProvider({ CLOUDFLARE_WORKER_URL: `${origin}/worker`, CLOUDFLARE_WORKER_SECRET: 'uji' });

    beforeEach(async () => {
      url = undefined;
      const png = await solid('#ff8800', 90, 112).png().toBuffer();
      worker = { status: 200, type: 'image/png', body: png };
    });

    it('mengirim prompt, ukuran sesuai rasio, dan semua referensi kecil', async () => {
      const image = await cloudflare().generateImage({
        ...request,
        referenceStorageKeys: ['besar.jpg', 'b.jpg'],
      });
      expect(url).toBeUndefined(); // 9router tidak dipanggil
      expect(worker.auth).toBe('Bearer uji');
      const form = worker.form!;
      expect(form.get('prompt')).toContain('jerapah');
      expect(form.get('prompt')).toContain('Mood: Casual');
      expect([form.get('width'), form.get('height')]).toEqual(['896', '1120']);
      expect([...form.keys()].filter((key) => key.startsWith('references_'))).toHaveLength(2);
      const reference = Buffer.from(await (form.get('references_0') as File).arrayBuffer());
      const { width, height } = await sharp(reference).metadata();
      expect(Math.max(width, height)).toBe(511);
      expect(image).toMatchObject({ mimeType: 'image/png', width: 90, height: 112 });
    });

    it('setiap rasio menghasilkan ukuran yang diterima Worker', async () => {
      for (const aspectRatio of Object.values(AspectRatio)) {
        await cloudflare().generateImage({ ...request, aspectRatio });
        const width = Number(worker.form!.get('width'));
        const height = Number(worker.form!.get('height'));
        const [w, h] = aspectRatio.split(':').map(Number);
        expect(width * h).toBe(height * w);
        for (const side of [width, height]) {
          expect(side % 16).toBe(0);
          expect(side).toBeGreaterThanOrEqual(256);
          expect(side).toBeLessThanOrEqual(1920);
        }
      }
    });

    it.each([
      [401, 'Unauthorized', 503],
      [429, 'limit', 429],
      [500, 'you have used up your daily free allocation of 10,000 neurons', 429],
      [500, 'rusak', 503],
      [504, '', 504],
      [200, '{"ok":true}', 502],
    ])('Worker menjawab %i "%s" -> %i', async (status, text, expected) => {
      worker = { status, type: 'application/json', body: Buffer.from(text) };
      await expect(cloudflare().generateImage(request)).rejects.toMatchObject({ status: expected });
      expect(putObject).not.toHaveBeenCalled();
    });

    it('hapus background tetap lewat 9router', async () => {
      reply = { data: [{ b64_json: '' }] };
      await expect(
        cloudflare().removeBackground({ brandId: 'b1', sourceStorageKey: 'a.jpg', filename: 'a.jpg' }),
      ).rejects.toMatchObject({ status: 502 });
      expect(url).toBe('/v1/images/generations');
      expect(worker.form).toBeUndefined();
    });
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
