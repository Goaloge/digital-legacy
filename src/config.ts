import 'dotenv/config';
import { z } from 'zod';

/**
 * Zentrale Konfiguration. Alle Werte kommen aus Umgebungsvariablen (.env).
 * Sensible Defaults sind auf Sicherheit ausgelegt.
 */
const schema = z.object({
  NODE_ENV: z.enum(['development', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  HOST: z.string().default('0.0.0.0'),

  // Öffentliche Basis-URL, unter der die App erreichbar ist (für Links in E-Mails).
  BASE_URL: z.string().url().default('http://localhost:3000'),

  // Pfad zur SQLite-Datenbank (im Docker-Volume).
  DB_PATH: z.string().default('./data/nachlass.db'),

  // Verzeichnis für verschlüsselte Datei-Uploads.
  UPLOAD_DIR: z.string().default('./data/uploads'),

  // 32-Byte-Schlüssel (Base64), GETRENNT von der DB aufbewahren. Pflicht in Produktion.
  MASTER_KEY: z.string().min(1, 'MASTER_KEY fehlt – siehe README (npm run genkey).'),

  // Secret zum Signieren der Session-Cookies.
  SESSION_SECRET: z.string().min(16, 'SESSION_SECRET zu kurz (min. 16 Zeichen).'),

  // SMTP-Zugang (netcup-Postfach) für den E-Mail-Versand.
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_SECURE: z.coerce.boolean().default(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().default('Digitaler Nachlass <noreply@example.com>'),

  // Totmannschalter-Fristen in Tagen (Standardvorschlag aus dem Konzept).
  CHECKIN_INTERVAL_DAYS: z.coerce.number().default(30),
  REMINDER_1_DAYS: z.coerce.number().default(7),
  REMINDER_2_DAYS: z.coerce.number().default(14),
  REMINDER_3_DAYS: z.coerce.number().default(21),
  RELEASE_DAYS: z.coerce.number().default(28),

  // Nach der Freigabe: Erinnerungen an Empfänger, die ihren Zugang noch nicht
  // geöffnet haben (Tage nach Freigabe, kommagetrennt).
  ACCESS_REMINDER_DAYS: z.string().default('3,7,14,30'),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Ungültige Konfiguration:');
  for (const issue of parsed.error.issues) {
    console.error(`   - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

export const config = parsed.data;
export const isProd = config.NODE_ENV === 'production';
