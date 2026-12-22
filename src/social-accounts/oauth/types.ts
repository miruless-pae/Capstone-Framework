import { Platform } from '../../common/enums.js';

// Hasil exchange code → token yang sudah dinormalkan dari respons provider.
export interface NormalizedToken {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
  // Scope yang benar-benar diberikan user (bisa lebih sempit dari yang diminta).
  scope: string | null;
}

// Akun yang bisa dipilih user setelah callback sukses (mis. daftar Facebook Page
// atau IG Business Account yang terhubung ke user). `accessToken` boleh berbeda
// per-akun (Facebook Pages memberi Page Access Token yang dedicated).
export interface AvailableAccount {
  platform: Platform;
  accountId: string;
  accountName: string;
  accessToken?: string;
  expiresAt?: Date | null;
}

export interface BuildAuthorizationUrlInput {
  platform: Platform;
  state: string;
  challenge?: string;
  verifier?: string;
}

export interface ExchangeCodeInput {
  platform: Platform;
  code: string;
  verifier?: string | null;
}

// Abstraksi provider. Satu implementasi boleh menangani beberapa Platform (Meta:
// Facebook/Instagram/Threads berbagi satu app OAuth — meski Threads endpoint-nya
// berbeda, pendaftaran app-nya satu).
export interface SocialOAuthProvider {
  // Nilai yang dipakai di kolom oauth_states.provider dan dibandingkan saat
  // callback. Gunakan nilai Platform ("facebook", "instagram", "threads") kecuali
  // provider memang perlu memisahkan flow.
  readonly key: string;

  readonly supportedPlatforms: readonly Platform[];

  // Apakah provider ini perlu PKCE (code_challenge/verifier)?
  readonly usesPkce: boolean;

  buildAuthorizationUrl(input: BuildAuthorizationUrlInput): string;

  exchangeCode(input: ExchangeCodeInput): Promise<NormalizedToken>;

  // Setelah exchange, ambil daftar akun (Page, IG, Threads user) yang bisa
  // dipilih. Boleh mengembalikan satu akun kalau provider tidak punya konsep
  // sub-akun.
  listAvailableAccounts(token: NormalizedToken, platform: Platform): Promise<AvailableAccount[]>;

  // Perpanjang access token (biasanya pakai refresh_token atau mekanisme
  // sendiri provider). Opsional — provider yang tidak punya refresh flow
  // (contoh: Facebook Page tokens yang indefinite) boleh mengembalikan null,
  // berarti TokenRefreshService akan jatuh ke healthCheck saja.
  refresh?(currentAccessToken: string): Promise<NormalizedToken | null>;

  // Verifikasi apakah token masih valid di sisi provider (tanpa memperpanjang).
  // Opsional — kalau tidak diimplementasikan, TokenRefreshService anggap token
  // sehat selama belum expired.
  healthCheck?(accessToken: string): Promise<TokenHealth>;
}

export type TokenHealth =
  | { healthy: true }
  | { healthy: false; reason: string };
