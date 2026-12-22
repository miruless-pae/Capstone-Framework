import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

// State + PKCE verifier untuk semua alur OAuth (Canva, social media). Umur pendek
// (5 menit), dihapus setelah dipakai. Satu tabel bersama supaya tidak perlu tabel
// state per-provider; `provider` memisahkan ownership.
@Entity({ name: 'oauth_states' })
@Index(['expiresAt'])
@Index(['userId'])
@Index(['brandId'])
export class OAuthState {
  @PrimaryColumn({ type: 'varchar', length: 128 })
  state: string;

  // Nilai bebas (biasanya nama provider atau platform spesifik, mis. 'canva',
  // 'facebook', 'instagram', 'threads'). Pembanding dilakukan oleh service pemanggil.
  @Column({ type: 'varchar', length: 32 })
  provider: string;

  // PKCE opsional (Canva + TikTok pakai, Meta tidak).
  @Column({ type: 'text', nullable: true })
  verifier: string | null;

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string | null;

  // Khusus social accounts: brand mana yang sedang menghubungkan akun.
  @Column({ name: 'brand_id', type: 'uuid', nullable: true })
  brandId: string | null;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
