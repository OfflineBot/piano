# Piano Sheets

A shared sheet-music library: everyone with access to the site can browse it,
and anyone signed in can add and edit sheets. Everything — metadata *and* the
PDF bytes — lives in a PostgreSQL database; nothing is kept in git.

## Stack

- **Frontend:** static HTML/CSS/JS (dark mode), PDF preview and "piano mode"
  (full screen, tap right/left to turn the page, via PDF.js).
- **Backend:** Go + [Fiber](https://gofiber.io/) (REST API).
- **Database:** PostgreSQL (metadata + PDF bytes).
- **Deployment:** Docker Compose (`web` + `db`).

## Running it

```bash
docker compose up --build
```

Then open <http://localhost:8567> (on the network: `http://<host-ip>:8567`, so
tablets can reach it too).

## The two storage tiers

| Tier             | `storage`  | what it is for                                  |
|------------------|------------|-------------------------------------------------|
| **Selected**     | `selected` | the hand-picked, curated library                 |
| **Bulk storage** | `mass`     | unsorted collections, filled automatically       |

The tiers are interchangeable and **look exactly the same** — same cards, same
actions. Only where a sheet lives differs, and that can be changed at any time:

- Tick the checkbox on any card (in any view) and the bulk bar appears with
  **Move to Selected** and **Move to Bulk storage**, both always available.
- The same bar adds or removes a category across the selection, or archives it.
- A single sheet switches tier from its detail view, in either direction.
- **All sheets** shows both tiers mixed, with a small tier label on each card —
  that is the easiest place to re-sort things.

### Bulk upload

The **Bulk upload** button (when signed in) takes any number of PDFs at once.
Titles come from the filenames, the upload runs in batches of 10 with a
progress bar and a report of what was skipped. You choose the target tier;
bulk storage is the default.

**Duplicates are skipped** — detected either by identical PDF bytes (SHA-256)
or by a title that already exists in Selected. Nothing is ever overwritten.

## Metadata per sheet

Title, categories, tags, YouTube link, original-sheet link, composer,
arranger, difficulty (0–5), notes, storage tier — plus `pdf_size`,
`pdf_sha256`, `created_at` and `updated_at` filled in automatically.

## Accounts

- **Without a login you can browse** titles and metadata, but the PDFs
  themselves stay locked.
- **Registration is open**, but new accounts start out *pending* and must be
  approved by an admin (**Admin** → approve/reject, promote, delete).
- The **admin account** comes from `.env` (`cp .env.example .env`):
  - `ADMIN_USERNAME` / `ADMIN_PASSWORD`
  - `ADMIN_PASSWORD` is applied on **every** start, which doubles as a
    password reset.
  - Note: the default is `admin`/`admin` — **change it before hosting publicly.**

## API tokens (automation)

**Admin** → tab **API tokens** → create one. The clear text is shown **exactly
once**; only its SHA-256 hash is stored. Send it as
`Authorization: Bearer piano_…` or `X-API-Key: piano_…` and it replaces the
session cookie everywhere.

The **full upload guide for AI agents** sits in the HTML source of the start
page inside `<section id="ai-upload-guide" hidden>`. It is never rendered on
the page, but anyone reading the source — including an agent that fetches the
page — will find it. Check a token with:

```bash
curl -H "Authorization: Bearer $TOKEN" https://…/api/whoami
```

## API

| Method | Path                      | Purpose                                      |
|-------:|---------------------------|-----------------------------------------------|
| GET    | `/api/pieces`             | overview; `?storage=selected\|mass\|all`, `?q=`, `?limit=`, `?offset=` |
| GET    | `/api/pieces/:id`         | a single sheet with all its metadata          |
| GET    | `/api/pieces/:id/pdf`     | serve the PDF (`?dl=1` = download)            |
| POST   | `/api/pieces`             | create (JSON with `pdf_base64`, or multipart) |
| PUT    | `/api/pieces/:id`         | edit; JSON = partial update, multipart = set everything |
| POST   | `/api/pieces/:id/move`    | switch tier, either direction                 |
| POST   | `/api/pieces/bulk`        | bulk change for up to 1000 ids                |
| DELETE | `/api/pieces/:id`         | move to the archive (**not** a real delete)   |
| POST   | `/api/pieces/:id/restore` | bring it back from the archive                |
| POST   | `/api/mass/upload`        | bulk upload (multipart `files` or JSON `items`) |
| GET    | `/api/archive`            | the archive                                   |
| GET    | `/api/stats`              | counts per tier                               |
| GET    | `/api/categories`         | all categories                                |
| POST   | `/api/categories`         | create a category / change its colour         |
| DELETE | `/api/categories/:name`   | remove a category                             |
| GET    | `/api/whoami`             | check a session or token                      |
| GET/POST/DELETE | `/api/admin/tokens` | manage API tokens (admin)                |

**Access:** reading the overview, metadata, categories and counts is public.
**The PDFs themselves and everything that writes** need a login or an API token.

## Hosting behind a Cloudflare tunnel

No tunnel container is shipped — an existing `cloudflared` is reused. In
**Cloudflare Zero Trust → Networks → Tunnels → <tunnel> → Public Hostnames**
add a route pointing at `http://<host-ip>:8567` (or `http://web:3000` if both
containers share a Docker network). DNS and HTTPS are created automatically,
so no port forwarding is needed.

Note: Cloudflare answers the default user agents of `urllib` and
`python-requests` with **HTTP 403**. Scripts hitting the API through the tunnel
should send a normal browser user agent; `curl` works as is.

## Local development without Docker

```bash
# Postgres must be running and reachable
cd backend
export PGHOST=localhost FRONTEND_DIR=../frontend
go run .
```

## Data safety

All data lives in the **named volume `pgdata`** on the host. It survives
`git push`, re-deploys, `docker compose up --build`, `docker compose restart`
and host reboots.

```bash
docker compose down          # stops the containers, data stays
docker compose down -v       # ONLY this deletes the database — never by accident!
```

Backup: `docker compose exec db pg_dump -U piano piano > backup.sql`

**No sheet is ever lost.** Concretely:

- **No endpoint deletes a piece.** `DELETE /api/pieces/:id` only sets
  `archived = true`; `/restore` brings it back.
- Moving between tiers (`/move`, `/bulk`) only changes `storage` and
  categories — the PDF bytes are never touched.
- Bulk upload **skips** duplicates instead of overwriting them.
- A PDF is only replaced when you explicitly upload a new one while editing,
  and only removed when you tick "Remove the existing PDF".
- Removing a category deletes only the category itself; the pieces keep their
  category names.
- Every PDF carries its size and SHA-256, so you can verify at any time that
  the bytes are unchanged.

Migrations are strictly additive (`CREATE TABLE IF NOT EXISTS`,
`ADD COLUMN IF NOT EXISTS`) and never drop or reset anything. Columns of
features that were removed again (wishes, collections) are deliberately left
in the database rather than dropped.
