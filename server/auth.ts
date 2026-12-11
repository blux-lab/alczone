import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { SquadUser } from '../src/types/app.ts';
import { deleteSession, findValidSession, getUserById, saveSession } from './db.ts';

const SESSION_COOKIE_NAME = 'az_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// Secret stays strictly in server memory; env override supported if provided
const SIGNING_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

// Single-use short-lived WebSocket auth tickets (30s TTL)
const wsTickets = new Map<string, { userId: string; expiresAt: number }>();

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function signSessionId(sessionId: string): string {
  const mac = crypto.createHmac('sha256', SIGNING_SECRET).update(sessionId).digest('hex');
  return `${sessionId}.${mac}`;
}

function verifySignedToken(token: string): string | null {
  const idx = token.lastIndexOf('.');
  if (idx <= 0) return null;
  const sessionId = token.slice(0, idx);
  const providedMac = token.slice(idx + 1);
  const expectedMac = crypto.createHmac('sha256', SIGNING_SECRET).update(sessionId).digest('hex');
  const a = Buffer.from(providedMac, 'hex');
  const b = Buffer.from(expectedMac, 'hex');
  if (a.length !== b.length) return null;
  return crypto.timingSafeEqual(a, b) ? sessionId : null;
}

export function issueSessionCookie(res: Response, userId: string): string {
  const sessionId = crypto.randomBytes(24).toString('hex');
  const expiresAt = Date.now() + SESSION_TTL_MS;
  saveSession(sessionId, userId, expiresAt);
  const signed = signSessionId(sessionId);

  res.cookie(SESSION_COOKIE_NAME, signed, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
    maxAge: SESSION_TTL_MS,
  });

  return signed;
}

export function clearSessionCookie(req: Request, res: Response): void {
  const rawToken = extractTokenFromRequest(req);
  if (rawToken) {
    const sessionId = verifySignedToken(rawToken);
    if (sessionId) {
      deleteSession(sessionId);
    }
  }
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

export function extractTokenFromRequest(req: Request): string | null {
  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return cookieToken;
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

export function authenticateSessionToken(token: string | null): SquadUser | null {
  if (!token) return null;
  const sessionId = verifySignedToken(token);
  if (!sessionId) return null;
  const session = findValidSession(sessionId);
  if (!session) return null;
  const user = getUserById(session.userId);
  if (!user || user.status !== 'active') return null;
  const { passwordHash: _ignored, ...safeUser } = user;
  return safeUser;
}

export function parseCookieString(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = decodeURIComponent(part.slice(eqIdx + 1).trim());
    if (key) out[key] = val;
  }
  return out;
}

export function authenticateWsHandshake(cookieHeader: string | undefined, ticket: string | null): SquadUser | null {
  if (ticket) {
    const entry = wsTickets.get(ticket);
    wsTickets.delete(ticket);
    if (entry && entry.expiresAt >= Date.now()) {
      const user = getUserById(entry.userId);
      if (user && user.status === 'active') {
        const { passwordHash: _ignored, ...safeUser } = user;
        return safeUser;
      }
    }
  }
  const cookies = parseCookieString(cookieHeader);
  const token = cookies[SESSION_COOKIE_NAME] || null;
  return authenticateSessionToken(token);
}

export function createWsTicket(userId: string): string {
  // Prune expired tickets
  const now = Date.now();
  for (const [k, v] of wsTickets.entries()) {
    if (v.expiresAt < now) wsTickets.delete(k);
  }
  const ticket = crypto.randomBytes(24).toString('hex');
  wsTickets.set(ticket, { userId, expiresAt: now + 30_000 });
  return ticket;
}

export interface AuthedRequest extends Request {
  user?: SquadUser;
}

export function verifyCsrfForMutations(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  const requestedWith = req.headers['x-requested-with'];
  if (requestedWith === 'ALCATRAZ-ZONE') {
    next();
    return;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      const parsedOrigin = new URL(origin);
      if (parsedOrigin.host === host) {
        next();
        return;
      }
    } catch {
      // fall through to 403
    }
  }
  res.status(403).json({ error: 'Gecersiz istek kaynagi (CSRF dogrulamasi basarisiz).' });
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractTokenFromRequest(req);
  const user = authenticateSessionToken(token);
  if (!user) {
    res.status(401).json({ error: 'Oturum gecersiz veya suresi dolmus.' });
    return;
  }
  req.user = user;
  next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Bu islem icin yonetici yetkisi gereklidir.' });
    return;
  }
  next();
}

export function sanitizeAvatarUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/assets/')) return trimmed;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed) && trimmed.length <= 250_000) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function generateInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const seg = () => {
    let s = '';
    const bytes = crypto.randomBytes(4);
    for (let i = 0; i < 4; i++) {
      s += chars[bytes[i] % chars.length];
    }
    return s;
  };
  return `AZ-${seg()}-${seg()}`;
}
