import { getSetting } from './settings.js';

/**
 * Minimalistische Zweisprachigkeit (Deutsch/Englisch).
 * Der deutsche Text ist zugleich der Schlüssel. Für Englisch wird im Wörterbuch
 * nachgeschlagen; fehlt ein Eintrag, bleibt der deutsche Text stehen (nie leer).
 * Platzhalter {x} werden über das optionale vars-Objekt ersetzt.
 */
export type Lang = 'de' | 'en';

export function currentLang(): Lang {
  return getSetting('lang') === 'en' ? 'en' : 'de';
}

export function t(lang: Lang, s: string, vars?: Record<string, string | number>): string {
  let out = lang === 'en' && EN[s] != null ? EN[s] : s;
  if (vars) {
    for (const k of Object.keys(vars)) out = out.split(`{${k}}`).join(String(vars[k]));
  }
  return out;
}

// Englische Übersetzungen (Schlüssel = deutscher Originaltext).
const EN: Record<string, string> = {
  // --- Navigation / Layout ---
  'Einträge': 'Entries',
  'Hinterbliebene': 'Beneficiaries',
  'Gegenstände': 'Belongings',
  'Adressbuch': 'Address book',
  'Totmannschalter': 'Dead man’s switch',
  'Einstellungen': 'Settings',
  'Sicherheit': 'Security',
  'Abmelden': 'Log out',
  'Private Nachlassverwaltung · Alle Daten verschlüsselt gespeichert':
    'Private estate management · all data stored encrypted',

  // --- Allgemein / Buttons ---
  'Speichern': 'Save',
  'Abbrechen': 'Cancel',
  'löschen': 'delete',
  'entfernen': 'remove',
  'bearbeiten': 'edit',
  'Zurück': 'Back',
  'Zurück zu Einträgen': 'Back to entries',
  'niemand': 'nobody',
  'Anmelden': 'Log in',
  'Passwort': 'Password',
  'Name': 'Name',
  'E-Mail': 'Email',
  'Telefon': 'Phone',
  'Anschrift': 'Address',

  // --- Login / Setup ---
  'Ersteinrichtung': 'Initial setup',
  'Lege deinen Eigentümer-Zugang an. Dieses Passwort schützt alle hinterlegten Daten.':
    'Create your owner account. This password protects all stored data.',
  'Deine E-Mail (für Erinnerungen des Totmannschalters)':
    'Your email (for dead man’s switch reminders)',
  'Passwort (mind. 10 Zeichen)': 'Password (at least 10 characters)',
  'Passwort wiederholen': 'Repeat password',
  'Wichtig: Verwahre dieses Passwort sicher. Ohne es kommst du selbst nicht mehr an die Verwaltung.':
    'Important: keep this password safe. Without it, you lose access to the management area.',
  'Einrichten &amp; anmelden': 'Set up &amp; log in',
  'Sprache / Language': 'Language / Sprache',
  'Deutsch': 'German',
  'Englisch': 'English',
  'Falsches Passwort.': 'Wrong password.',

  // --- Dashboard ---
  'Übersicht': 'Overview',
  '✓ Ich lebe noch': '✓ I’m still here',
  'Tage ohne Bestätigung': 'days without confirmation',
  'Freigegeben.': 'Released.',
  'Die Daten wurden an die Hinterbliebenen freigegeben am {d}.':
    'The data was released to the beneficiaries on {d}.',
  'Der Totmannschalter ist <strong>pausiert</strong>.':
    'The dead man’s switch is <strong>paused</strong>.',
  '● Aktiv – alles in Ordnung': '● Active – all is well',
  '▲ Warnstufe {n} – bitte bestätigen': '▲ Warning level {n} – please confirm',
  '■ Freigegeben': '■ Released',
  'Nächste Erinnerung nach {a} Tagen, Freigabe nach {b} Tagen ohne Bestätigung.':
    'Next reminder after {a} days, release after {b} days without confirmation.',
  '<strong>{n}</strong> Eintrag/Einträge sind noch <strong>keinem Hinterbliebenen</strong> zugeordnet – diese würden bei einer Freigabe niemanden erreichen.':
    '<strong>{n}</strong> entry/entries are not yet assigned to <strong>any beneficiary</strong> – on release they would reach no one.',
  'Jetzt zuordnen': 'Assign now',

  // --- Setup / Settings extra ---
  'Bitte E-Mail und ein Passwort mit mindestens 10 Zeichen angeben.':
    'Please provide an email and a password of at least 10 characters.',
  'Die Passwörter stimmen nicht überein.': 'The passwords do not match.',
  'Passe an, wie deine Anwendung und die versendeten E-Mails auftreten.':
    'Customize how your application and the sent emails appear.',

  // --- Check-in / Release-invalid ---
  '❌ Link ungültig': '❌ Invalid link',
  'Dieser Bestätigungslink ist nicht gültig. Bitte nutze den aktuellen Link aus deiner E-Mail.':
    'This confirmation link is not valid. Please use the current link from your email.',
  '✅ Danke – Lebenszeichen bestätigt': '✅ Thank you – sign of life confirmed',
  'Der Totmannschalter wurde zurückgesetzt. Es passiert nichts. Du kannst dieses Fenster schließen.':
    'The dead man’s switch has been reset. Nothing will happen. You can close this window.',
  'Zugang ungültig oder abgelaufen': 'Access invalid or expired',
  'Dieser Zugangslink ist nicht (mehr) gültig. Bitte wenden Sie sich an die zuständige Vertrauensperson.':
    'This access link is no longer valid. Please contact the responsible trusted person.',

  // --- Release view (beneficiary) ---
  '<strong>Vorschau</strong> – so sieht <strong>{name}</strong> die Seite. Es wurde nichts ausgelöst und keine E-Mail versendet.':
    '<strong>Preview</strong> – this is how <strong>{name}</strong> sees the page. Nothing was triggered and no email was sent.',
  'Hallo {name}': 'Hello {name}',
  'Die folgenden Informationen wurden persönlich für Sie hinterlegt. Bitte gehen Sie vertraulich damit um und bewahren Sie sie an einem sicheren Ort auf.':
    'The following information was left for you personally. Please treat it confidentially and keep it in a safe place.',
  'Alles herunterladen': 'Download everything',
  '(Text + Dateien)': '(text + files)',
  'Drucken / als PDF': 'Print / save as PDF',
  'Nur Text (.txt)': 'Text only (.txt)',
  'Es sind aktuell keine Informationen für Sie hinterlegt.':
    'There is currently no information stored for you.',
  'Kontakte': 'Contacts',
  '<strong>Diese Bereiche sind anklickbar.</strong> Tippen Sie auf einen Bereich, um direkt zu den hinterlegten Daten zu springen – oder scrollen Sie einfach weiter nach unten, dort steht alles ausführlich.':
    '<strong>These sections are clickable.</strong> Tap a section to jump straight to the stored data – or simply scroll down, everything is listed there in full.',
  'Kategorien': 'Categories',
  'Zu benachrichtigen': 'To notify',
  'Persönliche Gegenstände': 'Personal belongings',
  'Benutzername': 'Username',
  'Notizen': 'Notes',
  'Links': 'Links',
  'Dateien': 'Files',
  'Zu benachrichtigen / zu regeln': 'To notify / to settle',
  'Adresse': 'Address',
  'Zu regeln': 'To settle',
  'Persönliche Gegenstände für Sie': 'Personal belongings for you',
  'Beschreibung': 'Description',
  'Aufbewahrungsort': 'Location',
  'Persönliche Notiz': 'Personal note',
  'Dieser Zugang ist zeitlich begrenzt gültig. Speichern Sie sich die Inhalte bei Bedarf lokal ab.':
    'This access is valid for a limited time. Please save the contents locally if needed.',

  // --- Executor portal ---
  'Verwalter-Portal': 'Administrator portal',
  '<strong>Vorschau</strong> – so sieht Ihr Nachlassverwalter dieses Portal im Ernstfall. Aktuell nur Beispiel-Status (noch keine echte Freigabe). Aktionen sind hier deaktiviert.':
    '<strong>Preview</strong> – this is how your estate administrator sees this portal when the time comes. Currently example status only (no real release yet). Actions are disabled here.',
  'Übersicht über den Zustellstatus der digitalen Nachlass-Zugänge. Sie sehen hier <strong>keine</strong> vertraulichen Inhalte der Hinterbliebenen – nur, wer seinen Zugang bereits geöffnet hat, und können den Link bei Bedarf erneut senden.':
    'Overview of the delivery status of the digital estate access. You see <strong>no</strong> confidential contents of the beneficiaries here – only who has already opened their access, and you can resend the link if needed.',
  'Anweisungen': 'Instructions',
  'Es wurden noch keine Zugänge erzeugt.': 'No access links have been created yet.',
  'Personen': 'People',
  'geöffnet': 'opened',
  'offen': 'open',
  'Link an alle offenen Personen erneut senden': 'Resend link to all open people',
  'Person': 'Person',
  'Kontakt': 'Contact',
  'Status': 'Status',
  'Bevollmächtigter:': 'Authorized representative:',
  '● geöffnet': '● opened',
  '▲ noch nicht geöffnet': '▲ not yet opened',
  '{n} Erinnerung(en) gesendet': '{n} reminder(s) sent',
  'An hinterlegte Adresse senden': 'Send to stored address',
  'andere E-Mail-Adresse': 'other email address',
  'Senden': 'Send',
  'Falls sich die Adresse geändert hat.': 'In case the address has changed.',
  'Adressbuch – zu benachrichtigende Stellen': 'Address book – organizations to notify',
  'Kontaktdaten von Stellen (Versicherungen, Arbeitgeber, Vereine …), die im Nachlassfall informiert werden sollten.':
    'Contact details of organizations (insurers, employers, clubs …) that should be informed in the event of death.',
  'Stelle': 'Organization',
  'Art': 'Type',

  // --- Entries list ---
  'Kategorien verwalten': 'Manage categories',
  '+ Neuer Eintrag': '+ New entry',
  'Noch keine Einträge. Lege deinen ersten an.': 'No entries yet. Create your first one.',
  '🔍 Suche nach Titel oder Empfänger …': '🔍 Search by title or recipient …',
  'Alle Kategorien': 'All categories',
  'Titel': 'Title',
  'Kategorie': 'Category',
  'Geht an': 'Goes to',
  'Diesen Eintrag wirklich löschen?': 'Really delete this entry?',
  'Keine Einträge gefunden.': 'No entries found.',
  '{v} von {n} Einträgen': '{v} of {n} entries',
};
