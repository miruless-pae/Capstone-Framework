import { describe, expect, it } from 'vitest';
import { oauthResultPage } from './oauth-result-page.js';

describe('oauthResultPage', () => {
  it('pesan dari luar tidak bisa menyisipkan HTML', () => {
    const page = oauthResultPage(false, '<script>alert("x")</script>');
    expect(page).not.toContain('<script>');
    expect(page).toContain('Belum terhubung');
  });
});
