import { randomBytes, timingSafeEqual } from 'crypto';
import { Request } from 'express';

export const LOOPBACK_HOST = '127.0.0.1';

const LOOPBACK_NAMES = new Set(['127.0.0.1', '::1', 'localhost']);

/**
 * Whether a bind address or hostname is loopback. Accepts bracketed IPv6
 * (`[::1]`) as Express reports it in `req.hostname`.
 */
export function isLoopbackHost(host: unknown): boolean {
  return typeof host === 'string' && LOOPBACK_NAMES.has(host.replace(/^\[(.*)\]$/, '$1').toLowerCase());
}

/**
 * Whether an Origin header is absent (non-browser clients) or names a
 * loopback host. `null` and malformed origins are rejected.
 */
export function isLoopbackOrigin(origin: unknown): boolean {
  if (origin === undefined) {
    return true;
  }
  try {
    return isLoopbackHost(new URL(String(origin)).hostname);
  } catch {
    return false;
  }
}

export function generateAuthToken(): string {
  return randomBytes(32).toString('hex');
}

/**
 * Token from `Authorization: Bearer <token>`, or the `?token=` query parameter
 * for MCP clients that cannot send custom headers.
 */
export function extractToken(req: Request): string | undefined {
  const match = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
  if (match) {
    return match[1];
  }
  return typeof req.query.token === 'string' ? req.query.token : undefined;
}

export function tokensMatch(provided: string | undefined, expected: string): boolean {
  if (!provided || !expected) {
    return false;
  }
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
