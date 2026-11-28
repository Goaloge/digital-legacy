import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { writeFile, unlink, readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { db, logEvent } from '../db.js';
import { config } from '../config.js';
import { requireAuth, getOwnerAuth, is2faEnabled, verifyPassword } from '../auth.js';
import {
  generateSecret,
  otpauthURL,
  verifyToken,
  generateRecoveryCodes,
  hashRecoveryCode,
} from '../totp.js';
import QRCode from 'qrcode';
import { encrypt, decrypt, encryptBuffer, decryptBuffer } from '../crypto.js';
import {
  buildRecipientView,
  renderRecipientText,
  exportFilename,
  buildRecipientZip,
  exportBasename,
} from '../releaseData.js';
import { emptyContact, encodeContact, decodeContact, type Contact } from '../contacts.js';
import { emptyBequest, encodeBequest, decodeBequest, type Bequest } from '../bequests.js';
import {
  getState,
  daysSinceCheckin,
  checkin,
  setPaused,
  setTestEmail,
  sendTest,
  triggerRelease,
  getCheckinToken,
  startTestPortal,
  stopTestPortal,
  isTestMode,
} from '../deadman.js';
import { verifySmtp } from '../mailer.js';
import { getAllSettings, setSetting, DEFAULT_RELEASE_BODY } from '../settings.js';

import {
  getCategoryMap,
  getCategoryList,
  addCategory,
  renameCategory,
  deleteCategory,
} from '../categories.js';

mkdirSync(config.UPLOAD_DIR, { recursive: true });

interface EntryRow {
  id: number;
  category: string;
  title: string;
  username_enc: string | null;
  password_enc: string | null;
  secret_enc: string | null;
  links_enc: string | null;
  updated_at: string;
}

export async function registerAppRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', async (req, reply) => {
    // Alle Routen in dieser Datei erfordern Login (Ausnahmen sind /release & /auth).
    if (req.url.startsWith('/public/')) return;
    await requireAuth(req, reply);
  });

  // --- Dashboard ---
  app.get('/', async (req, reply) => {
    const state = getState();
    const entryCount = (db.prepare('SELECT COUNT(*) c FROM entries').get() as { c: number }).c;
    const recipientCount = (
      db.prepare('SELECT COUNT(*) c FROM recipients').get() as { c: number }
    ).c;
    const unassigned = (
      db
        .prepare(
          `SELECT COUNT(*) c FROM entries e
             WHERE NOT EXISTS (SELECT 1 FROM entry_recipients er WHERE er.entry_id = e.id)`,
        )
        .get() as { c: number }
    ).c;
    return reply.view('dashboard.ejs', {
      title: 'Übersicht',
      state,
      days: daysSinceCheckin(),
      cfg: config,
      entryCount,
      recipientCount,
      unassigned,
      checkinToken: getCheckinToken(),
      baseUrl: config.BASE_URL,
    });
  });

  // "Ich lebe noch" aus der App
  app.post('/checkin', async (req, reply) => {
    checkin();
    return reply.redirect('/');
  });

  // --- Einträge: Liste ---
  app.get('/eintraege', async (req, reply) => {
    const entries = db
      .prepare('SELECT id, category, title, updated_at FROM entries ORDER BY category, title')
      .all() as EntryRow[];
    const recByEntry = db
      .prepare(
        `SELECT er.entry_id, r.name FROM entry_recipients er
           JOIN recipients r ON r.id = er.recipient_id`,
      )
      .all() as { entry_id: number; name: string }[];
    return reply.view('entries.ejs', {
      title: 'Einträge',
      entries,
      categories: getCategoryMap(),
      recByEntry,
    });
  });

  // --- Eintrag: Formular (neu/bearbeiten) ---
  app.get('/eintraege/neu', async (req, reply) => {
    const recipients = db.prepare('SELECT id, name FROM recipients ORDER BY name').all();
    return reply.view('entry-form.ejs', {
      title: 'Neuer Eintrag',
      categories: getCategoryMap(),
      recipients,
      entry: null,
      username: '',
      password: '',
      secret: '',
      links: '',
      assigned: [] as number[],
      files: [] as unknown[],
    });
  });

  app.get('/eintraege/:id', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const entry = db.prepare('SELECT * FROM entries WHERE id = ?').get(id) as EntryRow | undefined;
    if (!entry) return reply.code(404).send('Nicht gefunden');
    const recipients = db.prepare('SELECT id, name FROM recipients ORDER BY name').all();
    const assigned = (
      db.prepare('SELECT recipient_id FROM entry_recipients WHERE entry_id = ?').all(id) as {
        recipient_id: number;
      }[]
    ).map((r) => r.recipient_id);
    const files = db
      .prepare('SELECT id, filename, size FROM files WHERE entry_id = ?')
      .all(id);
    return reply.view('entry-form.ejs', {
      title: 'Eintrag bearbeiten',
      categories: getCategoryMap(),
      recipients,
      entry,
      username: entry.username_enc ? decrypt(entry.username_enc) : '',
      password: entry.password_enc ? decrypt(entry.password_enc) : '',
      secret: entry.secret_enc ? decrypt(entry.secret_enc) : '',
      links: entry.links_enc ? decrypt(entry.links_enc) : '',
      assigned,
      files,
    });
  });

  // --- Eintrag speichern (neu oder Update) inkl. Datei-Upload ---
  app.post('/eintraege/speichern', async (req, reply) => {
    const parts = req.parts();
    let id: number | null = null;
    let category = 'account';
    let title = '';
    let username = '';
    let password = '';
    let secret = '';
    let links = '';
    const recipientIds: number[] = [];
    const uploads: { filename: string; mime: string; data: Buffer }[] = [];

    for await (const part of parts) {
      if (part.type === 'file') {
        // Wichtig: den Datenstrom IMMER lesen, auch wenn kein Datei ausgewählt
        // wurde (leeres Feld) – sonst blockiert das Multipart-Parsen und das
        // Speichern schlägt fehl.
        const data = await part.toBuffer();
        if (part.filename && data.length > 0) {
          uploads.push({ filename: part.filename, mime: part.mimetype, data });
        }
      } else {
        const v = part.value as string;
        switch (part.fieldname) {
          case 'id':
            id = v ? Number(v) : null;
            break;
          case 'category':
            category = v;
            break;
          case 'title':
            title = v;
            break;
          case 'username':
            username = v;
            break;
          case 'password':
            password = v;
            break;
          case 'secret':
            secret = v;
            break;
          case 'links':
            links = v;
            break;
          case 'recipients':
            if (v) recipientIds.push(Number(v));
            break;
        }
      }
    }

    if (!title.trim()) return reply.code(400).send('Titel fehlt');

    const usernameEnc = username.trim() ? encrypt(username) : null;
    const passwordEnc = password.trim() ? encrypt(password) : null;
    const secretEnc = secret.trim() ? encrypt(secret) : null;
    const linksEnc = links.trim() ? encrypt(links) : null;

    if (id) {
      db.prepare(
        `UPDATE entries SET category=?, title=?, username_enc=?, password_enc=?, secret_enc=?, links_enc=?, updated_at=datetime('now') WHERE id=?`,
      ).run(category, title, usernameEnc, passwordEnc, secretEnc, linksEnc, id);
    } else {
      const res = db
        .prepare(
          'INSERT INTO entries (category, title, username_enc, password_enc, secret_enc, links_enc) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(category, title, usernameEnc, passwordEnc, secretEnc, linksEnc);
      id = Number(res.lastInsertRowid);
    }

    // Zuordnungen neu setzen
    db.prepare('DELETE FROM entry_recipients WHERE entry_id = ?').run(id);
    const insRec = db.prepare(
      'INSERT OR IGNORE INTO entry_recipients (entry_id, recipient_id) VALUES (?, ?)',
    );
    for (const rid of recipientIds) insRec.run(id, rid);

    // Dateien verschlüsselt ablegen
    for (const up of uploads) {
      const storageName = randomUUID();
      const enc = encryptBuffer(up.data);
      await writeFile(join(config.UPLOAD_DIR, storageName), enc);
      db.prepare(
        'INSERT INTO files (entry_id, filename, mime, size, storage_name) VALUES (?, ?, ?, ?, ?)',
      ).run(id, up.filename, up.mime, up.data.length, storageName);
    }

    logEvent('entry_saved', `Eintrag ${id} gespeichert`);
    return reply.redirect('/eintraege');
  });

  // --- Eintrag löschen ---
  app.post('/eintraege/:id/loeschen', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const files = db.prepare('SELECT storage_name FROM files WHERE entry_id = ?').all(id) as {
      storage_name: string;
    }[];
    for (const f of files) {
      await unlink(join(config.UPLOAD_DIR, f.storage_name)).catch(() => {});
    }
    db.prepare('DELETE FROM entries WHERE id = ?').run(id);
    logEvent('entry_deleted', `Eintrag ${id} gelöscht`);
    return reply.redirect('/eintraege');
  });

  // --- Datei löschen ---
  app.post('/dateien/:id/loeschen', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const file = db.prepare('SELECT entry_id, storage_name FROM files WHERE id = ?').get(id) as
      | { entry_id: number; storage_name: string }
      | undefined;
    if (file) {
      await unlink(join(config.UPLOAD_DIR, file.storage_name)).catch(() => {});
      db.prepare('DELETE FROM files WHERE id = ?').run(id);
    }
    return reply.redirect(`/eintraege/${file?.entry_id ?? ''}`);
  });

  // --- Empfänger ---
  app.get('/empfaenger', async (req, reply) => {
    const recipients = db
      .prepare(
        `SELECT r.*, (SELECT COUNT(*) FROM entry_recipients er WHERE er.recipient_id = r.id) AS entry_count
           FROM recipients r ORDER BY r.name`,
      )
      .all();
    return reply.view('recipients.ejs', { title: 'Hinterbliebene', recipients });
  });

  app.get('/empfaenger/neu', async (req, reply) => {
    return reply.view('recipient-form.ejs', {
      title: 'Neue Person',
      recipient: null,
      error: null,
    });
  });

  app.get('/empfaenger/:id', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const recipient = db.prepare('SELECT * FROM recipients WHERE id = ?').get(id);
    if (!recipient) return reply.code(404).send('Nicht gefunden');
    return reply.view('recipient-form.ejs', {
      title: 'Person bearbeiten',
      recipient,
      error: null,
    });
  });

  app.post('/empfaenger/speichern', async (req, reply) => {
    const b = req.body as Record<string, string>;
    const name = (b.name ?? '').trim();
    const email = (b.email ?? '').trim();
    const guardianEmail = (b.guardian_email ?? '').trim();
    if (!name) {
      return reply.view('recipient-form.ejs', {
        title: b.id ? 'Person bearbeiten' : 'Neue Person',
        recipient: b,
        error: 'Bitte einen Namen angeben.',
      });
    }
    // Damit die Freigabe zustellbar ist: mindestens eine E-Mail (eigene oder des Bevollmächtigten).
    if (!email && !guardianEmail) {
      return reply.view('recipient-form.ejs', {
        title: b.id ? 'Person bearbeiten' : 'Neue Person',
        recipient: b,
        error: 'Bitte mindestens eine E-Mail-Adresse angeben – entweder der Person selbst oder des Bevollmächtigten (z. B. bei Minderjährigen).',
      });
    }
    const isMinor = b.is_minor ? 1 : 0;
    const vals = [
      name,
      email,
      (b.relation ?? '').trim(),
      (b.address ?? '').trim(),
      (b.phone ?? '').trim(),
      (b.phone2 ?? '').trim(),
      isMinor,
      (b.guardian_name ?? '').trim(),
      guardianEmail,
      (b.guardian_phone ?? '').trim(),
    ];
    if (b.id) {
      db.prepare(
        `UPDATE recipients SET name=?, email=?, relation=?, address=?, phone=?, phone2=?, is_minor=?,
           guardian_name=?, guardian_email=?, guardian_phone=? WHERE id=?`,
      ).run(...vals, Number(b.id));
    } else {
      db.prepare(
        `INSERT INTO recipients (name, email, relation, address, phone, phone2, is_minor,
           guardian_name, guardian_email, guardian_phone) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(...vals);
    }
    return reply.redirect('/empfaenger');
  });

  app.post('/empfaenger/:id/loeschen', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    db.prepare('DELETE FROM recipients WHERE id = ?').run(id);
    return reply.redirect('/empfaenger');
  });

  // --- Totmannschalter-Einstellungen & Test ---
  app.get('/schalter', async (req, reply) => {
    const state = getState();
    const smtp = await verifySmtp();
    const log = db
      .prepare('SELECT at, event, detail FROM audit_log ORDER BY id DESC LIMIT 25')
      .all();
    return reply.view('switch.ejs', {
      title: 'Totmannschalter',
      state,
      days: daysSinceCheckin(),
      cfg: config,
      smtp,
      log,
      flash: (req.query as { flash?: string }).flash ?? null,
    });
  });

  app.post('/schalter/test', async (req, reply) => {
    const { test_email } = req.body as Record<string, string>;
    if (test_email?.trim()) setTestEmail(test_email.trim());
    const res = await sendTest();
    return reply.redirect(`/schalter?flash=${encodeURIComponent(res.message)}`);
  });

  app.post('/schalter/pause', async (req, reply) => {
    const state = getState();
    setPaused(!state.paused);
    return reply.redirect('/schalter');
  });

  // Manuelle Sofort-Freigabe (mit Bedacht – z. B. für kontrollierten Test)
  app.post('/schalter/freigabe', async (req, reply) => {
    await triggerRelease();
    return reply.redirect('/schalter?flash=Freigabe+manuell+ausgel%C3%B6st');
  });

  // --- Einstellungen (E-Mail-Briefköpfe / Bezeichnung) ---
  app.get('/einstellungen', async (req, reply) => {
    return reply.view('settings.ejs', {
      title: 'Einstellungen',
      settings: getAllSettings(),
      mailAddr: config.MAIL_FROM,
      baseUrl: config.BASE_URL,
      testMode: isTestMode(),
      testEmail: getState().test_email ?? '',
      flash: (req.query as { flash?: string }).flash ?? null,
    });
  });

  app.post('/einstellungen', async (req, reply) => {
    const b = req.body as Record<string, string>;
    setSetting('brand_name', (b.brand_name ?? '').trim() || 'Digitaler Nachlass');
    setSetting('mail_from_name', (b.mail_from_name ?? '').trim() || 'Digitaler Nachlass');
    setSetting('mail_greeting', (b.mail_greeting ?? '').trim());
    setSetting('mail_footer', (b.mail_footer ?? '').trim());
    setSetting('release_subject', (b.release_subject ?? '').trim() || 'Wichtige Informationen wurden für Sie hinterlegt');
    setSetting('release_body', (b.release_body ?? '').trim() || DEFAULT_RELEASE_BODY);
    logEvent('settings_saved', 'E-Mail-/Briefkopf-Einstellungen geändert');
    return reply.redirect('/einstellungen?flash=Einstellungen+gespeichert');
  });

  // Vorschau der Verwalteransicht (nur eingeloggt)
  app.get('/verwalter-vorschau', async (req, reply) => {
    const rows = db
      .prepare(
        `SELECT r.id, r.name, r.email, r.phone, r.phone2, r.address, r.relation,
                r.guardian_name, r.guardian_email, r.guardian_phone
           FROM recipients r
           WHERE r.id IN (SELECT recipient_id FROM entry_recipients
                          UNION SELECT recipient_id FROM contact_recipients
                          UNION SELECT recipient_id FROM bequest_recipients)
           ORDER BY r.name`,
      )
      .all() as Record<string, unknown>[];
    const recipients = rows.map((r) => ({ ...r, used_at: null, reminder_count: 0 }));
    const contactRows = db.prepare('SELECT data_enc FROM contacts ORDER BY sort_name').all() as {
      data_enc: string;
    }[];
    const contacts = contactRows.map((cr) => {
      const c = decodeContact(cr.data_enc);
      return {
        name: c.name,
        organization: c.organization,
        kind: c.kind,
        phone: c.phone,
        email: c.email,
        address: c.address,
      };
    });
    return reply.view('executor.ejs', {
      title: 'Vorschau Verwalter-Portal',
      chrome: false,
      mainClass: 'release',
      token: '',
      recipients,
      contacts,
      instructions: getAllSettings().executor_instructions,
      flash: null,
      preview: true,
    });
  });

  // Oberflächensprache umschalten
  app.post('/einstellungen/sprache', async (req, reply) => {
    const lang = (req.body as { lang?: string }).lang;
    if (lang === 'de' || lang === 'en') setSetting('lang', lang);
    return reply.redirect('/einstellungen');
  });

  // Testbetrieb des Verwalter-Portals starten (alle Mails an Test-Adresse)
  app.post('/verwalter-test/start', async (req, reply) => {
    const email = ((req.body as { test_email?: string }).test_email ?? '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return reply.redirect('/einstellungen?flash=' + encodeURIComponent('Bitte gültige Test-Adresse angeben.') + '#verwalter');
    }
    await startTestPortal(email);
    return reply.redirect(
      '/einstellungen?flash=' +
        encodeURIComponent(`Testbetrieb aktiv. Der Verwalter-Link wurde an ${email} gesendet – dort öffnen und ausprobieren.`) +
        '#verwalter',
    );
  });

  app.post('/verwalter-test/stop', async (req, reply) => {
    stopTestPortal();
    return reply.redirect('/einstellungen?flash=' + encodeURIComponent('Testbetrieb beendet, Test-Zugänge entfernt.') + '#verwalter');
  });

  // Hauptnachlassverwalter speichern
  app.post('/einstellungen/verwalter', async (req, reply) => {
    const b = req.body as Record<string, string>;
    setSetting('executor_name', (b.executor_name ?? '').trim());
    setSetting('executor_email', (b.executor_email ?? '').trim());
    setSetting('executor_phone', (b.executor_phone ?? '').trim());
    setSetting('executor_instructions', (b.executor_instructions ?? '').trim());
    logEvent('executor_saved', 'Nachlassverwalter geändert');
    return reply.redirect('/einstellungen?flash=Verwalter+gespeichert#verwalter');
  });

  // --- Sicherheit: Zwei-Faktor-Authentifizierung ---
  app.get('/sicherheit', async (req, reply) => {
    return reply.view('security.ejs', {
      title: 'Sicherheit',
      enabled: is2faEnabled(),
      flash: (req.query as { flash?: string }).flash ?? null,
    });
  });

  // 2FA-Einrichtung starten: Secret erzeugen und QR-Code anzeigen
  app.post('/sicherheit/2fa/start', async (req, reply) => {
    if (is2faEnabled()) return reply.redirect('/sicherheit');
    const owner = getOwnerAuth();
    if (!owner) return reply.redirect('/login');
    const secret = generateSecret();
    db.prepare('UPDATE owner SET totp_secret = ?, totp_enabled = 0 WHERE id = 1').run(secret);
    const url = otpauthURL(secret, owner.email);
    const qr = await QRCode.toDataURL(url, { margin: 1, width: 220 });
    return reply.view('security-setup.ejs', { title: '2FA einrichten', secret, qr, error: null });
  });

  // 2FA-Einrichtung bestätigen: Code prüfen, aktivieren, Wiederherstellungscodes zeigen
  app.post('/sicherheit/2fa/confirm', async (req, reply) => {
    const owner = getOwnerAuth();
    if (!owner || !owner.totp_secret) return reply.redirect('/sicherheit');
    const { code } = req.body as Record<string, string>;
    if (!verifyToken(owner.totp_secret, (code ?? '').trim())) {
      const url = otpauthURL(owner.totp_secret, owner.email);
      const qr = await QRCode.toDataURL(url, { margin: 1, width: 220 });
      return reply.view('security-setup.ejs', {
        title: '2FA einrichten',
        secret: owner.totp_secret,
        qr,
        error: 'Code stimmt nicht. Bitte den aktuell angezeigten 6-stelligen Code eingeben.',
      });
    }
    const codes = generateRecoveryCodes();
    const hashed = JSON.stringify(codes.map(hashRecoveryCode));
    db.prepare('UPDATE owner SET totp_enabled = 1, recovery_codes = ? WHERE id = 1').run(hashed);
    logEvent('2fa_enabled', '');
    return reply.view('security-codes.ejs', { title: 'Wiederherstellungscodes', codes });
  });

  // 2FA deaktivieren (Passwort erforderlich)
  app.post('/sicherheit/2fa/disable', async (req, reply) => {
    const owner = getOwnerAuth();
    if (!owner) return reply.redirect('/login');
    const { password } = req.body as Record<string, string>;
    if (!(await verifyPassword(owner.password_hash, password ?? ''))) {
      return reply.view('security.ejs', {
        title: 'Sicherheit',
        enabled: is2faEnabled(),
        flash: null,
        error: 'Falsches Passwort – 2FA wurde NICHT deaktiviert.',
      });
    }
    db.prepare(
      'UPDATE owner SET totp_enabled = 0, totp_secret = NULL, recovery_codes = NULL WHERE id = 1',
    ).run();
    logEvent('2fa_disabled', '');
    return reply.redirect('/sicherheit?flash=Zwei-Faktor-Authentifizierung+deaktiviert');
  });

  // --- Kategorien verwalten ---
  app.get('/kategorien', async (req, reply) => {
    const q = req.query as { flash?: string; error?: string };
    return reply.view('categories.ejs', {
      title: 'Kategorien',
      categories: getCategoryList(),
      flash: q.flash ?? null,
      error: q.error ?? null,
    });
  });

  app.post('/kategorien/neu', async (req, reply) => {
    const { label } = req.body as Record<string, string>;
    if (!label?.trim()) return reply.redirect('/kategorien?error=Bitte+eine+Bezeichnung+eingeben.');
    addCategory(label);
    logEvent('category_added', label.trim());
    return reply.redirect('/kategorien?flash=Kategorie+hinzugef%C3%BCgt');
  });

  app.post('/kategorien/:key/umbenennen', async (req, reply) => {
    const key = (req.params as { key: string }).key;
    const { label } = req.body as Record<string, string>;
    if (label?.trim()) renameCategory(key, label);
    return reply.redirect('/kategorien?flash=Umbenannt');
  });

  app.post('/kategorien/:key/loeschen', async (req, reply) => {
    const key = (req.params as { key: string }).key;
    const err = deleteCategory(key);
    if (err) return reply.redirect('/kategorien?error=' + encodeURIComponent(err));
    logEvent('category_deleted', key);
    return reply.redirect('/kategorien?flash=Kategorie+gel%C3%B6scht');
  });

  // --- Persönliche Gegenstände ---
  app.get('/gegenstaende', async (req, reply) => {
    const rows = db.prepare('SELECT id, data_enc FROM bequests ORDER BY sort_name').all() as {
      id: number;
      data_enc: string;
    }[];
    const bequests = rows.map((r) => {
      const b = decodeBequest(r.data_enc);
      const recs = db
        .prepare(
          `SELECT rec.name FROM bequest_recipients br
             JOIN recipients rec ON rec.id = br.recipient_id WHERE br.bequest_id = ?`,
        )
        .all(r.id) as { name: string }[];
      return { id: r.id, ...b, recipients: recs.map((x) => x.name) };
    });
    return reply.view('bequests.ejs', { title: 'Persönliche Gegenstände', bequests });
  });

  app.get('/gegenstaende/neu', async (req, reply) => {
    const recipients = db.prepare('SELECT id, name FROM recipients ORDER BY name').all();
    return reply.view('bequest-form.ejs', {
      title: 'Neuer Gegenstand',
      bequest: emptyBequest(),
      bequestId: null,
      recipients,
      assigned: [] as number[],
    });
  });

  app.get('/gegenstaende/:id', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const row = db.prepare('SELECT data_enc FROM bequests WHERE id = ?').get(id) as
      | { data_enc: string }
      | undefined;
    if (!row) return reply.code(404).send('Nicht gefunden');
    const recipients = db.prepare('SELECT id, name FROM recipients ORDER BY name').all();
    const assigned = (
      db.prepare('SELECT recipient_id FROM bequest_recipients WHERE bequest_id = ?').all(id) as {
        recipient_id: number;
      }[]
    ).map((r) => r.recipient_id);
    return reply.view('bequest-form.ejs', {
      title: 'Gegenstand bearbeiten',
      bequest: decodeBequest(row.data_enc),
      bequestId: id,
      recipients,
      assigned,
    });
  });

  app.post('/gegenstaende/speichern', async (req, reply) => {
    const b = req.body as Record<string, string | string[]>;
    const str = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');
    const bequest: Bequest = {
      name: str(b.name).trim(),
      description: str(b.description).trim(),
      location: str(b.location).trim(),
      note: str(b.note).trim(),
    };
    if (!bequest.name) return reply.code(400).send('Bitte eine Bezeichnung angeben.');
    const dataEnc = encodeBequest(bequest);
    const idRaw = str(b.id);
    let id = idRaw ? Number(idRaw) : null;
    if (id) {
      db.prepare('UPDATE bequests SET data_enc = ?, sort_name = ? WHERE id = ?').run(
        dataEnc,
        bequest.name.toLowerCase(),
        id,
      );
    } else {
      const res = db
        .prepare('INSERT INTO bequests (data_enc, sort_name) VALUES (?, ?)')
        .run(dataEnc, bequest.name.toLowerCase());
      id = Number(res.lastInsertRowid);
    }
    db.prepare('DELETE FROM bequest_recipients WHERE bequest_id = ?').run(id);
    const rec = b.recipients;
    const recipientIds = Array.isArray(rec) ? rec : rec ? [rec] : [];
    const insRec = db.prepare(
      'INSERT OR IGNORE INTO bequest_recipients (bequest_id, recipient_id) VALUES (?, ?)',
    );
    for (const rid of recipientIds) insRec.run(id, Number(rid));
    logEvent('bequest_saved', `Gegenstand ${id} gespeichert`);
    return reply.redirect('/gegenstaende');
  });

  app.post('/gegenstaende/:id/loeschen', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    db.prepare('DELETE FROM bequests WHERE id = ?').run(id);
    logEvent('bequest_deleted', `Gegenstand ${id} gelöscht`);
    return reply.redirect('/gegenstaende');
  });

  // --- Vorschau: so sieht ein Hinterbliebener seine Seite (ohne Freigabe) ---
  app.get('/vorschau/:recipientId', async (req, reply) => {
    const rid = Number((req.params as { recipientId: string }).recipientId);
    const recipient = db.prepare('SELECT name FROM recipients WHERE id = ?').get(rid) as
      | { name: string }
      | undefined;
    if (!recipient) return reply.code(404).send('Empfänger nicht gefunden');

    const view = buildRecipientView(rid);
    return reply.view('release-view.ejs', {
      title: `Vorschau: ${recipient.name}`,
      chrome: false,
      mainClass: 'release',
      recipientName: recipient.name,
      ...view,
      fileBase: `/vorschau/${rid}`,
      preview: true,
    });
  });

  // Textexport in der Vorschau (nur eingeloggt)
  app.get('/vorschau/:recipientId/export', async (req, reply) => {
    const rid = Number((req.params as { recipientId: string }).recipientId);
    const recipient = db.prepare('SELECT name FROM recipients WHERE id = ?').get(rid) as
      | { name: string }
      | undefined;
    if (!recipient) return reply.code(404).send('Empfänger nicht gefunden');
    const view = buildRecipientView(rid);
    const text = renderRecipientText(recipient.name, view);
    reply.header('Content-Type', 'text/plain; charset=utf-8');
    reply.header(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(exportFilename(recipient.name))}"`,
    );
    return reply.send(text);
  });

  // Komplett-Export als ZIP in der Vorschau (nur eingeloggt)
  app.get('/vorschau/:recipientId/alles.zip', async (req, reply) => {
    const rid = Number((req.params as { recipientId: string }).recipientId);
    const recipient = db.prepare('SELECT name FROM recipients WHERE id = ?').get(rid) as
      | { name: string }
      | undefined;
    if (!recipient) return reply.code(404).send('Empfänger nicht gefunden');
    const buf = await buildRecipientZip(rid, recipient.name);
    reply.header('Content-Type', 'application/zip');
    reply.header(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(exportBasename(recipient.name))}.zip"`,
    );
    return reply.send(buf);
  });

  // Datei-Download in der Vorschau (nur eingeloggt, prüft Zugehörigkeit)
  app.get('/vorschau/:recipientId/datei/:fileId', async (req, reply) => {
    const { recipientId, fileId } = req.params as { recipientId: string; fileId: string };
    const file = db
      .prepare(
        `SELECT f.filename, f.mime, f.storage_name
           FROM files f
           JOIN entry_recipients er ON er.entry_id = f.entry_id
           WHERE f.id = ? AND er.recipient_id = ?`,
      )
      .get(Number(fileId), Number(recipientId)) as
      | { filename: string; mime: string; storage_name: string }
      | undefined;
    if (!file) return reply.code(404).send('Datei nicht gefunden');

    const enc = await readFile(join(config.UPLOAD_DIR, file.storage_name));
    const data = decryptBuffer(enc);
    reply.header('Content-Type', file.mime);
    reply.header(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(file.filename)}"`,
    );
    return reply.send(data);
  });

  // --- Adressbuch (Kontakte, die im Nachlassfall zu benachrichtigen sind) ---
  app.get('/kontakte', async (req, reply) => {
    const rows = db.prepare('SELECT id, data_enc FROM contacts ORDER BY sort_name').all() as {
      id: number;
      data_enc: string;
    }[];
    const contacts = rows.map((r) => {
      const c = decodeContact(r.data_enc);
      const recCount = (
        db
          .prepare('SELECT COUNT(*) c FROM contact_recipients WHERE contact_id = ?')
          .get(r.id) as { c: number }
      ).c;
      return { id: r.id, ...c, recCount };
    });
    return reply.view('contacts.ejs', { title: 'Adressbuch', contacts });
  });

  app.get('/kontakte/neu', async (req, reply) => {
    const recipients = db.prepare('SELECT id, name FROM recipients ORDER BY name').all();
    return reply.view('contact-form.ejs', {
      title: 'Neuer Kontakt',
      contact: emptyContact(),
      contactId: null,
      recipients,
      assigned: [] as number[],
    });
  });

  app.get('/kontakte/:id', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const row = db.prepare('SELECT data_enc FROM contacts WHERE id = ?').get(id) as
      | { data_enc: string }
      | undefined;
    if (!row) return reply.code(404).send('Nicht gefunden');
    const recipients = db.prepare('SELECT id, name FROM recipients ORDER BY name').all();
    const assigned = (
      db.prepare('SELECT recipient_id FROM contact_recipients WHERE contact_id = ?').all(id) as {
        recipient_id: number;
      }[]
    ).map((r) => r.recipient_id);
    return reply.view('contact-form.ejs', {
      title: 'Kontakt bearbeiten',
      contact: decodeContact(row.data_enc),
      contactId: id,
      recipients,
      assigned,
    });
  });

  app.post('/kontakte/speichern', async (req, reply) => {
    const b = req.body as Record<string, string | string[]>;
    const str = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');
    const contact: Contact = {
      name: str(b.name).trim(),
      organization: str(b.organization).trim(),
      kind: str(b.kind).trim(),
      phone: str(b.phone).trim(),
      email: str(b.email).trim(),
      address: str(b.address).trim(),
      instructions: str(b.instructions).trim(),
    };
    if (!contact.name && !contact.organization) {
      return reply.code(400).send('Bitte mindestens Name oder Organisation angeben.');
    }
    const sortName = (contact.name || contact.organization).toLowerCase();
    const dataEnc = encodeContact(contact);

    const idRaw = str(b.id);
    let id = idRaw ? Number(idRaw) : null;
    if (id) {
      db.prepare('UPDATE contacts SET data_enc = ?, sort_name = ? WHERE id = ?').run(
        dataEnc,
        sortName,
        id,
      );
    } else {
      const res = db
        .prepare('INSERT INTO contacts (data_enc, sort_name) VALUES (?, ?)')
        .run(dataEnc, sortName);
      id = Number(res.lastInsertRowid);
    }

    // Zuordnungen neu setzen
    db.prepare('DELETE FROM contact_recipients WHERE contact_id = ?').run(id);
    const rec = b.recipients;
    const recipientIds = Array.isArray(rec) ? rec : rec ? [rec] : [];
    const insRec = db.prepare(
      'INSERT OR IGNORE INTO contact_recipients (contact_id, recipient_id) VALUES (?, ?)',
    );
    for (const rid of recipientIds) insRec.run(id, Number(rid));

    logEvent('contact_saved', `Kontakt ${id} gespeichert`);
    return reply.redirect('/kontakte');
  });

  app.post('/kontakte/:id/loeschen', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    db.prepare('DELETE FROM contacts WHERE id = ?').run(id);
    logEvent('contact_deleted', `Kontakt ${id} gelöscht`);
    return reply.redirect('/kontakte');
  });
}
