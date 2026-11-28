import { encrypt, decrypt } from './crypto.js';

/**
 * Adressbuch-Kontakt: eine Stelle/Person, die im Nachlassfall zu benachrichtigen
 * oder zu informieren ist – mit Anweisung, was dort zu regeln gilt.
 * Alle Felder werden als verschlüsseltes JSON gespeichert.
 */
export interface Contact {
  name: string; // Ansprechpartner oder Institution
  organization: string; // Firma/Verein (optional)
  kind: string; // Art, z. B. Versicherung, Arbeitgeber, Verein, Bank, Abo
  phone: string;
  email: string;
  address: string;
  instructions: string; // Was ist dort zu regeln?
}

export function emptyContact(): Contact {
  return {
    name: '',
    organization: '',
    kind: '',
    phone: '',
    email: '',
    address: '',
    instructions: '',
  };
}

export function encodeContact(c: Contact): string {
  return encrypt(JSON.stringify(c));
}

export function decodeContact(dataEnc: string): Contact {
  return { ...emptyContact(), ...(JSON.parse(decrypt(dataEnc)) as Partial<Contact>) };
}
