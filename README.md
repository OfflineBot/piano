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

Kein Portforwarding nötig – der `cloudflared`-Container verbindet sich raus zu
Cloudflare, HTTPS macht Cloudflare.

1. In **Cloudflare Zero Trust → Networks → Tunnels** einen Tunnel anlegen
   (Connector: *Docker*) und den **Token** kopieren.
2. Token hinterlegen:
   ```bash
   cp .env.example .env      # dann CLOUDFLARE_TUNNEL_TOKEN=... eintragen
   ```
3. Im Tunnel eine **Public Hostname** anlegen:
   - Subdomain/Domain: `piano.offlinebot.xyz`
   - Service: **HTTP** → `http://web:3000`
     (intern im Compose-Netz; **nicht** 8567 – das ist nur der lokale Host-Port)
4. Starten – inklusive Tunnel:
   ```bash
   docker compose --profile tunnel up -d --build
   ```

Ohne `--profile tunnel` startet alles wie gehabt lokal (nur `:8567`), der
Tunnel-Container bleibt aus.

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
