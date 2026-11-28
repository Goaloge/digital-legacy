import { encrypt, decrypt } from './crypto.js';

/**
 * Persönlicher Gegenstand (Vermächtnis): ein Erinnerungsstück o. Ä., das einer
 * bestimmten Person zugedacht ist. Alle Felder werden verschlüsselt als JSON
 * gespeichert.
 */
export interface Bequest {
  name: string; // Bezeichnung des Gegenstands
  description: string; // nähere Beschreibung (Merkmale, Erkennung)
  location: string; // Aufbewahrungsort
  note: string; // persönliche Notiz / Begründung
}

export function emptyBequest(): Bequest {
  return { name: '', description: '', location: '', note: '' };
}

export function encodeBequest(b: Bequest): string {
  return encrypt(JSON.stringify(b));
}

export function decodeBequest(dataEnc: string): Bequest {
  return { ...emptyBequest(), ...(JSON.parse(decrypt(dataEnc)) as Partial<Bequest>) };
}
