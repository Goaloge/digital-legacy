import { db } from './db.js';
import { config } from './config.js';

/**
 * Anpassbare Einstellungen (in der DB gespeichert), vor allem für die
 * E-Mail-Briefköpfe. Fallback sind die Werte aus der .env / sinnvolle Defaults.
 */

export type SettingKey =
  | 'brand_name' // Bezeichnung in Kopfzeile & E-Mails
  | 'mail_from_name' // Absender-Anzeigename
  | 'mail_greeting' // Briefkopf/Anrede-Zeile in E-Mails
  | 'mail_footer' // Signatur/Fußzeile in E-Mails
  | 'release_subject' // Betreff der Freigabe-E-Mail
  | 'release_body' // Text der Freigabe-E-Mail (mit Platzhaltern)
  | 'executor_name' // Hauptnachlassverwalter: Name
  | 'executor_email' // Hauptnachlassverwalter: E-Mail
  | 'executor_phone' // Hauptnachlassverwalter: Telefon
  | 'executor_instructions' // Anweisungen an den Verwalter
  | 'lang'; // Oberflächensprache: 'de' | 'en'

export const DEFAULT_RELEASE_BODY = `Hallo {name},

es wurden persönliche Informationen für Sie hinterlegt, die Ihnen nun zugänglich gemacht werden.

Ihr persönlicher Zugang:
{link}

Dieser Link ist bis {gueltig_bis} gültig.`;

const DEFAULTS: Record<SettingKey, string> = {
  brand_name: 'Digitaler Nachlass',
  mail_from_name: 'Digitaler Nachlass',
  mail_greeting: '',
  mail_footer: 'Diese Nachricht wurde automatisch von der digitalen Nachlassverwaltung versendet.',
  release_subject: 'Wichtige Informationen wurden für Sie hinterlegt',
  release_body: DEFAULT_RELEASE_BODY,
  executor_name: '',
  executor_email: '',
  executor_phone: '',
  executor_instructions:
    'Bitte prüfe im Verwalter-Portal, welche Personen ihren Zugang bereits geöffnet haben. ' +
    'Nimm mit denjenigen Kontakt auf, bei denen der Zugang noch offen ist, und sende ihnen den ' +
    'Link bei Bedarf erneut.',
  lang: 'de',
};

export function getSetting(key: SettingKey): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? DEFAULTS[key];
}

export function getAllSettings(): Record<SettingKey, string> {
  return {
    brand_name: getSetting('brand_name'),
    mail_from_name: getSetting('mail_from_name'),
    mail_greeting: getSetting('mail_greeting'),
    mail_footer: getSetting('mail_footer'),
    release_subject: getSetting('release_subject'),
    release_body: getSetting('release_body'),
    executor_name: getSetting('executor_name'),
    executor_email: getSetting('executor_email'),
    executor_phone: getSetting('executor_phone'),
    executor_instructions: getSetting('executor_instructions'),
    lang: getSetting('lang'),
  };
}

export function setSetting(key: SettingKey, value: string): void {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, value);
}

/**
 * Baut die "From"-Zeile: konfigurierter Anzeigename + E-Mail-Adresse aus MAIL_FROM.
 * Aus "Digitaler Nachlass <noreply@x.de>" wird die Adresse extrahiert.
 */
export function buildMailFrom(): string {
  const name = getSetting('mail_from_name');
  const match = config.MAIL_FROM.match(/<([^>]+)>/);
  const addr = match ? match[1] : config.MAIL_FROM;
  return `${name} <${addr}>`;
}
