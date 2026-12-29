import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { pickKeyColor, removeKeyColor } from './chroma-key.js';

const scene = (background: string, subject: string) =>
  sharp({ create: { width: 100, height: 100, channels: 3, background } })
    .composite([
      { input: { create: { width: 40, height: 40, channels: 3, background: subject } }, left: 30, top: 30 },
    ])
    .jpeg({ quality: 95 })
    .toBuffer();

async function pixel(png: Buffer, x: number, y: number) {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  return [...data.subarray((y * info.width + x) * info.channels).subarray(0, 4)];
}

describe('chroma-key', () => {
  it('memilih warna kunci yang tidak dipakai objek', async () => {
    expect(await pickKeyColor(await scene('#ffffff', '#20c040'))).not.toBe('green');
    expect(await pickKeyColor(await scene('#ffffff', '#e020e0'))).not.toBe('magenta');
  });

  it('latar jadi transparan, objek tetap utuh, walau warna latarnya tidak persis', async () => {
    const result = await removeKeyColor(await scene('#18e825', '#c03020'), 'green');
    expect((await pixel(result!, 5, 5))[3]).toBe(0);
    const [r, g, b, a] = await pixel(result!, 50, 50);
    expect(a).toBe(255);
    expect(Math.abs(r - 0xc0) + Math.abs(g - 0x30) + Math.abs(b - 0x20)).toBeLessThan(15);
  });

  it('menolak kalau model tidak mengganti latarnya atau objeknya hilang', async () => {
    expect(await removeKeyColor(await scene('#ffffff', '#c03020'), 'green')).toBeNull();
    expect(await removeKeyColor(await scene('#00ff00', '#00ff00'), 'green')).toBeNull();
  });
});
