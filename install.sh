#!/usr/bin/env bash
#
# Digitaler Nachlass / Digital Legacy — interactive installer
# Interaktiver Installer: prüft Voraussetzungen, erzeugt Schlüssel, legt .env an,
# baut und startet den Docker-Container.
#
# Usage:  ./install.sh
#
set -euo pipefail
cd "$(dirname "$0")"

# ---------------------------------------------------------------------------
# Language / Sprache
# ---------------------------------------------------------------------------
LANG_CHOICE=""
while [ -z "$LANG_CHOICE" ]; do
  printf "Sprache / Language — [d] Deutsch  [e] English: "
  read -r ans || true
  case "${ans:-}" in
    d|D|de|DE|"") LANG_CHOICE="de" ;;
    e|E|en|EN)    LANG_CHOICE="en" ;;
    *) echo "??" ;;
  esac
done

msg() { # msg <de> <en>
  if [ "$LANG_CHOICE" = "en" ]; then printf "%s\n" "$2"; else printf "%s\n" "$1"; fi
}
ask() { # ask <de> <en> <default> -> prints value on stdout
  local prompt; if [ "$LANG_CHOICE" = "en" ]; then prompt="$2"; else prompt="$1"; fi
  local def="${3:-}"
  if [ -n "$def" ]; then printf "%s [%s]: " "$prompt" "$def" >&2; else printf "%s: " "$prompt" >&2; fi
  local val; read -r val || true
  printf "%s" "${val:-$def}"
}

echo
msg "=== Digitaler Nachlass — Installation ===" "=== Digital Legacy — Installation ==="
echo

# ---------------------------------------------------------------------------
# 1) Voraussetzungen / Prerequisites
# ---------------------------------------------------------------------------
msg "1) Voraussetzungen prüfen …" "1) Checking prerequisites …"
missing=0
for cmd in docker openssl; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    msg "   ❌ fehlt: $cmd" "   ❌ missing: $cmd"; missing=1
  else
    msg "   ✅ $cmd" "   ✅ $cmd"
  fi
done
if ! docker compose version >/dev/null 2>&1; then
  msg "   ❌ 'docker compose' nicht verfügbar" "   ❌ 'docker compose' not available"; missing=1
else
  msg "   ✅ docker compose" "   ✅ docker compose"
fi
if [ "$missing" -ne 0 ]; then
  echo
  msg "Bitte die fehlenden Programme installieren und erneut starten." \
      "Please install the missing programs and run again."
  exit 1
fi

# ---------------------------------------------------------------------------
# 2) .env anlegen / create .env
# ---------------------------------------------------------------------------
echo
if [ -f .env ]; then
  msg "2) .env existiert bereits — wird NICHT überschrieben." "2) .env already exists — will NOT be overwritten."
  KEEP_ENV=1
else
  KEEP_ENV=0
  msg "2) Konfiguration (.env) anlegen …" "2) Creating configuration (.env) …"
  BASE_URL=$(ask "Öffentliche URL (z. B. https://nachlass.deinedomain.de)" \
                 "Public URL (e.g. https://legacy.yourdomain.com)" "http://localhost:3000")
  SMTP_HOST=$(ask "SMTP-Server (leer lassen für später)" "SMTP host (leave empty for later)" "")
  SMTP_USER=""; SMTP_PASS=""; MAIL_FROM=""
  if [ -n "$SMTP_HOST" ]; then
    SMTP_USER=$(ask "SMTP-Benutzer / Absenderadresse" "SMTP user / sender address" "")
    SMTP_PASS=$(ask "SMTP-Passwort" "SMTP password" "")
    MAIL_FROM="Digitaler Nachlass <${SMTP_USER}>"
  fi

  MASTER_KEY="$(openssl rand -base64 32)"
  SESSION_SECRET="$(openssl rand -base64 24)"

  {
    echo "NODE_ENV=production"
    echo "PORT=3000"
    echo "HOST=0.0.0.0"
    echo "BASE_URL=${BASE_URL}"
    echo "DB_PATH=/data/nachlass.db"
    echo "UPLOAD_DIR=/data/uploads"
    echo "MASTER_KEY=${MASTER_KEY}"
    echo "SESSION_SECRET=${SESSION_SECRET}"
    echo "SMTP_HOST=${SMTP_HOST}"
    echo "SMTP_PORT=587"
    echo "SMTP_SECURE=false"
    echo "SMTP_USER=${SMTP_USER}"
    echo "SMTP_PASS=${SMTP_PASS}"
    echo "MAIL_FROM=${MAIL_FROM:-Digitaler Nachlass <noreply@example.com>}"
    echo "CHECKIN_INTERVAL_DAYS=30"
    echo "REMINDER_1_DAYS=7"
    echo "REMINDER_2_DAYS=14"
    echo "REMINDER_3_DAYS=21"
    echo "RELEASE_DAYS=28"
    echo "ACCESS_REMINDER_DAYS=3,7,14,30"
  } > .env
  chmod 600 .env
  msg "   ✅ .env erstellt (Rechte 600)." "   ✅ .env created (permissions 600)."
  echo
  msg "   ⚠️  WICHTIG: Sichere den MASTER_KEY GETRENNT von der Datenbank!" \
      "   ⚠️  IMPORTANT: Store the MASTER_KEY SEPARATELY from the database!"
  msg "   Ohne ihn sind alle Daten unwiederbringlich verschlüsselt." \
      "   Without it, all data is irrecoverably encrypted."
  echo "   MASTER_KEY=${MASTER_KEY}"
fi

# ---------------------------------------------------------------------------
# 3) Bauen & starten / build & start
# ---------------------------------------------------------------------------
echo
msg "3) Container bauen und starten …" "3) Building and starting the container …"
docker compose up -d --build

echo
msg "✅ Fertig!" "✅ Done!"
BASE_URL_SHOW="$(grep -E '^BASE_URL=' .env | cut -d= -f2-)"
msg "Öffne im Browser: ${BASE_URL_SHOW}" "Open in your browser: ${BASE_URL_SHOW}"
msg "Beim ersten Aufruf richtest du dein Passwort ein (Ersteinrichtung)." \
    "On first visit you set up your password (initial setup)."
if [ "${KEEP_ENV:-0}" = "0" ]; then
  echo
  msg "Tipp: Hinter einem Reverse-Proxy (z. B. Caddy) lauscht die App nur auf 127.0.0.1:3000." \
      "Tip: behind a reverse proxy (e.g. Caddy) the app only listens on 127.0.0.1:3000."
fi
