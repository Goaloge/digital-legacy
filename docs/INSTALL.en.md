# Installation guide (English)

> Deutsche Version: [INSTALL.de.md](INSTALL.de.md)

This guide describes how to install the **digital legacy manager** on your own server
(e.g. a VPS) using Docker.

---

## 1. Prerequisites

- A Linux server (root/SSH access), e.g. a VPS
- **Docker** and **Docker Compose** installed
- A (sub)domain pointing to the server (for HTTPS), e.g. `legacy.yourdomain.com`
- An email mailbox with SMTP access (for reminders and release emails)

---

## 2. Quick install with the installer

```bash
git clone https://github.com/<YOUR-GITHUB-NAME>/digital-legacy.git
cd digital-legacy
./install.sh
```

The installer walks you through:

1. **Language** (German/English) for the installer messages
2. **Prerequisite check** (docker, docker compose, openssl)
3. **Configuration** – it asks for the public URL and optionally the SMTP details and
   **generates** `MASTER_KEY` and `SESSION_SECRET` automatically
4. **Build & start** the container

> ⚠️ **Important:** The installer shows you the `MASTER_KEY`. **Store it separately from the
> database** (e.g. in a password manager and additionally printed out). If it is lost, all
> data is irrecoverably encrypted.

After startup, open the shown URL in your browser and set your password and language during
the **initial setup**.

---

## 3. Manual installation (alternative)

```bash
git clone https://github.com/<YOUR-GITHUB-NAME>/digital-legacy.git
cd digital-legacy

# Generate keys
echo "MASTER_KEY=$(openssl rand -base64 32)"
echo "SESSION_SECRET=$(openssl rand -base64 24)"

# Create .env from template and fill in the values
cp .env.example .env
nano .env     # set MASTER_KEY, SESSION_SECRET, BASE_URL, SMTP_*

# Start
docker compose up -d --build
```

---

## 4. HTTPS / reverse proxy

By default the app only listens on `127.0.0.1:3000`. A reverse proxy in front terminates
HTTPS and forwards your domain to the app.

**Example with Caddy** (`/etc/caddy/Caddyfile`):

```
legacy.yourdomain.com {
    reverse_proxy 127.0.0.1:3000
}
```

Caddy automatically obtains a valid Let's Encrypt certificate. If another service already
uses ports 80/443, reconfigure it so the proxy can take over those ports.

---

## 5. Initial setup

1. Open `https://legacy.yourdomain.com`
2. Choose the **language** (German/English)
3. Set an email and a **strong password** (at least 10 characters)
4. Under **Settings**, test the email delivery (test button)

---

## 6. Updates

```bash
cd digital-legacy
git pull
docker compose up -d --build
```

Your `.env` and the data (Docker volume) are preserved; new database fields are created
automatically on startup.

---

## 7. Backup

A complete backup consists of **two parts that belong together**:

```bash
# 1) Back up the data (Docker volume)
docker run --rm -v digital-legacy_nachlass-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/legacy-backup-$(date +%F).tgz -C /data .
```

```bash
# 2) Keep the MASTER_KEY from .env separately (password manager)
grep MASTER_KEY .env
```

> The data backup is worthless without the `MASTER_KEY` – and vice versa. Store both separately.

---

## 8. Legal note

This software handles the **technical** handover of access data. It does **not** replace any
**legal** arrangement (power of attorney, will, custody designation for minor children).
It is not legal advice.
