// Fitur yang benar-benar dikendalikan feature flag. Flag lain di database hanya catatan
// dan tidak memengaruhi aplikasi. Menambah fitur: daftarkan di sini, lalu pasang
// @RequireFeature(...) di endpoint atau panggil FeatureFlagsService.assertEnabled().
export const APP_FEATURES = {
  threads_scheduling: {
    label: 'Penjadwalan Threads',
    description:
      'Menjadwalkan posting ke Threads. Jadwal yang sudah dibuat tetap tayang saat fitur dimatikan.',
  },
  ai_image_generation: {
    label: 'Pembuatan gambar AI',
    description: 'Membuat desain atau gambar dengan AI, termasuk optimasi prompt.',
  },
  ai_caption: {
    label: 'Pembuatan caption AI',
    description: 'Membuat caption dengan AI, dari teks maupun gambar.',
  },
  ai_chat: {
    label: 'Asisten AI',
    description: 'Mengirim pesan ke chatbot. Riwayat percakapan tetap bisa dibuka.',
  },
  remove_background: {
    label: 'Hapus background',
    description: 'Menghapus background gambar.',
  },
} as const;

export type AppFeature = keyof typeof APP_FEATURES;

export function isAppFeature(key: string): key is AppFeature {
  return Object.hasOwn(APP_FEATURES, key);
}
