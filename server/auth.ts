import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { AuthStatus } from '../src/shared/types.ts';

interface SessionEntry {
  token: string;
  username: string;
  createdAt: number;
  expiresAt: number;
}

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const sessions = new Map<string, SessionEntry>();

function pruneSessions() {
  const now = Date.now();
  for (const [token, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) {
      sessions.delete(token);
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

export function createSession(username: string): string {
  pruneSessions();
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  sessions.set(token, {
    token,
    username,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  });
  return token;
}

export function revokeSession(token: string): void {
  sessions.delete(token);
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function getSessionFromRequest(req: Request): SessionEntry | null {
  pruneSessions();
  const token = extractBearerToken(req);
  if (!token) return null;
  const entry = sessions.get(token);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return entry;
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
