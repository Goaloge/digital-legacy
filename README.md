# Digitale Nachlassverwaltung

Eine privat betriebene Anwendung zur sicheren Verwahrung sensibler Daten
(Zugänge, Handy-Daten, Vereinsdaten, Dokumente, Nachrichten) mit
**E-Mail-Totmannschalter**. Bleibt dein Lebenszeichen dauerhaft aus, werden
ausgewählte Daten automatisch an die jeweils zugeordneten Hinterbliebenen
freigegeben.

## Funktionen

- 🔐 **Verschlüsselung im Ruhezustand** (AES-256-GCM). Der Schlüssel liegt
  getrennt von der Datenbank – ein Diebstahl der DB-Datei allein nützt nichts.
- 👥 **Empfängerverwaltung** – pro Eintrag festlegen, wer was bekommt (n:m).
- 📎 **Datei-Upload** – verschlüsselt gespeichert.
- ⏱️ **Totmannschalter** per E-Mail mit gestuften Warnungen und
  „Ich lebe noch"-Bestätigung.
- ✅ **Test-Button** – Versand jederzeit gefahrlos prüfen, ohne die echte
  Freigabe auszulösen.
- 📜 **Protokoll** aller wichtigen Ereignisse.

## Technik

Node.js + TypeScript + Fastify · SQLite (eine Datei) · EJS-Views · Nodemailer ·
Docker.

## Lokal ausprobieren

```bash
npm install
npm run genkey        # erzeugt MASTER_KEY und SESSION_SECRET
cp .env.example .env  # dann Schlüssel aus genkey eintragen
npm run dev
# http://localhost:3000  → Ersteinrichtung
```

Ohne SMTP-Konfiguration werden E-Mails nur in der Konsole ausgegeben (praktisch
zum Testen).

## Betrieb auf dem netcup-vServer (Docker, neben Discourse)

1. Projekt auf den Server bringen (git/scp).
2. Schlüssel erzeugen und `.env` anlegen:
   ```bash
   npm install        # nur für genkey nötig, oder Schlüssel lokal erzeugen
   npm run genkey
   cp .env.example .env
   ```
   In `.env` eintragen: `MASTER_KEY`, `SESSION_SECRET`, die netcup-`SMTP_*`-Daten,
   und `BASE_URL=https://nachlass.deinedomain.de`.
3. Container starten:
   ```bash
   docker compose up -d --build
   ```
   Die App lauscht nur auf `127.0.0.1:3000`.
4. **Reverse-Proxy**: Leite `nachlass.deinedomain.de` auf `127.0.0.1:3000`
   weiter und lass HTTPS terminieren. Dein bestehendes Discourse bleibt
   unberührt. (Details je nach Proxy – nginx/Caddy/Traefik.)
5. Im Browser `https://nachlass.deinedomain.de` öffnen → **Ersteinrichtung**.

## ⚠️ Wichtig: Schlüssel & Backup

- **`MASTER_KEY` getrennt sichern** (z. B. Passwort-Manager + ausgedruckt an
  sicherem Ort). Geht er verloren, sind alle Daten unwiederbringlich verloren.
- **Backups** umfassen zwei Dinge, die zusammengehören: das Docker-Volume
  `nachlass-data` (DB + verschlüsselte Dateien) **und** den `MASTER_KEY`.
- Empfehlung aus dem Konzept: zusätzlich ein physischer **Notfall-Umschlag**
  mit den wichtigsten Zugängen als Rückfallebene.

## Fristen anpassen

Über die Umgebungsvariablen in `.env`
(`CHECKIN_INTERVAL_DAYS`, `REMINDER_*_DAYS`, `RELEASE_DAYS`).

## Rechtlicher Hinweis

Der Totmannschalter regelt die *technische* Übergabe von Zugangsdaten, nicht die
*rechtliche* Befugnis. Für Banking-/Behördenangelegenheiten sind zusätzlich
Vollmacht und testamentarische Regelung nötig. Dies ist keine Rechtsberatung.
