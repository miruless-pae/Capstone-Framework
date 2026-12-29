const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

// Halaman yang dilihat user di browser setelah OAuth. Aplikasi mendeteksi
// hasilnya sendiri dengan mengecek status koneksi ke server.
export function oauthResultPage(ok: boolean, message: string): string {
  const title = ok ? 'Berhasil terhubung' : 'Belum terhubung';
  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} - VIBR</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0a0f;color:#fff;font-family:system-ui,sans-serif;text-align:center}
main{max-width:360px;padding:24px}
h1{font-size:22px;margin:0 0 12px;color:${ok ? '#20d6b0' : '#ff6b7a'}}
p{color:#a8a8b3;line-height:1.6;margin:0 0 8px}
</style>
</head>
<body><main>
<h1>${title}</h1>
<p>${escapeHtml(message)}</p>
<p>Tutup halaman ini untuk kembali ke aplikasi VIBR.</p>
</main></body>
</html>`;
}
