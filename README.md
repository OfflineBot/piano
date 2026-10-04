# 🎹 Piano Noten – Fullstack

Geteilte Noten-Bibliothek: **jeder mit Zugriff auf die Seite kann Noten ansehen
und hinzufügen/bearbeiten**. Alles (Metadaten *und* die PDF-Dateien) liegt in
einer PostgreSQL-Datenbank – nichts mehr in git.

## Stack

- **Frontend:** statisches HTML/CSS/JS (Dark Mode), PDF-Vorschau + „Piano Mode"
  (Vollbild, Tippen rechts/links = Seite vor/zurück, via PDF.js).
- **Backend:** Go + [Fiber](https://gofiber.io/) (REST-API).
- **Datenbank:** PostgreSQL (Metadaten + PDF-Bytes).
- **Deployment:** Docker Compose (`web` + `db`).

## Starten

```bash
docker compose up --build
```

Danach im Browser: <http://localhost:8567>
(im Netzwerk: `http://<PC-IP>:8567` – so kommen Tablet & Co. dran).

Beim **ersten** Start werden die PDFs aus `seed-pdfs/` zusammen mit ein paar
Beispiel-Einträgen in die DB eingespielt. Danach lebt alles in der DB
(Volume `pgdata`) und `seed-pdfs/` wird nicht mehr gebraucht.

## Anmeldung & Benutzer

- **Ohne Login sieht man nichts** – die API ist geschützt, die Oberfläche bleibt
  hinter dem Login-Screen.
- **Registrieren ist offen**, neue Konten sind aber zunächst *pending* und müssen
  vom **Admin freigegeben** werden (Button „🛡 Admin" → Benutzer freigeben/ablehnen,
  zu Admin machen, löschen).
- **Admin-Zugang** kommt aus `.env` (`cp .env.example .env`):
  - `ADMIN_USERNAME` / `ADMIN_PASSWORD`
  - `ADMIN_PASSWORD` wird bei **jedem Start** übernommen (praktischer Passwort-Reset).
  - ⚠️ Standard ist `admin`/`admin` – **vor dem öffentlichen Hosten unbedingt ändern.**

## Features

- **Have it / Don't have it** wird automatisch erkannt: PDF vorhanden → „Have it".
- **Karte anklicken** → große Detail-Ansicht mit Status, Kategorien,
  YouTube-Link, Originalnoten-Link, Download, Vorschau und Piano Mode.
- **Hinzufügen / Bearbeiten** über Formular: Titel, Kategorien, YouTube-Link,
  Originalnoten-Link, PDF-Upload. PDF nachträglich hinzufügen → wird automatisch
  „Have it"; PDF entfernen → wieder „Don't have it".
- **Kategorien sind frei erweiterbar**: im Formular eine neue Kategorie samt
  Farbe anlegen. Suche, Filter (Kategorie & Besitz) und Sortierung inklusive.

## Hosten unter piano.offlinebot.xyz (Cloudflare Tunnel)

Es wird **kein eigener Tunnel-Container** mitgeliefert – der vorhandene
`cloudflared` (Tunnel „home-server") wird einfach mitbenutzt. In
**Cloudflare Zero Trust → Networks → Tunnels → home-server → Public Hostnames**
eine neue Route anlegen:

- **Subdomain:** `piano` · **Domain:** `offlinebot.xyz`
- **Service:** `HTTP` → Origin siehe unten

Da `cloudflared` in einem eigenen Container läuft, zeigt `localhost` dort auf den
Container selbst – nicht auf den Host. Deshalb eine der beiden Varianten:

- **Einfach:** Host-IP verwenden → `http://<host-lan-ip>:8567`
- **Sauber:** beide Container ins selbe Docker-Netz hängen und
  `http://web:3000` nutzen (interner Compose-Name, der lokale Port 8567 ist dann
  egal).

DNS (CNAME) und HTTPS legt Cloudflare beim Speichern automatisch an –
kein Portforwarding im Router nötig.

## Zwei Speicher-Ebenen

| Ebene | `storage` | gedacht für |
|-------|-----------|-------------|
| **★ Ausgewählt** | `selected` | handverlesene Bibliothek, vollständig gepflegt |
| **📦 Massenspeicher** | `mass` | unsortierte Sammlungen, automatisiert befüllt |

- **Ausgewählt** ist die Kachel-Ansicht wie bisher.
- **Massenspeicher** ist eine kompakte Liste mit Mehrfachauswahl. Darüber wird
  **umsortiert**: markieren → „★ Nach Ausgewählt", Kategorie zuweisen, einer
  **Sammlung** zuordnen oder ins Archiv. Einzelne Stücke wechseln die Ebene
  auch über die Detail-Ansicht – in beide Richtungen.
- **Sammlungen** bündeln, was zusammen hochgeladen wurde (z.B. ein Drive-Ordner),
  damit man es später gemeinsam umsortieren kann. Eine Sammlung zu löschen
  löscht **keine** Noten – die Stücke bleiben, nur die Zuordnung fällt weg.

### Massen-Upload

Button „⇪ Massen-Upload" (angemeldet): beliebig viele PDFs auf einmal. Titel
kommen aus den Dateinamen, hochgeladen wird in Häppchen à 10 mit Fortschritt
und einem Bericht, was übersprungen wurde.

**Doppelte werden übersprungen** – erkannt an identischen PDF-Bytes (SHA-256)
oder an einem Titel, der in „Ausgewählt" schon existiert.

## Erweiterte Metadaten pro Stück

Zusätzlich zu Titel, Kategorien, YouTube- und Originalnoten-Link:
`composer`, `arranger`, `difficulty` (0–5), `notes`, `tags[]`, `collection`,
`storage` sowie automatisch `pdf_size`, `pdf_sha256`, `created_at`, `updated_at`.

## API-Tokens (Automatisierung)

„🛡 Admin" → Tab „API-Tokens" → Token anlegen. Der Klartext erscheint **genau
einmal**; gespeichert wird nur sein SHA-256-Hash. Mitgeschickt wird er als
`Authorization: Bearer piano_…` oder `X-API-Key: piano_…` und ersetzt damit
überall das Session-Cookie.

Die **vollständige Upload-Anleitung für KI-Agenten** steckt im HTML-Quelltext
der Startseite in `<section id="ai-upload-guide" hidden>` – sie wird auf der
Seite nicht angezeigt, ist aber für jeden da, der den Quelltext liest.
Prüfen: `curl -H "Authorization: Bearer $TOKEN" https://…/api/whoami`

## API

| Methode | Pfad                      | Zweck                                      |
|--------:|---------------------------|--------------------------------------------|
| GET     | `/api/pieces`             | Übersicht; `?storage=selected\|mass\|all`, `?collection=`, `?q=`, `?limit=`, `?offset=` |
| GET     | `/api/pieces/:id`         | einzelnes Stück mit allen Metadaten        |
| GET     | `/api/pieces/:id/pdf`     | PDF ausliefern (`?dl=1` = Download)        |
| POST    | `/api/pieces`             | Stück anlegen (JSON mit `pdf_base64` oder multipart) |
| PUT     | `/api/pieces/:id`         | bearbeiten; JSON = Teil-Update, multipart = alles setzen |
| POST    | `/api/pieces/:id/move`    | Ebene wechseln (umsortieren)               |
| POST    | `/api/pieces/bulk`        | Sammel-Änderung für bis zu 1000 ids        |
| DELETE  | `/api/pieces/:id`         | ins Archiv (**kein** echtes Löschen)       |
| POST    | `/api/pieces/:id/restore` | aus dem Archiv zurückholen                 |
| POST    | `/api/mass/upload`        | Massen-Upload (multipart `files` oder JSON `items`) |
| GET     | `/api/collections`        | Sammlungen mit Zählern                     |
| POST    | `/api/collections`        | Sammlung anlegen/beschreiben               |
| PUT     | `/api/collections/:id`    | umbenennen                                 |
| DELETE  | `/api/collections/:id`    | Sammlung entfernen (Stücke bleiben)        |
| GET     | `/api/stats`              | Zahlen pro Ebene                           |
| GET     | `/api/categories`         | alle Kategorien                            |
| POST    | `/api/categories`         | Kategorie anlegen/umfärben                 |
| DELETE  | `/api/categories/:name`   | Kategorie entfernen                        |
| GET     | `/api/archive`            | Archiv                                     |
| GET     | `/api/wishes`             | offene Wünsche                             |
| POST    | `/api/wishes`             | Wunsch einreichen (öffentlich)             |
| GET     | `/api/whoami`             | prüft Session/Token                        |
| GET/POST/DELETE | `/api/admin/tokens` | API-Tokens verwalten (Admin)             |

**Zugriff:** Lesen von Übersicht, Metadaten, Sammlungen, Kategorien und Zahlen
ist öffentlich. **Die PDFs selbst und alles Schreibende** brauchen Login oder
API-Token.

## Lokal ohne Docker (Entwicklung)

```bash
# Postgres muss laufen und erreichbar sein
cd backend
export PGHOST=localhost SEED_DIR=../seed-pdfs FRONTEND_DIR=../frontend
go run .
```

## Datenpersistenz (wichtig)

Alle Daten liegen im **Named Volume `pgdata`** auf dem Host. Sie überleben:

- `git push` / Neu-Deploy / `docker compose up --build` (Image wird neu gebaut,
  **die DB bleibt unangetastet**),
- `docker compose restart` / Serverneustart.

Migrationen sind rein additiv (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`) –
es wird **nie** etwas gelöscht oder zurückgesetzt. „Löschen" in der App = **Archiv**.

**Es gehen keine Noten verloren.** Konkret:

- Kein Endpunkt löscht ein Stück mit PDF. `DELETE /api/pieces/:id` setzt nur
  `archived = true`; zurück geht es über `/restore`.
- Umsortieren (`/move`, `/bulk`) ändert nur `storage`, Kategorien und Sammlung –
  die PDF-Bytes werden dabei nie angefasst.
- Eine Sammlung zu löschen setzt bei den Stücken nur `collection_id = NULL`.
- Beim Massen-Upload werden Duplikate **übersprungen**, nie überschrieben.
- Ein PDF wird nur ersetzt, wenn man beim Bearbeiten ausdrücklich ein neues
  hochlädt, bzw. entfernt, wenn man „Vorhandenes PDF entfernen" ankreuzt.
- Für jedes PDF werden Größe und SHA-256 mitgeführt – damit lässt sich jederzeit
  prüfen, ob die Bytes unverändert sind.

```bash
docker compose down          # stoppt Container, Daten bleiben
docker compose down -v       # ⚠️ NUR das löscht die Datenbank – niemals aus Versehen!
```

Für Backups: `docker compose exec db pg_dump -U piano piano > backup.sql`
