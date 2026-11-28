import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { config } from './config.js';

/**
 * SQLite-Datenbank. Eine einzige Datei – trivial zu sichern.
 * Sensible Inhalte werden VOR dem Schreiben mit crypto.ts verschlüsselt;
 * die DB speichert also nur "Datensalat" in den *_enc-Spalten.
 */

mkdirSync(dirname(config.DB_PATH), { recursive: true });

export const db = new Database(config.DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  -- Einziger Eigentümer-Account (der Nutzer selbst).
  CREATE TABLE IF NOT EXISTS owner (
    id            INTEGER PRIMARY KEY CHECK (id = 1),
    email         TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Zustand des Totmannschalters (eine Zeile).
  CREATE TABLE IF NOT EXISTS switch_state (
    id             INTEGER PRIMARY KEY CHECK (id = 1),
    last_checkin   TEXT NOT NULL DEFAULT (datetime('now')),
    stage          INTEGER NOT NULL DEFAULT 0,   -- 0=aktiv,1..3=Warnstufen,4=freigegeben
    released_at    TEXT,
    test_email     TEXT,                          -- Adresse für den Test-Button
    paused         INTEGER NOT NULL DEFAULT 0
  );

  -- Hinterbliebene / Empfänger.
  CREATE TABLE IF NOT EXISTS recipients (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT NOT NULL,
    email         TEXT NOT NULL,
    relation      TEXT,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Daten-Einträge. Sensible Felder liegen verschlüsselt (secret_enc).
  CREATE TABLE IF NOT EXISTS entries (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    category      TEXT NOT NULL,      -- account|phone|access|club|document|message
    title         TEXT NOT NULL,
    secret_enc    TEXT,               -- verschlüsselter Textinhalt (Passwörter, Notizen)
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Datei-Anhänge (verschlüsselt auf der Platte, Metadaten hier).
  CREATE TABLE IF NOT EXISTS files (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    entry_id      INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    filename      TEXT NOT NULL,
    mime          TEXT NOT NULL,
    size          INTEGER NOT NULL,
    storage_name  TEXT NOT NULL,      -- Dateiname im UPLOAD_DIR (verschlüsselter Inhalt)
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Zuordnung: welcher Eintrag geht an welchen Empfänger (n:m).
  CREATE TABLE IF NOT EXISTS entry_recipients (
    entry_id      INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    recipient_id  INTEGER NOT NULL REFERENCES recipients(id) ON DELETE CASCADE,
    PRIMARY KEY (entry_id, recipient_id)
  );

  -- Zugangstokens für Hinterbliebene (nach Freigabe). Token nur gehasht gespeichert.
  CREATE TABLE IF NOT EXISTS access_tokens (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    recipient_id  INTEGER NOT NULL REFERENCES recipients(id) ON DELETE CASCADE,
    token_hash    TEXT NOT NULL UNIQUE,
    expires_at    TEXT NOT NULL,
    used_at       TEXT,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Protokoll (Audit) wichtiger Ereignisse.
  CREATE TABLE IF NOT EXISTS audit_log (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    at            TEXT NOT NULL DEFAULT (datetime('now')),
    event         TEXT NOT NULL,
    detail        TEXT
  );
`);

// Migration: geheimer Token für den Check-in-Link (falls Spalte noch fehlt).
const cols = db.prepare(`PRAGMA table_info(switch_state)`).all() as { name: string }[];
if (!cols.some((c) => c.name === 'checkin_token')) {
  db.exec(`ALTER TABLE switch_state ADD COLUMN checkin_token TEXT`);
}
if (!cols.some((c) => c.name === 'test_mode')) {
  db.exec(`ALTER TABLE switch_state ADD COLUMN test_mode INTEGER NOT NULL DEFAULT 0`);
}

// Migration: Zugangs-Erinnerungen (verschlüsseltes Token + Zähler).
const atCols = db.prepare(`PRAGMA table_info(access_tokens)`).all() as { name: string }[];
if (!atCols.some((c) => c.name === 'token_enc')) {
  db.exec(`ALTER TABLE access_tokens ADD COLUMN token_enc TEXT`);
}
if (!atCols.some((c) => c.name === 'reminder_count')) {
  db.exec(`ALTER TABLE access_tokens ADD COLUMN reminder_count INTEGER NOT NULL DEFAULT 0`);
}

// Migration: Anschrift und Bevollmächtigter bei Hinterbliebenen.
const recCols = db.prepare(`PRAGMA table_info(recipients)`).all() as { name: string }[];
const hasRecCol = (n: string) => recCols.some((c) => c.name === n);
if (!hasRecCol('address')) db.exec(`ALTER TABLE recipients ADD COLUMN address TEXT`);
if (!hasRecCol('phone')) db.exec(`ALTER TABLE recipients ADD COLUMN phone TEXT`);
if (!hasRecCol('phone2')) db.exec(`ALTER TABLE recipients ADD COLUMN phone2 TEXT`);
if (!hasRecCol('is_minor')) db.exec(`ALTER TABLE recipients ADD COLUMN is_minor INTEGER NOT NULL DEFAULT 0`);
if (!hasRecCol('guardian_name')) db.exec(`ALTER TABLE recipients ADD COLUMN guardian_name TEXT`);
if (!hasRecCol('guardian_email')) db.exec(`ALTER TABLE recipients ADD COLUMN guardian_email TEXT`);
if (!hasRecCol('guardian_phone')) db.exec(`ALTER TABLE recipients ADD COLUMN guardian_phone TEXT`);

// Migration: 2FA-Felder am Owner-Account.
const ownerCols = db.prepare(`PRAGMA table_info(owner)`).all() as { name: string }[];
const hasOwnerCol = (n: string) => ownerCols.some((c) => c.name === n);
if (!hasOwnerCol('totp_secret')) db.exec(`ALTER TABLE owner ADD COLUMN totp_secret TEXT`);
if (!hasOwnerCol('totp_enabled')) db.exec(`ALTER TABLE owner ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0`);
if (!hasOwnerCol('recovery_codes')) db.exec(`ALTER TABLE owner ADD COLUMN recovery_codes TEXT`);

// Migration: zusätzliche verschlüsselte Felder für Einträge.
const entryCols = db.prepare(`PRAGMA table_info(entries)`).all() as { name: string }[];
const hasCol = (name: string) => entryCols.some((c) => c.name === name);
if (!hasCol('links_enc')) db.exec(`ALTER TABLE entries ADD COLUMN links_enc TEXT`);
if (!hasCol('username_enc')) db.exec(`ALTER TABLE entries ADD COLUMN username_enc TEXT`);
if (!hasCol('password_enc')) db.exec(`ALTER TABLE entries ADD COLUMN password_enc TEXT`);

// Sicherstellen, dass genau eine switch_state-Zeile existiert.
db.prepare(
  `INSERT OR IGNORE INTO switch_state (id, last_checkin) VALUES (1, datetime('now'))`,
).run();

// Check-in-Token erzeugen, falls noch keiner existiert.
const tokenRow = db.prepare('SELECT checkin_token FROM switch_state WHERE id = 1').get() as {
  checkin_token: string | null;
};
if (!tokenRow.checkin_token) {
  db.prepare('UPDATE switch_state SET checkin_token = ? WHERE id = 1').run(
    randomBytes(24).toString('base64url'),
  );
}

// Einstellungen (Schlüssel/Wert), u. a. für anpassbare E-Mail-Briefköpfe.
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  -- Kategorien der Einträge (Standard + eigene). Werden in categories.ts befüllt.
  CREATE TABLE IF NOT EXISTS categories (
    key         TEXT PRIMARY KEY,
    label       TEXT NOT NULL,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    builtin     INTEGER NOT NULL DEFAULT 0
  );

  -- Adressbuch: Kontakte/Stellen, die zu benachrichtigen sind, inkl. Anweisungen.
  -- Alle Felder liegen als verschlüsseltes JSON in data_enc.
  CREATE TABLE IF NOT EXISTS contacts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    data_enc    TEXT NOT NULL,
    sort_name   TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Zuordnung: welcher Kontakt wird welchem Hinterbliebenen angezeigt (n:m).
  CREATE TABLE IF NOT EXISTS contact_recipients (
    contact_id    INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    recipient_id  INTEGER NOT NULL REFERENCES recipients(id) ON DELETE CASCADE,
    PRIMARY KEY (contact_id, recipient_id)
  );

  -- Zugangstoken für den Hauptnachlassverwalter (Verwalter-Portal).
  CREATE TABLE IF NOT EXISTS admin_tokens (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash  TEXT NOT NULL UNIQUE,
    expires_at  TEXT NOT NULL,
    used_at     TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Persönliche Gegenstände: Vergabe von Erinnerungsstücken u. Ä.
  -- Alle Felder liegen als verschlüsseltes JSON in data_enc.
  CREATE TABLE IF NOT EXISTS bequests (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    data_enc    TEXT NOT NULL,
    sort_name   TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Zuordnung: welcher Gegenstand geht an welchen Hinterbliebenen (n:m).
  CREATE TABLE IF NOT EXISTS bequest_recipients (
    bequest_id    INTEGER NOT NULL REFERENCES bequests(id) ON DELETE CASCADE,
    recipient_id  INTEGER NOT NULL REFERENCES recipients(id) ON DELETE CASCADE,
    PRIMARY KEY (bequest_id, recipient_id)
  );
`);

export function logEvent(event: string, detail = ''): void {
  db.prepare('INSERT INTO audit_log (event, detail) VALUES (?, ?)').run(event, detail);
}
