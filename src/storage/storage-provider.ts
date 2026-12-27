// Abstraksi storage objek. Publisher Meta/Threads butuh URL publik yang bisa
// di-fetch provider; frontend butuh presigned URL supaya upload langsung ke
// storage tanpa lewat backend. Implementasi konkret: S3 (juga kompatibel
// dengan Cloudflare R2, DigitalOcean Spaces, MinIO local).

export interface UploadIntent {
  // Metode HTTP yang client pakai ke uploadUrl.
  method: 'PUT';
  uploadUrl: string;
  // Header wajib (biasanya Content-Type) yang harus di-set saat upload supaya
  // signature valid.
  headers: Record<string, string>;
  // Key yang nanti dikirim client ke POST /brands/:brandId/media.
  storageKey: string;
  // Kapan presigned URL expire (ISO string). Client sebaiknya upload sebelum
  // waktu ini.
  expiresAt: string;
}

export interface CreateUploadIntentInput {
  brandId: string;
  filename: string;
  mimeType: string;
  // Dipakai validasi quota sederhana di provider; TIDAK dikirim sebagai signed
  // header (karena body panjang belum diketahui saat sign).
  size: number;
  // Opsional: kalau client mau namai thumbnail / variant tertentu.
  purpose?: 'media' | 'thumbnail';
}

export interface PutObjectInput {
  brandId: string;
  filename: string;
  mimeType: string;
  body: Buffer;
}

export interface PutObjectResult {
  storageKey: string;
  size: number;
}

export abstract class StorageProvider {
  // Bangun URL publik dari storage_key. Harus reachable dari internet
  // (Meta / Threads akan GET URL ini saat publish).
  abstract publicUrl(storageKey: string): string;

  // Bikin presigned URL agar client upload langsung.
  abstract createUploadIntent(input: CreateUploadIntentInput): Promise<UploadIntent>;

  // Upload buffer langsung dari server. Dipakai saat backend yang pegang bytes
  // (hasil generator, canva export, dll).
  abstract putObject(input: PutObjectInput): Promise<PutObjectResult>;

  // Hapus objek. Dipakai saat MediaAsset di-hard-delete (scope future).
  abstract delete(storageKey: string): Promise<void>;
}
