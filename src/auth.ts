import argon2 from 'argon2';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { db } from './db.js';
import { isProd } from './config.js';

/**
 * Authentifizierung des einzigen Eigentümer-Accounts.
 * Session = signiertes Cookie "sess=ok" (Ein-Nutzer-System, daher genügt das).
 */

const COOKIE = 'sess';
const PRE2FA = 'pre2fa'; // Zwischenstatus: Passwort ok, 2FA noch offen

export async function hashPassword(pw: string): Promise<string> {
  return argon2.hash(pw, { type: argon2.argon2id });
}

export async function verifyPassword(hash: string, pw: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, pw);
  } catch {
    return false;
  }
}

export function ownerExists(): boolean {
  const row = db.prepare('SELECT id FROM owner WHERE id = 1').get();
  return !!row;
}

export function getOwner(): { email: string; password_hash: string } | undefined {
  return db.prepare('SELECT email, password_hash FROM owner WHERE id = 1').get() as
    | { email: string; password_hash: string }
    | undefined;
}

export interface OwnerAuth {
  email: string;
  password_hash: string;
  totp_secret: string | null;
  totp_enabled: number;
  recovery_codes: string | null;
}

export function getOwnerAuth(): OwnerAuth | undefined {
  return db
    .prepare(
      'SELECT email, password_hash, totp_secret, totp_enabled, recovery_codes FROM owner WHERE id = 1',
    )
    .get() as OwnerAuth | undefined;
}

export function is2faEnabled(): boolean {
  const row = db.prepare('SELECT totp_enabled FROM owner WHERE id = 1').get() as
    | { totp_enabled: number }
    | undefined;
  return !!row && row.totp_enabled === 1;
}

// --- Zwischenstatus zwischen Passwort und 2FA-Code ---
export function setPending2FA(reply: FastifyReply): void {
  reply.setCookie(PRE2FA, 'ok', {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    signed: true,
    maxAge: 5 * 60, // 5 Minuten Zeit für den Code
  });
}

export function clearPending2FA(reply: FastifyReply): void {
  reply.clearCookie(PRE2FA, { path: '/' });
}

export function isPending2FA(req: FastifyRequest): boolean {
  const raw = req.cookies[PRE2FA];
  if (!raw) return false;
  const unsigned = req.unsignCookie(raw);
  return unsigned.valid && unsigned.value === 'ok';
}

export function login(reply: FastifyReply): void {
  reply.setCookie(COOKIE, 'ok', {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    signed: true,
    maxAge: 60 * 60 * 12, // 12 Stunden
  });
}

export function logout(reply: FastifyReply): void {
  reply.clearCookie(COOKIE, { path: '/' });
}

export function isAuthenticated(req: FastifyRequest): boolean {
  const raw = req.cookies[COOKIE];
  if (!raw) return false;
  const unsigned = req.unsignCookie(raw);
  return unsigned.valid && unsigned.value === 'ok';
}

/** Fastify preHandler: schützt Eigentümer-Routen. */
export async function requireAuth(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!isAuthenticated(req)) {
    reply.redirect('/login');
  }
}
