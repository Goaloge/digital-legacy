import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import JSZip from 'jszip';
import { db } from './db.js';
import { decrypt, decryptBuffer } from './crypto.js';
import { config } from './config.js';
import { getCategoryMap } from './categories.js';
import { decodeContact, type Contact } from './contacts.js';
import { decodeBequest, type Bequest } from './bequests.js';

/**
 * Baut die nach Kategorien gruppierte Ansicht für einen Empfänger auf.
 * Wird sowohl für die echte Freigabe (release.ts) als auch für die
 * Eigentümer-Vorschau (app.ts) verwendet – so sind beide garantiert gleich.
 */

/** Sichere, klickbare URL: nur http/https, fehlendes Schema wird ergänzt. */
export function normalizeUrl(raw: string): string | null {
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.href;
  } catch {
    return null;
  }
}

export interface RecipientFile {
  id: number;
  filename: string;
  size: number;
}
export interface RecipientEntry {
  title: string;
  username: string;
  password: string;
  secret: string;
  links: string[];
  files: RecipientFile[];
}
export interface RecipientGroup {
  key: string;
  anchor: string;
  label: string;
  entries: RecipientEntry[];
}
export interface RecipientView {
  groups: RecipientGroup[];
  totalEntries: number;
  fileCount: number;
  contacts: Contact[];
  bequests: Bequest[];
}

export function buildRecipientView(recipientId: number): RecipientView {
  const entries = db
    .prepare(
      `SELECT e.id, e.category, e.title, e.username_enc, e.password_enc, e.secret_enc, e.links_enc
         FROM entries e JOIN entry_recipients er ON er.entry_id = e.id
         WHERE er.recipient_id = ? ORDER BY e.category, e.title`,
    )
    .all(recipientId) as {
    id: number;
    category: string;
    title: string;
    username_enc: string | null;
    password_enc: string | null;
    secret_enc: string | null;
    links_enc: string | null;
  }[];

  const decrypted = entries.map((e) => {
    const files = db
      .prepare('SELECT id, filename, size FROM files WHERE entry_id = ?')
      .all(e.id) as RecipientFile[];
    const links = (e.links_enc ? decrypt(e.links_enc) : '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map(normalizeUrl)
      .filter((l): l is string => l !== null);
    return {
      categoryKey: e.category,
      title: e.title,
      username: e.username_enc ? decrypt(e.username_enc) : '',
      password: e.password_enc ? decrypt(e.password_enc) : '',
      secret: e.secret_enc ? decrypt(e.secret_enc) : '',
      links,
      files,
    };
  });

  const CATEGORIES = getCategoryMap();
  const groups: RecipientGroup[] = Object.keys(CATEGORIES)
    .map((key, idx) => ({
      key,
      anchor: `kat-${idx}`,
      label: CATEGORIES[key],
      entries: decrypted
        .filter((d) => d.categoryKey === key)
        .map(({ title, username, password, secret, links, files }) => ({
          title,
          username,
          password,
          secret,
          links,
          files,
        })),
    }))
    .filter((g) => g.entries.length > 0);

  const fileCount = decrypted.reduce((sum, e) => sum + e.files.length, 0);

  const contactRows = db
    .prepare(
      `SELECT c.data_enc FROM contacts c
         JOIN contact_recipients cr ON cr.contact_id = c.id
         WHERE cr.recipient_id = ? ORDER BY c.sort_name`,
    )
    .all(recipientId) as { data_enc: string }[];
  const contacts = contactRows.map((r) => decodeContact(r.data_enc));

  const bequestRows = db
    .prepare(
      `SELECT b.data_enc FROM bequests b
         JOIN bequest_recipients br ON br.bequest_id = b.id
         WHERE br.recipient_id = ? ORDER BY b.sort_name`,
    )
    .all(recipientId) as { data_enc: string }[];
  const bequests = bequestRows.map((r) => decodeBequest(r.data_enc));

  return { groups, totalEntries: decrypted.length, fileCount, contacts, bequests };
}

/** Baut eine gut lesbare Textfassung der Empfänger-Daten (für den Export). */
export function renderRecipientText(recipientName: string, view: RecipientView): string {
  const L: string[] = [];
  const rule = '='.repeat(60);
  L.push(rule);
  L.push(`  Hinterlegte Informationen für ${recipientName}`);
  L.push(`  Exportiert am ${new Date().toLocaleDateString('de-DE')}`);
  L.push(rule, '');

  for (const g of view.groups) {
    L.push('', `── ${g.label} ${'─'.repeat(Math.max(0, 50 - g.label.length))}`, '');
    for (const e of g.entries) {
      L.push(`• ${e.title}`);
      if (e.username) L.push(`    Benutzername: ${e.username}`);
      if (e.password) L.push(`    Passwort:     ${e.password}`);
      if (e.secret) {
        L.push('    Notizen:');
        for (const line of e.secret.split(/\r?\n/)) L.push(`      ${line}`);
      }
      if (e.links.length) {
        L.push('    Links:');
        for (const l of e.links) L.push(`      - ${l}`);
      }
      if (e.files.length) {
        L.push('    Dateien (bitte online herunterladen):');
        for (const f of e.files) L.push(`      - ${f.filename}`);
      }
      L.push('');
    }
  }

  if (view.contacts.length) {
    L.push('', `── Zu benachrichtigen / zu regeln ${'─'.repeat(17)}`, '');
    for (const c of view.contacts) {
      const head = [c.name, c.organization].filter(Boolean).join(' – ');
      L.push(`• ${head}${c.kind ? `  (${c.kind})` : ''}`);
      if (c.phone) L.push(`    Telefon: ${c.phone}`);
      if (c.email) L.push(`    E-Mail:  ${c.email}`);
      if (c.address) L.push(`    Adresse: ${c.address}`);
      if (c.instructions) {
        L.push('    Zu regeln:');
        for (const line of c.instructions.split(/\r?\n/)) L.push(`      ${line}`);
      }
      L.push('');
    }
  }

  if (view.bequests.length) {
    L.push('', `── Persönliche Gegenstände für Sie ${'─'.repeat(16)}`, '');
    for (const b of view.bequests) {
      L.push(`• ${b.name}`);
      if (b.description) L.push(`    Beschreibung: ${b.description}`);
      if (b.location) L.push(`    Aufbewahrungsort: ${b.location}`);
      if (b.note) {
        L.push('    Notiz:');
        for (const line of b.note.split(/\r?\n/)) L.push(`      ${line}`);
      }
      L.push('');
    }
  }

  L.push(rule, '  Bitte vertraulich behandeln.', rule);
  return L.join('\n');
}

/** Sicherer Datei-/Ordnername (ohne Sonderzeichen). */
function safeName(s: string): string {
  return s.replace(/[^\p{L}\p{N}._ -]+/gu, '_').replace(/^[ _]+|[ _]+$/g, '') || 'Datei';
}

/** Dateiname für den Text-Export, aus dem Empfängernamen abgeleitet. */
export function exportFilename(recipientName: string): string {
  return `Nachlass_${safeName(recipientName).replace(/ /g, '_')}.txt`;
}

/** Basis-Dateiname (ohne Endung) für den ZIP-Export. */
export function exportBasename(recipientName: string): string {
  return `Nachlass_${safeName(recipientName).replace(/ /g, '_')}`;
}

/**
 * Baut ein ZIP-Archiv mit allen freigegebenen Daten des Empfängers:
 * eine Textzusammenfassung + alle zugeordneten Dateien (entschlüsselt).
 */
export async function buildRecipientZip(
  recipientId: number,
  recipientName: string,
): Promise<Buffer> {
  const view = buildRecipientView(recipientId);
  const zip = new JSZip();

  // Textzusammenfassung
  zip.file(exportFilename(recipientName), renderRecipientText(recipientName, view));

  // Alle zugeordneten Dateien (entschlüsselt) unter "Dateien/"
  const files = db
    .prepare(
      `SELECT f.filename, f.storage_name, e.title AS entry_title
         FROM files f
         JOIN entries e ON e.id = f.entry_id
         JOIN entry_recipients er ON er.entry_id = f.entry_id
         WHERE er.recipient_id = ?`,
    )
    .all(recipientId) as { filename: string; storage_name: string; entry_title: string }[];

  const used = new Set<string>();
  for (const f of files) {
    try {
      const enc = await readFile(join(config.UPLOAD_DIR, f.storage_name));
      const data = decryptBuffer(enc);
      // Kollisionen vermeiden: Eintragstitel als Unterordner
      let path = `Dateien/${safeName(f.entry_title)}/${safeName(f.filename)}`;
      let n = 2;
      while (used.has(path)) {
        path = `Dateien/${safeName(f.entry_title)}/${n}_${safeName(f.filename)}`;
        n++;
      }
      used.add(path);
      zip.file(path, data);
    } catch {
      // Fehlende/defekte Datei überspringen, Rest trotzdem exportieren
    }
  }

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
