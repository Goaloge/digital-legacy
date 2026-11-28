import { db } from './db.js';

/**
 * Kategorien der Einträge – datenbankgestützt. Die Standard-Kategorien
 * werden beim ersten Start angelegt; eigene Kategorien kann der Nutzer
 * unter „Kategorien verwalten" hinzufügen, umbenennen und (wenn ungenutzt)
 * löschen.
 */

const BUILTIN: { key: string; label: string }[] = [
  { key: 'account', label: 'Accounts & Logins' },
  { key: 'phone', label: 'Handy-Daten' },
  { key: 'access', label: 'Zugänge' },
  { key: 'club', label: 'Vereinsdaten' },
  { key: 'freq_homepage', label: 'Frequenzbetrieb Homepage' },
  { key: 'freq_forum', label: 'Frequenzbetrieb Forum' },
  { key: 'software', label: 'Software-Lizenzen' },
  { key: 'document', label: 'Dokumente' },
  { key: 'message', label: 'Persönliche Nachricht' },
];

// Standard-Kategorien sicherstellen (nur anlegen, vorhandene nicht überschreiben).
const seedStmt = db.prepare(
  'INSERT OR IGNORE INTO categories (key, label, sort_order, builtin) VALUES (?, ?, ?, 1)',
);
BUILTIN.forEach((c, i) => seedStmt.run(c.key, c.label, i));

export interface CategoryRow {
  key: string;
  label: string;
  sort_order: number;
  builtin: number;
}

/** Geordnete Zuordnung { key: label } – für Formulare und Anzeige. */
export function getCategoryMap(): Record<string, string> {
  const rows = db
    .prepare('SELECT key, label FROM categories ORDER BY sort_order, label')
    .all() as { key: string; label: string }[];
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.label;
  return map;
}

/** Liste mit Nutzungszähler (wie viele Einträge die Kategorie verwenden). */
export function getCategoryList(): (CategoryRow & { count: number })[] {
  return db
    .prepare(
      `SELECT c.key, c.label, c.sort_order, c.builtin,
              (SELECT COUNT(*) FROM entries e WHERE e.category = c.key) AS count
         FROM categories c ORDER BY c.sort_order, c.label`,
    )
    .all() as (CategoryRow & { count: number })[];
}

function slugify(label: string): string {
  const base = label
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return 'cat_' + (base || 'neu');
}

/** Neue eigene Kategorie anlegen. Gibt den erzeugten key zurück. */
export function addCategory(label: string): string {
  const clean = label.trim();
  if (!clean) throw new Error('Bezeichnung fehlt');
  let key = slugify(clean);
  // Eindeutigkeit sicherstellen
  const exists = db.prepare('SELECT 1 FROM categories WHERE key = ?');
  let n = 2;
  let candidate = key;
  while (exists.get(candidate)) candidate = `${key}_${n++}`;
  key = candidate;
  const max =
    (db.prepare('SELECT MAX(sort_order) m FROM categories').get() as { m: number | null }).m ?? 0;
  db.prepare(
    'INSERT INTO categories (key, label, sort_order, builtin) VALUES (?, ?, ?, 0)',
  ).run(key, clean, max + 1);
  return key;
}

export function renameCategory(key: string, label: string): void {
  const clean = label.trim();
  if (!clean) return;
  db.prepare('UPDATE categories SET label = ? WHERE key = ?').run(clean, key);
}

/** Löscht eine eigene, ungenutzte Kategorie. Gibt eine Fehlermeldung zurück oder null. */
export function deleteCategory(key: string): string | null {
  const row = db.prepare('SELECT builtin FROM categories WHERE key = ?').get(key) as
    | { builtin: number }
    | undefined;
  if (!row) return 'Kategorie nicht gefunden.';
  if (row.builtin) return 'Standard-Kategorien können nicht gelöscht werden.';
  const inUse = (
    db.prepare('SELECT COUNT(*) c FROM entries WHERE category = ?').get(key) as { c: number }
  ).c;
  if (inUse > 0) return `Diese Kategorie wird noch von ${inUse} Eintrag/Einträgen verwendet.`;
  db.prepare('DELETE FROM categories WHERE key = ?').run(key);
  return null;
}
