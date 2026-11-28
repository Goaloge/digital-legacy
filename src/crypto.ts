import crypto from 'node:crypto';
import { config } from './config.js';

/**
 * Sicherheitskern: AES-256-GCM Verschlüsselung im Ruhezustand.
 *
 * Der Master-Schlüssel (MASTER_KEY) wird GETRENNT von der Datenbank aufbewahrt.
 * Ein Angreifer, der nur die DB-Datei erbeutet, findet ausschließlich
 * verschlüsselte Daten und kann ohne den Schlüssel nichts entschlüsseln.
 *
 * Nach der Freigabe durch den Totmannschalter kann das System die Daten
 * automatisch entschlüsseln und den Hinterbliebenen bereitstellen – deshalb
 * liegt der Schlüssel serverseitig vor (bewusste Entscheidung für einfachen
 * Zugang der Angehörigen, siehe Konzept).
 */

const ALGO = 'aes-256-gcm';
const IV_LEN = 12; // 96 bit, empfohlen für GCM
const KEY_LEN = 32; // 256 bit

function loadKey(): Buffer {
  const raw = Buffer.from(config.MASTER_KEY, 'base64');
  if (raw.length !== KEY_LEN) {
    throw new Error(
      `MASTER_KEY muss ${KEY_LEN} Byte (Base64) lang sein, ist aber ${raw.length}. ` +
        'Neuen Schlüssel erzeugen mit: npm run genkey',
    );
  }
  return raw;
}

const KEY = loadKey();

/**
 * Verschlüsselt einen String. Ergebnisformat (Base64):
 * iv (12B) || authTag (16B) || ciphertext
 */
export function encrypt(plaintext: string): string {
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv(ALGO, KEY, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ct]).toString('base64');
}

export function decrypt(packed: string): string {
  const buf = Buffer.from(packed, 'base64');
  const iv = buf.subarray(0, IV_LEN);
  const tag = buf.subarray(IV_LEN, IV_LEN + 16);
  const ct = buf.subarray(IV_LEN + 16);
  const decipher = crypto.createDecipheriv(ALGO, KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

/** Verschlüsselt beliebige Binärdaten (für Datei-Uploads). Gibt einen Buffer zurück. */
export function encryptBuffer(data: Buffer): Buffer {
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv(ALGO, KEY, iv);
  const ct = Buffer.concat([cipher.update(data), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ct]);
}

export function decryptBuffer(packed: Buffer): Buffer {
  const iv = packed.subarray(0, IV_LEN);
  const tag = packed.subarray(IV_LEN, IV_LEN + 16);
  const ct = packed.subarray(IV_LEN + 16);
  const decipher = crypto.createDecipheriv(ALGO, KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

/** Kryptographisch sicheres Zufallstoken (z. B. für Zugangslinks). */
export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

/** SHA-256-Hash eines Tokens (Tokens werden nur gehasht gespeichert). */
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}
