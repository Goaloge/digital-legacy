import { randomBytes } from 'node:crypto';

// Erzeugt einen 32-Byte-Schlüssel (Base64) für MASTER_KEY
// und ein Session-Secret. Ausgabe zum Kopieren in die .env.
console.log('MASTER_KEY=' + randomBytes(32).toString('base64'));
console.log('SESSION_SECRET=' + randomBytes(24).toString('base64'));
