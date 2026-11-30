export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  TRANSFORM: MediaBinding;
  ASSETS: Fetcher;
  HANDLE: string;
  TURNSTILE_SITE_KEY: string;
  ADMIN_PASSWORD: string;
  SESSION_SECRET: string;
  TURNSTILE_SECRET_KEY: string;
}
