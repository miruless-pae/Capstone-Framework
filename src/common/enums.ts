// Semua enum dipakai bersama oleh entity (kolom enum PostgreSQL) dan DTO.

export enum UserStatus {
  ACTIVE = 'active',
  SUSPENDED = 'suspended',
}

export enum UserRole {
  USER = 'user',
  ADMIN = 'admin',
}

// Lifecycle rule konten moderasi dan rollout feature flag.
export enum RuleState {
  DRAFT = 'draft',
  ACTIVE = 'active',
  DISABLED = 'disabled',
}

export enum ContentRuleAction {
  WARN = 'warn',
  BLOCK = 'block',
  REVIEW = 'review',
}

export enum AlertChannel {
  EMAIL = 'email',
  SLACK = 'slack',
  WEBHOOK = 'webhook',
  INAPP = 'inapp',
}

export enum FeatureFlagState {
  ON = 'on',
  OFF = 'off',
  PARTIAL = 'partial',
}

export enum PlatformCredentialEnv {
  PRODUCTION = 'production',
  STAGING = 'staging',
  SANDBOX = 'sandbox',
}

// Platform yang bisa dihubungkan ke brand. TikTok dan LinkedIn menyusul.
export enum Platform {
  FACEBOOK = 'facebook',
  INSTAGRAM = 'instagram',
  THREADS = 'threads',
}

// Pemilik token di tabel oauth_tokens: akun sosial (platform) atau akun Canva.
export enum OAuthProvider {
  FACEBOOK = 'facebook',
  INSTAGRAM = 'instagram',
  THREADS = 'threads',
  CANVA = 'canva',
}

const PROVIDER_BY_PLATFORM: Record<Platform, OAuthProvider> = {
  [Platform.FACEBOOK]: OAuthProvider.FACEBOOK,
  [Platform.INSTAGRAM]: OAuthProvider.INSTAGRAM,
  [Platform.THREADS]: OAuthProvider.THREADS,
};

// Token sebuah social_account disimpan di oauth_tokens dengan provider yang sama dengan platformnya.
export function providerOf(platform: Platform): OAuthProvider {
  return PROVIDER_BY_PLATFORM[platform];
}

export enum SocialAccountStatus {
  CONNECTED = 'connected',
  EXPIRED = 'expired',
  DISCONNECTED = 'disconnected',
}

export enum MediaType {
  IMAGE = 'image',
  VIDEO = 'video',
}

// Dari mana file berasal. Semua masuk ke media_assets.
export enum MediaOrigin {
  GALLERY = 'gallery',
  IMAGE_AI = 'image_ai',
  CANVA = 'canva',
  BACKGROUND_REMOVAL = 'background_removal',
}

export enum PostType {
  POST = 'post',
  STORY = 'story',
  REEL = 'reel',
}

export enum PostScheduleStatus {
  DRAFT = 'draft',
  SCHEDULED = 'scheduled',
  PUBLISHING = 'publishing',
  PUBLISHED = 'published',
  FAILED = 'failed',
}

export enum CommentLabelType {
  POSITIVE = 'positive',
  NEGATIVE = 'negative',
  QUESTION = 'question',
  NEUTRAL = 'neutral',
}

export enum AiJobType {
  GENERATE_IMAGE = 'generate_image',
  REGENERATE_IMAGE = 'regenerate_image',
  REMOVE_BACKGROUND = 'remove_background',
  CAPTION = 'caption',
  SENTIMENT = 'sentiment',
}

export enum AiJobStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

// Opsi layar "Create with AI". Disimpan sebagai teks di ai_jobs.input_json.
export enum AiStyle {
  REALISTIC = 'realistic',
  ILLUSTRATION = 'illustration',
  MINIMAL = 'minimal',
  VIBRANT = 'vibrant',
  PHOTO = 'photo',
  FILMIC = 'filmic',
  MINIMALIST = 'minimalist',
  MOODY = 'moody',
  NEON = 'neon',
  SOFT_FOCUS = 'soft focus',
  ANIME = 'anime',
  OIL_PAINTING = 'oil painting',
  DREAMY = 'dreamy',
  THREE_D = '3d',
  PLAYFUL = 'playful',
  GRADIENT = 'gradient',
  STAINED_GLASS = 'stained glass',
  DOODLE = 'doodle',
  SKETCH = 'sketch',
  MONOLINE = 'monoline',
  LINE_ART = 'line art',
  GEOMETRIC = 'geometric',
  PIXEL_ART = 'pixel art',
  HAND_DRAWN = 'hand drawn',
  CARTOON = 'cartoon',
  CHIBI = 'chibi',
  COMICS = 'comics',
  WATER_COLOR = 'water color',
  SCRAPBOOK = 'scrapbook',
}

export enum AspectRatio {
  SQUARE = '1:1',
  WIDE = '16:9',
  LANDSCAPE = '5:4',
  CLASSIC_LANDSCAPE = '4:3',
  THREE_TWO = '3:2',
  TWO_ONE = '2:1',
  STORY = '9:16',
  PORTRAIT = '4:5',
  CLASSIC_PORTRAIT = '3:4',
  TWO_THREE = '2:3',
  ONE_TWO = '1:2',
}
