import type { FastifyInstance } from 'fastify';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { db, logEvent } from '../db.js';
import { config } from '../config.js';
import { decryptBuffer, hashToken } from '../crypto.js';
import { resendAccess, resendAccessToEmail } from '../deadman.js';
import { getSetting } from '../settings.js';
import { decodeContact } from '../contacts.js';
import {
  buildRecipientView,
  renderRecipientText,
  exportFilename,
  buildRecipientZip,
  exportBasename,
} from '../releaseData.js';

/**
 * Zugang für Hinterbliebene nach der Freigabe.
 * Der Zugang erfolgt ausschließlich über den geheimen Token aus der E-Mail.
 * Jeder Empfänger sieht NUR die ihm zugeordneten Einträge.
 */

function resolveToken(token: string):
  | { recipientId: number; recipientName: string }
  | null {
  const row = db
    .prepare(
      `SELECT at.id, at.recipient_id, at.expires_at, r.name
         FROM access_tokens at JOIN recipients r ON r.id = at.recipient_id
         WHERE at.token_hash = ?`,
    )
    .get(hashToken(token)) as
    | { id: number; recipient_id: number; expires_at: string; name: string }
    | undefined;
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;
  db.prepare("UPDATE access_tokens SET used_at = datetime('now') WHERE id = ?").run(row.id);
  return { recipientId: row.recipient_id, recipientName: row.name };
}

export async function registerReleaseRoutes(app: FastifyInstance): Promise<void> {
  // Übersicht der für den Empfänger freigegebenen Einträge
  app.get('/zugang/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    const res = resolveToken(token);
    if (!res) {
      return reply.code(403).view('release-invalid.ejs', { title: 'Zugang ungültig', chrome: false });
    }
    logEvent('recipient_access', `Empfänger ${res.recipientId} hat zugegriffen`);

    const view = buildRecipientView(res.recipientId);
    return reply.view('release-view.ejs', {
      title: 'Ihre hinterlegten Informationen',
      chrome: false,
      mainClass: 'release',
      recipientName: res.recipientName,
      ...view,
      fileBase: `/zugang/${token}`,
      preview: false,
    });
  });

  // Textexport aller freigegebenen Daten für den Empfänger
  app.get('/zugang/:token/export', async (req, reply) => {
    const { token } = req.params as { token: string };
    const res = resolveToken(token);
    if (!res) return reply.code(403).send('Zugang ungültig');
    const view = buildRecipientView(res.recipientId);
    const text = renderRecipientText(res.recipientName, view);
    reply.header('Content-Type', 'text/plain; charset=utf-8');
    reply.header(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(exportFilename(res.recipientName))}"`,
    );
    return reply.send(text);
  });

  // Komplett-Export als ZIP (Textzusammenfassung + alle Dateien)
  app.get('/zugang/:token/alles.zip', async (req, reply) => {
    const { token } = req.params as { token: string };
    const res = resolveToken(token);
    if (!res) return reply.code(403).send('Zugang ungültig');
    const buf = await buildRecipientZip(res.recipientId, res.recipientName);
    reply.header('Content-Type', 'application/zip');
    reply.header(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(exportBasename(res.recipientName))}.zip"`,
    );
    return reply.send(buf);
  });

  // Datei-Download für einen Empfänger (Token + Datei-Zugehörigkeit prüfen)
  app.get('/zugang/:token/datei/:fileId', async (req, reply) => {
    const { token, fileId } = req.params as { token: string; fileId: string };
    const res = resolveToken(token);
    if (!res) return reply.code(403).send('Zugang ungültig');

    // Gehört die Datei zu einem Eintrag, der diesem Empfänger zugeordnet ist?
    const file = db
      .prepare(
        `SELECT f.filename, f.mime, f.storage_name
           FROM files f
           JOIN entry_recipients er ON er.entry_id = f.entry_id
           WHERE f.id = ? AND er.recipient_id = ?`,
      )
      .get(Number(fileId), res.recipientId) as
      | { filename: string; mime: string; storage_name: string }
      | undefined;
    if (!file) return reply.code(404).send('Datei nicht gefunden');

    const enc = await readFile(join(config.UPLOAD_DIR, file.storage_name));
    const data = decryptBuffer(enc);
    reply.header('Content-Type', file.mime);
    reply.header('Content-Disposition', `attachment; filename="${encodeURIComponent(file.filename)}"`);
    return reply.send(data);
  });

  // === Verwalter-Portal (Hauptnachlassverwalter) ===
  function validAdmin(token: string): boolean {
    const row = db
      .prepare('SELECT expires_at FROM admin_tokens WHERE token_hash = ?')
      .get(hashToken(token)) as { expires_at: string } | undefined;
    if (!row) return false;
    return new Date(row.expires_at).getTime() >= Date.now();
  }

  function statusList() {
    // Ein Eintrag je benachrichtigtem Empfänger, mit Öffnungs-Status.
    return db
      .prepare(
        `SELECT r.id, r.name, r.email, r.phone, r.phone2, r.address, r.relation,
                r.guardian_name, r.guardian_email, r.guardian_phone,
                MAX(at.used_at) AS used_at, MAX(at.reminder_count) AS reminder_count
           FROM access_tokens at JOIN recipients r ON r.id = at.recipient_id
           GROUP BY r.id ORDER BY r.name`,
      )
      .all() as Record<string, unknown>[];
  }

  function allContacts() {
    const rows = db.prepare('SELECT data_enc FROM contacts ORDER BY sort_name').all() as {
      data_enc: string;
    }[];
    // Nur Koordinaten für den Verwalter – keine vertraulichen "Zu regeln"-Anweisungen.
    return rows.map((r) => {
      const c = decodeContact(r.data_enc);
      return {
        name: c.name,
        organization: c.organization,
        kind: c.kind,
        phone: c.phone,
        email: c.email,
        address: c.address,
      };
    });
  }

  app.get('/verwalter/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    if (!validAdmin(token)) {
      return reply.code(403).view('release-invalid.ejs', { title: 'Zugang ungültig', chrome: false });
    }
    return reply.view('executor.ejs', {
      title: 'Verwalter-Portal',
      chrome: false,
      mainClass: 'release',
      token,
      recipients: statusList(),
      contacts: allContacts(),
      instructions: getSetting('executor_instructions'),
      flash: (req.query as { flash?: string }).flash ?? null,
    });
  });

  app.post('/verwalter/:token/erneut/:recipientId', async (req, reply) => {
    const { token, recipientId } = req.params as { token: string; recipientId: string };
    if (!validAdmin(token)) return reply.code(403).send('Zugang ungültig');
    const ok = await resendAccess(Number(recipientId));
    logEvent('executor_resend', `Verwalter: erneuter Versand an Empfänger ${recipientId}`);
    return reply.redirect(
      `/verwalter/${token}?flash=${encodeURIComponent(ok ? 'Link erneut versendet.' : 'Versand nicht möglich.')}`,
    );
  });

  app.post('/verwalter/:token/senden-an/:recipientId', async (req, reply) => {
    const { token, recipientId } = req.params as { token: string; recipientId: string };
    if (!validAdmin(token)) return reply.code(403).send('Zugang ungültig');
    const email = ((req.body as { email?: string }).email ?? '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return reply.redirect(
        `/verwalter/${token}?flash=${encodeURIComponent('Bitte eine gültige E-Mail-Adresse eingeben.')}`,
      );
    }
    const ok = await resendAccessToEmail(Number(recipientId), email);
    logEvent('executor_resend_custom', `Verwalter: Versand an ${email} (Empfänger ${recipientId})`);
    return reply.redirect(
      `/verwalter/${token}?flash=${encodeURIComponent(ok ? `Link an ${email} versendet.` : 'Versand nicht möglich.')}`,
    );
  });

  app.post('/verwalter/:token/erneut-alle', async (req, reply) => {
    const { token } = req.params as { token: string };
    if (!validAdmin(token)) return reply.code(403).send('Zugang ungültig');
    const open = statusList().filter((r) => !r.used_at);
    for (const r of open) await resendAccess(Number(r.id));
    logEvent('executor_resend', `Verwalter: erneuter Versand an alle offenen (${open.length})`);
    return reply.redirect(
      `/verwalter/${token}?flash=${encodeURIComponent(`Link an ${open.length} offene Person(en) erneut versendet.`)}`,
    );
  });
}
