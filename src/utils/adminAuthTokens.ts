import { randomBytes, createHash } from 'node:crypto';
import { ADMIN_SESSION_TTL_HOURS } from '../configs/envConfig';

export const SETUP_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

export const SESSION_TTL_MS = sessionTtlMs();

function sessionTtlMs(): number {
  const hours = Number(ADMIN_SESSION_TTL_HOURS);
  const safe = Number.isFinite(hours) && hours > 0 ? hours : 24 * 7;
  return safe * 60 * 60 * 1000;
}

export const ADMIN_SESSION_COOKIE = 'admin_session';

export function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

export function generateToken(): { raw: string; hash: string } {
  const raw = randomBytes(32).toString('base64url');
  return { raw, hash: hashToken(raw) };
}

export function expiresIn(ms: number): Date {
  return new Date(Date.now() + ms);
}
