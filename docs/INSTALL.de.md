# Installationsanleitung (Deutsch)

> English version: [INSTALL.en.md](INSTALL.en.md)

Diese Anleitung beschreibt die Installation der **digitalen Nachlassverwaltung** auf
einem eigenen Server (z. B. einem netcup-vServer) mit Docker.

---

## 1. Voraussetzungen

- Ein Linux-Server (Root-/SSH-Zugang), z. B. netcup vServer
- **Docker** und **Docker Compose** installiert
- Eine (Sub-)Domain, die auf den Server zeigt (für HTTPS), z. B. `nachlass.deinedomain.de`
- Ein E-Mail-Postfach mit SMTP-Zugang (für Erinnerungen und Freigabe-Mails)

---

## 2. Schnellinstallation mit dem Installer

```bash
git clone https://github.com/<DEIN-GITHUB-NAME>/digital-legacy.git
cd digital-legacy
./install.sh
```

Der Installer führt dich durch:

1. **Sprache** (Deutsch/Englisch) für die Installer-Meldungen
2. **Voraussetzungen prüfen** (docker, docker compose, openssl)
3. **Konfiguration** – er fragt die öffentliche URL und optional die SMTP-Daten ab und
   **erzeugt automatisch** `MASTER_KEY` und `SESSION_SECRET`
4. **Bauen & Starten** des Containers

> ⚠️ **Wichtig:** Der Installer zeigt dir den `MASTER_KEY`. **Sichere ihn getrennt von der
> Datenbank** (z. B. im Passwort-Manager und zusätzlich ausgedruckt). Geht er verloren,
> sind alle Daten unwiederbringlich verschlüsselt.

Nach dem Start öffnest du die angezeigte URL im Browser und richtest bei der
**Ersteinrichtung** dein Passwort und die Sprache ein.

---

## 3. Manuelle Installation (Alternative)

```bash
git clone https://github.com/<DEIN-GITHUB-NAME>/digital-legacy.git
cd digital-legacy

# Schlüssel erzeugen
echo "MASTER_KEY=$(openssl rand -base64 32)"
echo "SESSION_SECRET=$(openssl rand -base64 24)"

# .env aus Vorlage anlegen und Werte eintragen
cp .env.example .env
nano .env     # MASTER_KEY, SESSION_SECRET, BASE_URL, SMTP_* eintragen

# Starten
docker compose up -d --build
```

---

## 4. HTTPS / Reverse-Proxy

Die App lauscht standardmäßig nur auf `127.0.0.1:3000`. Ein Reverse-Proxy davor
terminiert HTTPS und leitet deine Domain an die App weiter.

**Beispiel mit Caddy** (`/etc/caddy/Caddyfile`):

```
nachlass.deinedomain.de {
    reverse_proxy 127.0.0.1:3000
}
```

Caddy holt automatisch ein gültiges Let's-Encrypt-Zertifikat. Läuft bereits ein anderer
Dienst (z. B. ein Discourse-Forum) auf Port 80/443, muss dieser so umgestellt werden, dass
der Proxy die Ports übernimmt (siehe Dokumentation des jeweiligen Dienstes).

---

## 5. Ersteinrichtung

1. `https://nachlass.deinedomain.de` öffnen
2. **Sprache** wählen (Deutsch/Englisch)
3. E-Mail und ein **starkes Passwort** (mind. 10 Zeichen) festlegen
4. Unter **Einstellungen** den E-Mail-Versand testen (Test-Button)

---

## 6. Updates

```bash
cd digital-legacy
git pull
docker compose up -d --build
```

Deine `.env` und die Daten (Docker-Volume) bleiben erhalten; neue Datenbankfelder werden
beim Start automatisch angelegt.

---

## 7. Backup

Ein vollständiges Backup besteht aus **zwei Teilen, die zusammengehören**:

```bash
# 1) Daten (Docker-Volume) sichern
docker run --rm -v digital-legacy_nachlass-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/nachlass-backup-$(date +%F).tgz -C /data .
```

```bash
# 2) MASTER_KEY aus der .env getrennt aufbewahren (Passwort-Manager)
grep MASTER_KEY .env
```

> Das Daten-Backup ist ohne den `MASTER_KEY` wertlos – und umgekehrt. Beide getrennt sichern.

---

## 8. Rechtlicher Hinweis

Dieses Programm regelt die **technische** Übergabe von Zugangsdaten. Es ersetzt **keine
rechtliche** Regelung (Vollmacht, Testament, Sorgerechtsverfügung bei minderjährigen Kindern).
Es ist keine Rechtsberatung.
