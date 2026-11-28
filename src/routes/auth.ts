import type { FastifyInstance } from 'fastify';
import { db, logEvent } from '../db.js';
import {
  ownerExists,
  getOwner,
  getOwnerAuth,
  is2faEnabled,
  hashPassword,
  verifyPassword,
  login,
  logout,
  isAuthenticated,
  setPending2FA,
  clearPending2FA,
  isPending2FA,
} from '../auth.js';
import { verifyToken, hashRecoveryCode } from '../totp.js';
import { checkin, getCheckinToken } from '../deadman.js';
import { setSetting } from '../settings.js';
import { currentLang, t } from '../i18n.js';

/** Ersteinrichtung, Login/Logout und der Check-in-Link. */
export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  // --- Ersteinrichtung (nur solange kein Owner existiert) ---
  app.get('/setup', async (req, reply) => {
    if (ownerExists()) return reply.redirect('/login');
    return reply.view('setup.ejs', { title: 'Ersteinrichtung', chrome: false, error: null });
  });

  app.post('/setup', async (req, reply) => {
    if (ownerExists()) return reply.redirect('/login');
    const { email, password, password2, lang } = req.body as Record<string, string>;
    if (lang === 'en' || lang === 'de') setSetting('lang', lang);
    const L = currentLang();
    if (!email || !password || password.length < 10) {
      return reply.view('setup.ejs', {
        title: 'Ersteinrichtung',
        chrome: false,
        error: t(L, 'Bitte E-Mail und ein Passwort mit mindestens 10 Zeichen angeben.'),
      });
    }
    if (password !== password2) {
      return reply.view('setup.ejs', {
        title: 'Ersteinrichtung',
        chrome: false,
        error: t(L, 'Die Passwörter stimmen nicht überein.'),
      });
    }
    const hash = await hashPassword(password);
    db.prepare('INSERT INTO owner (id, email, password_hash) VALUES (1, ?, ?)').run(email, hash);
    db.prepare('UPDATE switch_state SET test_email = ? WHERE id = 1').run(email);
    logEvent('setup', 'Eigentümer-Account angelegt');
    login(reply);
    return reply.redirect('/');
  });

  // --- Login / Logout ---
  app.get('/login', async (req, reply) => {
    if (!ownerExists()) return reply.redirect('/setup');
    if (isAuthenticated(req)) return reply.redirect('/');
    return reply.view('login.ejs', { title: 'Anmelden', chrome: false, error: null });
  });

  app.post('/login', async (req, reply) => {
    const { password } = req.body as Record<string, string>;
    const owner = getOwner();
    if (!owner || !(await verifyPassword(owner.password_hash, password ?? ''))) {
      logEvent('login_failed', '');
      return reply.view('login.ejs', { title: 'Anmelden', chrome: false, error: t(currentLang(), 'Falsches Passwort.') });
    }
    if (is2faEnabled()) {
      setPending2FA(reply);
      return reply.redirect('/login/2fa');
    }
    login(reply);
    logEvent('login', '');
    return reply.redirect('/');
  });

  // --- Zweiter Faktor (nur nach korrektem Passwort erreichbar) ---
  app.get('/login/2fa', async (req, reply) => {
    if (!isPending2FA(req)) return reply.redirect('/login');
    return reply.view('login-2fa.ejs', { title: 'Bestätigung', chrome: false, error: null });
  });

  app.post('/login/2fa', async (req, reply) => {
    if (!isPending2FA(req)) return reply.redirect('/login');
    const { code } = req.body as Record<string, string>;
    const owner = getOwnerAuth();
    if (!owner || !owner.totp_secret) return reply.redirect('/login');

    const input = (code ?? '').trim();
    let ok = verifyToken(owner.totp_secret, input);
    let usedRecovery = false;

    // Alternativ: Wiederherstellungscode
    if (!ok && input) {
      const codes: string[] = owner.recovery_codes ? JSON.parse(owner.recovery_codes) : [];
      const h = hashRecoveryCode(input);
      const idx = codes.indexOf(h);
      if (idx >= 0) {
        codes.splice(idx, 1); // Code ist einmalig – entfernen
        db.prepare('UPDATE owner SET recovery_codes = ? WHERE id = 1').run(JSON.stringify(codes));
        ok = true;
        usedRecovery = true;
      }
    }

    if (!ok) {
      logEvent('2fa_failed', '');
      return reply.view('login-2fa.ejs', {
        title: 'Bestätigung',
        chrome: false,
        error: 'Code ungültig. Bitte erneut versuchen.',
      });
    }

    clearPending2FA(reply);
    login(reply);
    logEvent('login', usedRecovery ? 'mit Wiederherstellungscode' : 'mit 2FA');
    return reply.redirect('/');
  });

  app.post('/logout', async (req, reply) => {
    logout(reply);
    return reply.redirect('/login');
  });

  // --- Check-in-Link ("Ich lebe noch") aus der E-Mail ---
  // Erlaubt ohne Login, aber nur mit dem geheimen Token, damit ein Klick
  // in der Mail genügt und trotzdem niemand den Schalter blockieren kann.
  app.get('/checkin/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    if (token !== getCheckinToken()) {
      return reply.code(403).view('checkin-done.ejs', {
        title: 'Ungültig',
        chrome: false,
        invalid: true,
      });
    }
    checkin();
    return reply.view('checkin-done.ejs', { title: 'Bestätigt', chrome: false, invalid: false });
  });
}
