import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { AuthStatus } from '../src/shared/types.ts';

interface SessionEntry {
  jti: string;
  username: string;
  createdAt: number;
  expiresAt: number;
}

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const FALLBACK_SIGNING_KEY = crypto.randomBytes(32);
const revokedTokenIds = new Map<string, number>();

function getSigningKey(): Buffer {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return crypto.createHash('sha256').update(configured, 'utf8').digest();
  }
  return FALLBACK_SIGNING_KEY;
}

function pruneRevocations(): void {
  const now = Date.now();
  for (const [jti, expiresAt] of revokedTokenIds.entries()) {
    if (expiresAt <= now) {
      revokedTokenIds.delete(jti);
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasswordHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = crypto.scryptSync(password, salt, expected.length);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function verifyPlainSecretTimingSafe(input: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(input, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

export function getEnvAdminPassword(): string | null {
  const value = process.env.ADMIN_PASSWORD;
  if (typeof value === 'string' && value.trim().length > 0) {
    return value;
  }
  return null;
}

function signTokenPayload(payloadB64: string): string {
  return crypto
    .createHmac('sha256', getSigningKey())
    .update(payloadB64, 'utf8')
    .digest('base64url');
}

function verifyAndDecodeToken(token: string): SessionEntry | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, signatureB64] = parts;
  if (!payloadB64 || !signatureB64) return null;

  const expectedSig = signTokenPayload(payloadB64);
  const actualBuf = Buffer.from(signatureB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (actualBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(actualBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as Partial<SessionEntry>;
    if (
      typeof parsed.jti !== 'string' ||
      typeof parsed.username !== 'string' ||
      typeof parsed.createdAt !== 'number' ||
      typeof parsed.expiresAt !== 'number'
    ) {
      return null;
    }
    if (parsed.expiresAt <= Date.now()) return null;
    if (revokedTokenIds.has(parsed.jti)) return null;
    return {
      jti: parsed.jti,
      username: parsed.username,
      createdAt: parsed.createdAt,
      expiresAt: parsed.expiresAt,
    };
  } catch {
    return null;
  }
}

export function createSession(username: string): string {
  pruneRevocations();
  const now = Date.now();
  const payload: SessionEntry = {
    jti: crypto.randomBytes(16).toString('base64url'),
    username,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signTokenPayload(payloadB64);
  return `${payloadB64}.${sig}`;
}

export function revokeSession(token: string): void {
  pruneRevocations();
  const entry = verifyAndDecodeToken(token);
  if (entry) {
    revokedTokenIds.set(entry.jti, entry.expiresAt);
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function getSessionFromRequest(req: Request): SessionEntry | null {
  pruneRevocations();
  const token = extractBearerToken(req);
  if (!token) return null;
  return verifyAndDecodeToken(token);
}

export function getAuthStatus(req: Request, storedAdminHash: string | null): AuthStatus {
  const envPass = getEnvAdminPassword();
  const session = getSessionFromRequest(req);
  return {
    authenticated: Boolean(session),
    setupRequired: !envPass && !storedAdminHash,
    envOverrideActive: Boolean(envPass),
    username: session ? session.username : null,
  };
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const session = getSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: 'Administrator authentication required.' });
    return;
  }
  (req as Request & { adminUser?: string }).adminUser = session.username;
  next();
}
