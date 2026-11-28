import nodemailer from 'nodemailer';
import { config } from './config.js';
import { buildMailFrom, getSetting } from './settings.js';
import { db } from './db.js';

/** Liest den Testmodus + Test-Adresse direkt aus der DB (vermeidet Import-Zyklen). */
function testRedirect(): string | null {
  const row = db.prepare('SELECT test_mode, test_email FROM switch_state WHERE id = 1').get() as
    | { test_mode: number; test_email: string | null }
    | undefined;
  if (row && row.test_mode === 1 && row.test_email && row.test_email.trim()) {
    return row.test_email.trim();
  }
  return null;
}

/**
 * E-Mail-Versand über SMTP (netcup-Postfach).
 * Ist kein SMTP konfiguriert, werden Mails nur in die Konsole geloggt
 * (praktisch für lokale Tests / Entwicklung).
 */

const transporter =
  config.SMTP_HOST && config.SMTP_USER
    ? nodemailer.createTransport({
        host: config.SMTP_HOST,
        port: config.SMTP_PORT,
        secure: config.SMTP_SECURE,
        auth: { user: config.SMTP_USER, pass: config.SMTP_PASS },
      })
    : null;

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/** Hängt die konfigurierte Fußzeile (Signatur) an den Text an. */
function withFooter(text: string): string {
  const footer = getSetting('mail_footer').trim();
  return footer ? `${text}\n\n—\n${footer}` : text;
}

export async function sendMail(mail: Mail): Promise<void> {
  const from = buildMailFrom();

  // Testmodus: alle Nachrichten gehen ausschließlich an die Test-Adresse.
  const redirect = testRedirect();
  let to = mail.to;
  let subject = mail.subject;
  let bodyPrefix = '';
  if (redirect) {
    bodyPrefix =
      `*** TESTBETRIEB ***\n` +
      `Diese Nachricht wäre im Ernstfall an "${mail.to}" gegangen und wurde ` +
      `zu Testzwecken an die Test-Adresse umgeleitet.\n\n`;
    to = redirect;
    subject = `[TEST] ${mail.subject}`;
  }

  const text = bodyPrefix + withFooter(mail.text);
  if (!transporter) {
    console.log('📧 [DEV-Mail, kein SMTP konfiguriert]');
    console.log(`   Von:     ${from}`);
    console.log(`   An:      ${to}`);
    console.log(`   Betreff: ${subject}`);
    console.log(`   Text:    ${text}`);
    return;
  }
  await transporter.sendMail({
    from,
    to,
    subject,
    text,
    html: mail.html,
  });
}

/** Prüft die SMTP-Verbindung (für den Test-Button / Diagnose). */
export async function verifySmtp(): Promise<{ ok: boolean; message: string }> {
  if (!transporter) {
    return { ok: false, message: 'Kein SMTP konfiguriert (Mails gehen nur in die Konsole).' };
  }
  try {
    await transporter.verify();
    return { ok: true, message: 'SMTP-Verbindung erfolgreich.' };
  } catch (err) {
    return { ok: false, message: `SMTP-Fehler: ${(err as Error).message}` };
  }
}
