import sharp from 'sharp';

// Model gambar Gemini tidak bisa menghasilkan latar transparan. Karena itu model diminta
// mengganti latar dengan satu warna polos (seperti green screen), lalu warna itu dibuang di sini.

export type KeyColor = 'green' | 'magenta' | 'blue';

export const KEY_COLOR_HEX: Record<KeyColor, string> = {
  green: '#00FF00',
  magenta: '#FF00FF',
  blue: '#0000FF',
};

const KEY_COLORS = Object.keys(KEY_COLOR_HEX) as KeyColor[];
const MIN_BACKGROUND_SCORE = 90;

// Seberapa kuat sebuah piksel condong ke warna kunci (0..255; negatif = tidak condong).
function keyScore(color: KeyColor, r: number, g: number, b: number): number {
  if (color === 'green') return g - Math.max(r, b);
  if (color === 'magenta') return Math.min(r, b) - g;
  return b - Math.max(r, g);
}

// Pilih warna kunci yang paling jarang ada di gambar asli, supaya objeknya tidak ikut terhapus.
export async function pickKeyColor(image: Buffer): Promise<KeyColor> {
  const { data, info } = await sharp(image)
    .resize(128, 128, { fit: 'inside' })
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const counts: Record<KeyColor, number> = { green: 0, magenta: 0, blue: 0 };
  for (let i = 0; i < data.length; i += info.channels) {
    for (const color of KEY_COLORS) {
      if (keyScore(color, data[i], data[i + 1], data[i + 2]) > 40) counts[color] += 1;
    }
  }
  return KEY_COLORS.reduce((best, color) => (counts[color] < counts[best] ? color : best));
}

// Mengembalikan PNG transparan, atau null kalau latarnya ternyata bukan warna kunci.
export async function removeKeyColor(image: Buffer, color: KeyColor): Promise<Buffer | null> {
  const { data, info } = await sharp(image)
    .toColourspace('srgb')
    .removeAlpha()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const scoreAt = (i: number) => keyScore(color, data[i], data[i + 1], data[i + 2]);

  // Warna latar yang sebenarnya diukur dari tepi gambar; model jarang memakai #00FF00 persis.
  const border: number[] = [];
  let borderSize = 0;
  const sample = (x: number, y: number) => {
    borderSize += 1;
    const score = scoreAt((y * width + x) * channels);
    if (score >= MIN_BACKGROUND_SCORE) border.push(score);
  };
  for (let x = 0; x < width; x += 1) {
    sample(x, 0);
    sample(x, height - 1);
  }
  for (let y = 0; y < height; y += 1) {
    sample(0, y);
    sample(width - 1, y);
  }
  // Objek boleh menyentuh tepi, tetapi sebagian tepi harus tetap latar.
  if (border.length < borderSize * 0.2) return null;
  border.sort((a, b) => a - b);
  const background = border[Math.floor(border.length / 2)];

  const opaqueBelow = background * 0.2;
  const clearAbove = background * 0.7;
  let visible = 0;
  for (let i = 0; i < data.length; i += channels) {
    const score = scoreAt(i);
    if (score <= opaqueBelow) {
      visible += 1;
      continue;
    }
    const alpha = Math.max(0, 1 - (score - opaqueBelow) / (clearAbove - opaqueBelow));
    data[i + 3] = Math.round(alpha * 255);
    if (alpha > 0) visible += 1;
    // Buang sisa warna latar di tepi objek.
    if (color === 'green') {
      data[i + 1] -= score;
    } else if (color === 'magenta') {
      data[i] -= score;
      data[i + 2] -= score;
    } else {
      data[i + 2] -= score;
    }
  }
  if (visible < (width * height) / 200) return null; // objeknya ikut hilang

  return await sharp(data, { raw: { width, height, channels } }).png().toBuffer();
}
