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

## API (kurz)

| Methode | Pfad                     | Zweck                                   |
|--------:|--------------------------|-----------------------------------------|
| GET     | `/api/pieces`            | alle Stücke                             |
| GET     | `/api/pieces/:id/pdf`    | PDF ausliefern (`?dl=1` = Download)     |
| POST    | `/api/pieces`            | Stück anlegen (multipart, optional PDF) |
| PUT     | `/api/pieces/:id`        | Stück bearbeiten / PDF tauschen/entfernen |
| DELETE  | `/api/pieces/:id`        | Stück löschen                           |
| GET     | `/api/categories`        | alle Kategorien (mit Farbe)             |
| POST    | `/api/categories`        | Kategorie anlegen/umfärben (JSON)       |
| DELETE  | `/api/categories/:name`  | Kategorie entfernen                     |

## Lokal ohne Docker (Entwicklung)

```bash
# Postgres muss laufen und erreichbar sein
cd backend
export PGHOST=localhost SEED_DIR=../seed-pdfs FRONTEND_DIR=../frontend
go run .
```

## Daten sichern / zurücksetzen

```bash
docker compose down          # Daten bleiben (Volume pgdata)
docker compose down -v       # ACHTUNG: löscht die Datenbank komplett
```
