import { Cron } from 'croner';
import { db, logEvent } from './db.js';
import { config } from './config.js';
import { sendMail } from './mailer.js';
import { randomToken, hashToken, encrypt, decrypt } from './crypto.js';
import { getSetting } from './settings.js';

/**
 * Totmannschalter-Logik.
 *
 * Ablauf (Fristen konfigurierbar):
 *   Tag 0                -> Bestätigungsmail (Check-in fällig)
 *   +REMINDER_1_DAYS     -> Erinnerung        (Stufe 1)
 *   +REMINDER_2_DAYS     -> dringende Warnung  (Stufe 2)
 *   +REMINDER_3_DAYS     -> letzte Warnung     (Stufe 3)
 *   +RELEASE_DAYS        -> automatische Freigabe (Stufe 4)
 *
 * Jede "Ich lebe noch"-Bestätigung setzt alles auf Stufe 0 zurück.
 */

interface SwitchState {
  id: number;
  last_checkin: string;
  stage: number;
  released_at: string | null;
  test_email: string | null;
  paused: number;
  checkin_token: string | null;
  test_mode: number;
}

/** Geheimer Check-in-Token (für den Bestätigungslink in E-Mails). */
export function getCheckinToken(): string {
  return getState().checkin_token ?? '';
}

export function getState(): SwitchState {
  return db.prepare('SELECT * FROM switch_state WHERE id = 1').get() as SwitchState;
}

export function daysSinceCheckin(): number {
  const state = getState();
  const last = new Date(state.last_checkin + 'Z').getTime();
  return Math.floor((Date.now() - last) / 86_400_000);
}

/** "Ich lebe noch" – setzt den Schalter zurück und widerruft offene Zugänge. */
export function checkin(): void {
  db.prepare(
    `UPDATE switch_state SET last_checkin = datetime('now'), stage = 0, released_at = NULL WHERE id = 1`,
  ).run();
  // Alle bereits erzeugten Zugangslinks der Hinterbliebenen ungültig machen
  // (z. B. nach einem Test der Freigabe, oder bei Fehlauslösung).
  const removed = db.prepare('DELETE FROM access_tokens').run().changes;
  db.prepare('DELETE FROM admin_tokens').run();
  logEvent('checkin', `Lebenszeichen bestätigt${removed ? `, ${removed} Zugänge widerrufen` : ''}`);
}

export function setPaused(paused: boolean): void {
  db.prepare('UPDATE switch_state SET paused = ? WHERE id = 1').run(paused ? 1 : 0);
  logEvent('pause', paused ? 'Schalter pausiert' : 'Schalter fortgesetzt');
}

export function setTestEmail(email: string): void {
  db.prepare('UPDATE switch_state SET test_email = ? WHERE id = 1').run(email);
}

function ownerEmail(): string | null {
  const row = db.prepare('SELECT email FROM owner WHERE id = 1').get() as
    | { email: string }
    | undefined;
  return row?.email ?? null;
}

function checkinUrl(): string {
  return `${config.BASE_URL}/checkin/${getCheckinToken()}`;
}

/**
 * Kernprüfung: wird täglich (und beim Start) aufgerufen.
 * Verschiebt Stufen, versendet Mails und löst ggf. die Freigabe aus.
 */
export async function evaluate(): Promise<void> {
  const state = getState();
  if (state.paused) return;
  if (state.stage >= 4) return; // bereits freigegeben

  const days = daysSinceCheckin();
  const owner = ownerEmail();

  const stages: { after: number; stage: number; subject: string; body: string }[] = [
    {
      after: config.CHECKIN_INTERVAL_DAYS,
      stage: 1,
      subject: 'Bist du noch aktiv? – Bitte bestätigen',
      body: 'Bitte bestätige, dass alles in Ordnung ist. Wenn du nicht reagierst, beginnt der Freigabeprozess.',
    },
    {
      after: config.REMINDER_2_DAYS + config.CHECKIN_INTERVAL_DAYS,
      stage: 2,
      subject: 'Dringende Erinnerung – bitte Lebenszeichen bestätigen',
      body: 'Wir haben noch keine Bestätigung erhalten. Bitte bestätige jetzt, sonst rückt die Freigabe näher.',
    },
    {
      after: config.REMINDER_3_DAYS + config.CHECKIN_INTERVAL_DAYS,
      stage: 3,
      subject: 'LETZTE WARNUNG – Freigabe steht bevor',
      body: 'Dies ist die letzte Warnung. Ohne Bestätigung werden die hinterlegten Daten bald an deine Hinterbliebenen freigegeben.',
    },
  ];

  const releaseAfter = config.RELEASE_DAYS + config.CHECKIN_INTERVAL_DAYS;

  if (days >= releaseAfter) {
    await triggerRelease();
    return;
  }

  // höchste erreichte Stufe finden, die noch nicht versendet wurde
  let target = stages
    .filter((s) => days >= s.after)
    .sort((a, b) => b.stage - a.stage)[0];

  if (target && target.stage > state.stage) {
    if (owner) {
      await sendMail({
        to: owner,
        subject: target.subject,
        text: `${target.body}\n\nJetzt bestätigen: ${checkinUrl()}\n\n(Tag ${days} ohne Bestätigung.)`,
      });
    }
    db.prepare('UPDATE switch_state SET stage = ? WHERE id = 1').run(target.stage);
    logEvent('reminder', `Stufe ${target.stage} versendet (Tag ${days})`);
  }
}

/**
 * Freigabe: erzeugt pro Hinterbliebenem einen Zugangslink (sofern ihm
 * mindestens ein Eintrag zugeordnet ist) und benachrichtigt ihn.
 */
export async function triggerRelease(): Promise<void> {
  const state = getState();
  if (state.stage >= 4) return;

  db.prepare(
    `UPDATE switch_state SET stage = 4, released_at = datetime('now') WHERE id = 1`,
  ).run();
  logEvent('release', 'Automatische Freigabe ausgelöst');

  const recipients = db
    .prepare(
      `SELECT r.id, r.name, r.email, r.is_minor, r.guardian_name, r.guardian_email
         FROM recipients r
         WHERE r.id IN (SELECT recipient_id FROM entry_recipients
                        UNION SELECT recipient_id FROM contact_recipients
                        UNION SELECT recipient_id FROM bequest_recipients)`,
    )
    .all() as {
    id: number;
    name: string;
    email: string | null;
    is_minor: number;
    guardian_name: string | null;
    guardian_email: string | null;
  }[];

  const expires = new Date(Date.now() + 90 * 86_400_000).toISOString(); // 90 Tage gültig

  for (const r of recipients) {
    const token = randomToken();
    db.prepare(
      'INSERT INTO access_tokens (recipient_id, token_hash, token_enc, expires_at) VALUES (?, ?, ?, ?)',
    ).run(r.id, hashToken(token), encrypt(token), expires);
    await notifyAccess(r, token, expires, false);
  }

  await notifyExecutor(expires);
}

/**
 * Startet einen sicheren Testbetrieb des Verwalter-Portals: legt echte Zugänge an
 * und schickt dem Verwalter den Portal-Link – aber ALLE E-Mails gehen (über den
 * Testmodus) ausschließlich an die Test-Adresse, nie an echte Empfänger.
 */
export async function startTestPortal(testEmail: string): Promise<void> {
  // sauberen Ausgangszustand herstellen
  db.prepare('DELETE FROM access_tokens').run();
  db.prepare('DELETE FROM admin_tokens').run();
  db.prepare('UPDATE switch_state SET test_email = ?, test_mode = 1 WHERE id = 1').run(testEmail);

  const recipients = db
    .prepare(
      `SELECT r.id FROM recipients r
         WHERE r.id IN (SELECT recipient_id FROM entry_recipients
                        UNION SELECT recipient_id FROM contact_recipients
                        UNION SELECT recipient_id FROM bequest_recipients)`,
    )
    .all() as { id: number }[];

  const expires = new Date(Date.now() + 90 * 86_400_000).toISOString();
  for (const r of recipients) {
    const token = randomToken();
    db.prepare(
      'INSERT INTO access_tokens (recipient_id, token_hash, token_enc, expires_at) VALUES (?, ?, ?, ?)',
    ).run(r.id, hashToken(token), encrypt(token), expires);
  }

  // Verwalter-Portal-Link immer erzeugen und an die Test-Adresse senden
  // (auch wenn noch kein Verwalter fest hinterlegt ist).
  const adminToken = randomToken();
  db.prepare('INSERT INTO admin_tokens (token_hash, expires_at) VALUES (?, ?)').run(
    hashToken(adminToken),
    expires,
  );
  const url = `${config.BASE_URL}/verwalter/${adminToken}`;
  await sendMail({
    to: testEmail,
    subject: 'Verwalter-Portal (Testbetrieb)',
    text:
      'Dies ist ein Testbetrieb des Verwalter-Portals.\n\n' +
      `Öffne das Portal über diesen Link und probiere alle Funktionen aus:\n${url}\n\n` +
      'Alle E-Mails, die du dort auslöst, gehen ausschließlich an diese Test-Adresse.',
  });
  logEvent('test_portal_start', `Testbetrieb gestartet, Mails an ${testEmail}`);
}

/** Beendet den Testbetrieb und entfernt alle Test-Zugänge. */
export function stopTestPortal(): void {
  db.prepare('DELETE FROM access_tokens').run();
  db.prepare('DELETE FROM admin_tokens').run();
  db.prepare('UPDATE switch_state SET test_mode = 0 WHERE id = 1').run();
  logEvent('test_portal_stop', 'Testbetrieb beendet');
}

export function isTestMode(): boolean {
  return getState().test_mode === 1;
}

/** Benachrichtigt den Hauptnachlassverwalter mit Link zum Verwalter-Portal. */
async function notifyExecutor(expires: string): Promise<void> {
  const email = getSetting('executor_email').trim();
  if (!email) return;
  const name = getSetting('executor_name').trim() || 'Nachlassverwalter/in';
  const instructions = getSetting('executor_instructions').trim();

  const token = randomToken();
  db.prepare('INSERT INTO admin_tokens (token_hash, expires_at) VALUES (?, ?)').run(
    hashToken(token),
    expires,
  );
  const url = `${config.BASE_URL}/verwalter/${token}`;
  const greeting = getSetting('mail_greeting').trim();

  await sendMail({
    to: email,
    subject: 'Nachlass – Ihre Aufgabe als Verwalter/in',
    text:
      (greeting ? `${greeting}\n\n` : '') +
      `Hallo ${name},\n\n` +
      `Sie wurden als Hauptnachlassverwalter/in bestimmt. Über das folgende Portal ` +
      `können Sie prüfen, welche Hinterbliebenen ihren Zugang bereits geöffnet haben, ` +
      `und ihnen den Link bei Bedarf erneut senden:\n\n${url}\n\n` +
      (instructions ? `Anweisungen:\n${instructions}\n\n` : '') +
      `Dieser Zugang ist bis ${expires.slice(0, 10)} gültig.`,
  });
  logEvent('executor_notify', `Verwalter-Zugang an ${email} versendet`);
}

/** Erneuter Versand des Zugangs an einen einzelnen Empfänger (für das Verwalter-Portal). */
export async function resendAccess(recipientId: number): Promise<boolean> {
  const row = db
    .prepare(
      `SELECT at.token_enc, at.expires_at, r.name, r.email, r.guardian_email
         FROM access_tokens at JOIN recipients r ON r.id = at.recipient_id
         WHERE at.recipient_id = ? AND at.token_enc IS NOT NULL
         ORDER BY at.id DESC LIMIT 1`,
    )
    .get(recipientId) as
    | {
        token_enc: string;
        expires_at: string;
        name: string;
        email: string | null;
        guardian_email: string | null;
      }
    | undefined;
  if (!row) return false;
  const token = decrypt(row.token_enc);
  await notifyAccess(
    { name: row.name, email: row.email, guardian_email: row.guardian_email },
    token,
    row.expires_at,
    true,
  );
  return true;
}

/** Sendet den Zugangslink eines Empfängers an eine frei gewählte Adresse (z. B. neue E-Mail). */
export async function resendAccessToEmail(recipientId: number, email: string): Promise<boolean> {
  const row = db
    .prepare(
      `SELECT at.token_enc, at.expires_at, r.name
         FROM access_tokens at JOIN recipients r ON r.id = at.recipient_id
         WHERE at.recipient_id = ? AND at.token_enc IS NOT NULL
         ORDER BY at.id DESC LIMIT 1`,
    )
    .get(recipientId) as { token_enc: string; expires_at: string; name: string } | undefined;
  if (!row) return false;
  const token = decrypt(row.token_enc);
  await notifyAccess(
    { name: row.name, email, guardian_email: null },
    token,
    row.expires_at,
    true,
    [email],
  );
  return true;
}

interface NotifyRecipient {
  name: string;
  email: string | null;
  guardian_email: string | null;
}

/** Versendet die Zugangs-E-Mail an Empfänger und/oder Bevollmächtigten. */
async function notifyAccess(
  r: NotifyRecipient,
  token: string,
  expires: string,
  isReminder: boolean,
  overrideTargets?: string[],
): Promise<void> {
  const url = `${config.BASE_URL}/zugang/${token}`;
  const greeting = getSetting('mail_greeting').trim();
  const fill = (s: string): string =>
    s
      .replaceAll('{name}', r.name)
      .replaceAll('{link}', url)
      .replaceAll('{gueltig_bis}', expires.slice(0, 10));

  const targets =
    overrideTargets && overrideTargets.length > 0
      ? [...new Set(overrideTargets.map((e) => e.trim()).filter(Boolean))]
      : [...new Set(
          [r.email, r.guardian_email].filter((e): e is string => !!e && e.trim().length > 0),
        )];

  const base = getSetting('release_subject');
  const subject = fill(isReminder ? `Erinnerung: ${base}` : base);
  const reminderNote = isReminder
    ? 'Erinnerung: Sie haben die folgenden für Sie hinterlegten Informationen noch nicht abgerufen.\n\n'
    : '';

  for (const to of targets) {
    const guardianNote =
      to === r.guardian_email && to !== r.email
        ? `Hinweis: Sie erhalten diese Nachricht als bevollmächtigte Person für ${r.name}.\n\n`
        : '';
    await sendMail({
      to,
      subject,
      text:
        (greeting ? `${greeting}\n\n` : '') +
        reminderNote +
        guardianNote +
        fill(getSetting('release_body')),
    });
  }
  logEvent(
    isReminder ? 'access_reminder' : 'release_notify',
    `Zugang für ${r.name} an ${targets.join(', ')} versendet`,
  );
}

/**
 * Erinnert Empfänger, die ihren Zugang nach der Freigabe noch nicht geöffnet
 * haben (gestaffelt nach ACCESS_REMINDER_DAYS). Schützt davor, dass jemand die
 * Freigabe-Mail übersieht oder versehentlich löscht.
 */
export async function sendAccessReminders(): Promise<void> {
  const schedule = config.ACCESS_REMINDER_DAYS.split(',')
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  if (schedule.length === 0) return;

  const now = Date.now();
  const tokens = db
    .prepare(
      `SELECT at.id, at.token_enc, at.reminder_count, at.created_at, at.expires_at,
              r.name, r.email, r.guardian_email
         FROM access_tokens at JOIN recipients r ON r.id = at.recipient_id
         WHERE at.used_at IS NULL AND at.token_enc IS NOT NULL`,
    )
    .all() as {
    id: number;
    token_enc: string;
    reminder_count: number;
    created_at: string;
    expires_at: string;
    name: string;
    email: string | null;
    guardian_email: string | null;
  }[];

  for (const t of tokens) {
    if (new Date(t.expires_at).getTime() < now) continue; // abgelaufen
    const created = new Date(t.created_at + 'Z').getTime();
    const days = Math.floor((now - created) / 86_400_000);
    const due = schedule.filter((d) => d <= days).length;
    if (due <= t.reminder_count) continue; // nächste Erinnerung noch nicht fällig

    try {
      const token = decrypt(t.token_enc);
      await notifyAccess(
        { name: t.name, email: t.email, guardian_email: t.guardian_email },
        token,
        t.expires_at,
        true,
      );
      db.prepare('UPDATE access_tokens SET reminder_count = ? WHERE id = ?').run(due, t.id);
    } catch (e) {
      console.error('Erinnerungs-Fehler:', e);
    }
  }
}

/** Sendet eine Test-Benachrichtigung an die hinterlegte Test-Adresse. */
export async function sendTest(): Promise<{ ok: boolean; message: string }> {
  const state = getState();
  const to = state.test_email || ownerEmail();
  if (!to) {
    return { ok: false, message: 'Keine Test-E-Mail-Adresse hinterlegt.' };
  }
  try {
    await sendMail({
      to,
      subject: '✅ Testnachricht – Digitaler Nachlass',
      text:
        'Dies ist eine Testnachricht deiner digitalen Nachlassverwaltung.\n\n' +
        'Wenn du diese E-Mail erhältst, funktioniert der Versand korrekt. ' +
        'Der echte Freigabeprozess wurde NICHT ausgelöst.',
    });
    logEvent('test_mail', `Testnachricht an ${to}`);
    return { ok: true, message: `Testnachricht an ${to} versendet.` };
  } catch (err) {
    return { ok: false, message: `Fehler: ${(err as Error).message}` };
  }
}

/** Startet den täglichen Prüf-Job. */
export function startScheduler(): void {
  // täglich um 09:00 Uhr: Totmannschalter prüfen und Zugangs-Erinnerungen senden
  new Cron('0 0 9 * * *', { name: 'deadman-daily' }, () => {
    evaluate().catch((e) => console.error('Totmannschalter-Fehler:', e));
    sendAccessReminders().catch((e) => console.error('Erinnerungs-Fehler:', e));
  });
  // einmal kurz nach Start prüfen
  evaluate().catch((e) => console.error('Totmannschalter-Fehler:', e));
  sendAccessReminders().catch((e) => console.error('Erinnerungs-Fehler:', e));
  console.log('⏰ Totmannschalter-Zeitplan aktiv (täglich 09:00).');
}
