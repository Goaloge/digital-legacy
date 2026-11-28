#!/usr/bin/env bash
#
# Update-Skript: packt das Projekt, lädt es auf den vServer und startet
# den Container neu. Auf deinem Mac im Projektordner ausführen:
#
#     ./deploy.sh
#
# Beim ersten Mal einmalig ausführbar machen:  chmod +x deploy.sh
#
# Konfiguration: lege eine Datei .deploy.conf neben diesem Skript an
# (Vorlage: .deploy.conf.example). Alternativ Server als Argument:
#     ./deploy.sh root@5.86.231.136
#
set -euo pipefail

# In den Ordner wechseln, in dem dieses Skript liegt (verträgt Leerzeichen im Pfad).
cd "$(dirname "$0")"

# --- Konfiguration laden ---
REMOTE_DIR="/opt/nachlass"
SERVER=""
if [ -f .deploy.conf ]; then
  # shellcheck disable=SC1091
  source .deploy.conf
fi
# Argument überschreibt die Konfigurationsdatei.
if [ "${1:-}" != "" ]; then
  SERVER="$1"
fi

if [ -z "$SERVER" ]; then
  echo "❌ Kein Server angegeben."
  echo "   Entweder .deploy.conf anlegen (siehe .deploy.conf.example)"
  echo "   oder:  ./deploy.sh root@DEINE-SERVER-IP"
  exit 1
fi

ARCHIVE="/tmp/nachlass-deploy.tgz"

echo "📦  Packe Projekt (ohne node_modules, dist, data, .env) …"
tar czf "$ARCHIVE" \
  --exclude node_modules \
  --exclude dist \
  --exclude data \
  --exclude .env \
  --exclude .git \
  --exclude .deploy.conf \
  .

echo "⬆️   Lade auf $SERVER hoch …"
scp "$ARCHIVE" "$SERVER:/tmp/nachlass-deploy.tgz"

echo "🚀  Entpacke und starte auf dem Server neu …"
# shellcheck disable=SC2087
ssh "$SERVER" bash -s <<EOF
set -euo pipefail
mkdir -p "$REMOTE_DIR"
tar xzf /tmp/nachlass-deploy.tgz -C "$REMOTE_DIR"
cd "$REMOTE_DIR"
docker compose up -d --build
rm -f /tmp/nachlass-deploy.tgz
echo "--- Status ---"
docker compose ps
EOF

rm -f "$ARCHIVE"
echo ""
echo "✅  Fertig. Deine .env und die Daten auf dem Server blieben unangetastet."
