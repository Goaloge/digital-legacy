# 🕊️ Digitaler Nachlass · Digital Legacy

*Deutsch unten · English below*

A self-hosted **digital legacy manager** with a **dead man's switch**: store sensitive
access data, files, personal belongings and contacts encrypted on your own server, and have
them released automatically to the right people if you stop responding. Bilingual UI
(German/English).

---

## 🇩🇪 Deutsch

Eine selbst gehostete **digitale Nachlassverwaltung** mit **Totmannschalter**. Du hinterlegst
Zugangsdaten, Dateien, persönliche Gegenstände und Kontakte **verschlüsselt** auf deinem
eigenen Server. Reagierst du über längere Zeit nicht mehr auf die Bestätigungs-E-Mails, werden
die Daten gestuft gewarnt und schließlich automatisch an die jeweils zugeordneten
Hinterbliebenen freigegeben.

### Funktionen

**Sicherheit**
- 🔐 **Verschlüsselung im Ruhezustand** (AES-256-GCM) für alle sensiblen Inhalte, Dateien und Links; der `MASTER_KEY` liegt getrennt von der Datenbank
- 🔑 **Zwei-Faktor-Authentifizierung** (TOTP, kompatibel mit Google Authenticator/Aegis/1Password) mit QR-Code-Einrichtung und einmaligen **Wiederherstellungscodes**; Deaktivieren nur mit Passwort
- 🔓 Eigentümer-Login mit **Argon2**-Passwort-Hash und signiertem Session-Cookie
- 📜 Ereignis-**Protokoll** (Audit-Log)

**Totmannschalter**
- ⏱️ Lebenszeichen per **E-Mail-Bestätigung** mit gestuften Warnungen und „Ich lebe noch"-Knopf
- 🔗 Sicherer Bestätigungslink (geheimes Token), pausierbar (z. B. für Reisen)
- 🚨 Manuelle Sofort-Freigabe und **Test-Freigabe** (sicherer Testbetrieb: alle E-Mails gehen nur an die Test-Adresse)
- ⚙️ Alle Fristen konfigurierbar

**Daten & Vergabe**
- 🗂️ **Einträge** mit getrennten Feldern für Benutzername/Passwort, freien Notizen, anklickbaren **Links** (sicher geprüft) und **verschlüsselten Datei-Uploads** (austauschbar)
- 🏷️ **Eigene Kategorien** anlegen/umbenennen/löschen (plus Standardkategorien)
- 🔍 **Suche** und **Kategorie-Filter** in der Eintragsliste
- 🎁 **Persönliche Gegenstände** (Vergabe von Erinnerungsstücken: Bezeichnung, Beschreibung, Aufbewahrungsort, persönliche Notiz)
- 📇 **Adressbuch** zu benachrichtigender Stellen (Versicherung, Arbeitgeber, Verein …) mit Anweisung „was zu regeln ist"
- 🎯 Jeder Eintrag/Gegenstand/Kontakt lässt sich gezielt einzelnen Hinterbliebenen zuordnen

**Hinterbliebene**
- 👥 Name, E-Mail, Beziehung, **Anschrift**, **zwei Telefonnummern** (Mobil/Festnetz)
- 👶 Kennzeichen „minderjährig" und **Bevollmächtigter / gesetzlicher Vertreter** (Name/E-Mail/Telefon); die Freigabe geht dann auch an diesen
- 👁️ **Vorschau** je Person – so, wie der Hinterbliebene seine Seite sehen wird

**Freigabe & Zustellung**
- ✉️ Persönliche, zeitlich begrenzte Zugangslinks; Entschlüsselung nur beim Öffnen im Arbeitsspeicher
- 🔁 **Automatische Erinnerungen** an Personen, die ihren Zugang noch nicht geöffnet haben
- 🧾 Übersichtliche Empfänger-Seite (nach Kategorien gegliedert, Zusammenfassung, Sprungmenü)
- 📦 **Export** für Hinterbliebene: alles als **ZIP** (Text + Dateien), **Drucken/PDF**, reine **Textdatei**

**Hauptnachlassverwalter (Verwalter-Portal)**
- 🧑‍⚖️ Eigenes, geschütztes Portal zum **Zustellstatus prüfen** (geöffnet / offen)
- 📇 Sieht alle **Kontaktdaten** (Telefon/Anschrift) der Hinterbliebenen und des Adressbuchs – ohne Einblick in vertrauliche Inhalte
- 📨 Links **erneut senden** – einzeln, an alle offenen oder an eine **geänderte E-Mail-Adresse**
- 👁️ Vorschau der Verwalteransicht für den Eigentümer

**E-Mails & Oberfläche**
- 📝 Anpassbare E-Mails: Absendername, Briefkopf, Fußzeile, **Betreff/Text der Freigabe-Mail** mit Platzhaltern und Live-Vorschau
- 🧪 Test-Knopf für den E-Mail-Versand
- 🌍 **Sprachumschaltung Deutsch/Englisch**

**Betrieb**
- 🐳 **Docker**-Deployment, interaktiver **Installer** (`install.sh`), geführte Web-Ersteinrichtung
- 🔄 Automatische Datenbank-Migrationen, Reverse-Proxy-tauglich, Backup-Anleitung

### Schnellstart
```bash
git clone https://github.com/<DEIN-GITHUB-NAME>/digital-legacy.git
cd digital-legacy
./install.sh
```
Ausführliche Anleitung: **[docs/INSTALL.de.md](docs/INSTALL.de.md)**

### Technik
Node.js + TypeScript + Fastify · SQLite · EJS · Nodemailer · Docker.

> ⚠️ Keine Rechtsberatung. Das Programm regelt die *technische* Übergabe, nicht die
> *rechtliche* (Vollmacht, Testament, Sorgerecht). Den `MASTER_KEY` getrennt von der
> Datenbank sichern – ohne ihn sind die Daten unwiederbringlich verschlüsselt.

---

## 🇬🇧 English

A self-hosted **digital legacy manager** with a **dead man's switch**. You store access data,
files, personal belongings and contacts **encrypted** on your own server. If you stop
responding to the confirmation emails for a long time, the data is escalated through warnings
and finally released automatically to the assigned beneficiaries.

### Features

**Security**
- 🔐 **Encryption at rest** (AES-256-GCM) for all sensitive contents, files and links; the `MASTER_KEY` is stored separately from the database
- 🔑 **Two-factor authentication** (TOTP, compatible with Google Authenticator/Aegis/1Password) with QR-code setup and single-use **recovery codes**; disabling requires the password
- 🔓 Owner login with **Argon2** password hashing and a signed session cookie
- 📜 Event **audit log**

**Dead man's switch**
- ⏱️ Proof of life via **email confirmation** with staged warnings and an "I'm still here" button
- 🔗 Secure confirmation link (secret token), can be paused (e.g. while travelling)
- 🚨 Manual immediate release and a **test release** (safe test mode: all emails go only to the test address)
- ⚙️ All deadlines configurable

**Data & assignment**
- 🗂️ **Entries** with separate username/password fields, free-form notes, clickable **links** (safely validated) and **encrypted file uploads** (replaceable)
- 🏷️ **Custom categories** – create/rename/delete (plus built-in ones)
- 🔍 **Search** and **category filter** in the entry list
- 🎁 **Personal belongings** (bequeathing keepsakes: name, description, location, personal note)
- 📇 **Address book** of organizations to notify (insurer, employer, club …) with "what to settle" instructions
- 🎯 Every entry/belonging/contact can be assigned to specific beneficiaries

**Beneficiaries**
- 👥 Name, email, relationship, **address**, **two phone numbers** (mobile/landline)
- 👶 "Minor" flag and **authorized representative / legal guardian** (name/email/phone); the release is then also sent to them
- 👁️ **Preview** per person – exactly how the beneficiary will see their page

**Release & delivery**
- ✉️ Personal, time-limited access links; decryption only happens in memory when opened
- 🔁 **Automatic reminders** to people who have not yet opened their access
- 🧾 Clear beneficiary page (grouped by category, summary, jump menu)
- 📦 **Export** for beneficiaries: everything as a **ZIP** (text + files), **print/PDF**, plain **text file**

**Estate administrator (admin portal)**
- 🧑‍⚖️ A dedicated, protected portal to **check delivery status** (opened / open)
- 📇 Sees all **contact details** (phone/address) of beneficiaries and the address book – without access to confidential contents
- 📨 **Resend** links – individually, to all open, or to a **changed email address**
- 👁️ Preview of the administrator view for the owner

**Emails & UI**
- 📝 Customizable emails: sender name, letterhead, footer, **release email subject/body** with placeholders and live preview
- 🧪 Test button for email delivery
- 🌍 **German/English language switch**

**Operation**
- 🐳 **Docker** deployment, interactive **installer** (`install.sh`), guided web first-run setup
- 🔄 Automatic database migrations, reverse-proxy ready, backup guide

### Quick start
```bash
git clone https://github.com/<YOUR-GITHUB-NAME>/digital-legacy.git
cd digital-legacy
./install.sh
```
Full guide: **[docs/INSTALL.en.md](docs/INSTALL.en.md)**

### Tech stack
Node.js + TypeScript + Fastify · SQLite · EJS · Nodemailer · Docker.

> ⚠️ Not legal advice. The software handles the *technical* handover, not the *legal* one
> (power of attorney, will, custody). Keep the `MASTER_KEY` separate from the database –
> without it the data is irrecoverably encrypted.

---

## License
MIT — see [LICENSE](LICENSE).
