package main

// Datenbank: Verbindung, Schema, Migrationen, Seed.
// Alles (Metadaten + PDF-Bytes) liegt in PostgreSQL – nichts mehr in git.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"hash/fnv"
	"log"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

var pool *pgxpool.Pool

// Die zwei Speicher-Ebenen:
//
//	selected = handverlesen, vollständig gepflegt (die eigentliche Bibliothek)
//	mass     = Massenspeicher: unsortierte Sammlungen, automatisiert hochgeladen
const (
	StorageSelected = "selected"
	StorageMass     = "mass"
)

func validStorage(s string) bool {
	return s == StorageSelected || s == StorageMass
}

// Farbpalette für automatisch angelegte Kategorien
var palette = []string{
	"#3fb950", "#d29922", "#f778ba", "#6ea8fe", "#a371f7",
	"#ff7b72", "#39c5cf", "#e3b341", "#db61a2", "#7ee787",
}

func pickColor(name string) string {
	h := fnv.New32a()
	_, _ = h.Write([]byte(name))
	return palette[int(h.Sum32())%len(palette)]
}

func env(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func sha256hex(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

func initDB() error {
	dsn := fmt.Sprintf("postgres://%s:%s@%s:%s/%s",
		env("PGUSER", "piano"), env("PGPASSWORD", "piano"),
		env("PGHOST", "db"), env("PGPORT", "5432"), env("PGDATABASE", "piano"))

	ctx := context.Background()
	var err error
	for i := 0; i < 40; i++ {
		pool, err = pgxpool.New(ctx, dsn)
		if err == nil {
			if err = pool.Ping(ctx); err == nil {
				break
			}
		}
		log.Println("Warte auf Datenbank...")
		time.Sleep(1500 * time.Millisecond)
	}
	if err != nil {
		return err
	}

	// Zuerst die Auth-Tabellen: api_tokens in migrate() verweist auf users.
	if err := initAuth(ctx); err != nil {
		return err
	}
	if err := migrate(ctx); err != nil {
		return err
	}
	return seed(ctx)
}

// Migrationen sind rein additiv: es wird nie etwas gelöscht oder zurückgesetzt.
func migrate(ctx context.Context) error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS categories (
			name  TEXT PRIMARY KEY,
			color TEXT NOT NULL DEFAULT '#6ea8fe'
		);`,

		`CREATE TABLE IF NOT EXISTS pieces (
			id           SERIAL PRIMARY KEY,
			title        TEXT NOT NULL,
			categories   TEXT[] NOT NULL DEFAULT '{}',
			source       TEXT NOT NULL DEFAULT '',
			youtube      TEXT NOT NULL DEFAULT '',
			pdf_data     BYTEA,
			pdf_filename TEXT,
			pdf_mime     TEXT,
			created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
		);`,

		// Bestandsmigrationen (ältere DBs)
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS youtube TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT false;`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS wish BOOLEAN NOT NULL DEFAULT false;`,

		// Sammlungen für den Massenspeicher
		`CREATE TABLE IF NOT EXISTS collections (
			id          SERIAL PRIMARY KEY,
			name        TEXT UNIQUE NOT NULL,
			description TEXT NOT NULL DEFAULT '',
			created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
		);`,

		// Speicher-Ebene + erweiterte Metadaten
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS storage TEXT NOT NULL DEFAULT 'selected';`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS collection_id INTEGER REFERENCES collections(id) ON DELETE SET NULL;`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS composer TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS arranger TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS difficulty SMALLINT NOT NULL DEFAULT 0;`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS pdf_sha256 TEXT;`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS pdf_size INTEGER;`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();`,

		// Alte Zeilen auf eine gültige Ebene ziehen (Default greift nur bei neuen Zeilen)
		`UPDATE pieces SET storage = 'selected' WHERE storage IS NULL OR storage NOT IN ('selected','mass');`,

		`CREATE INDEX IF NOT EXISTS pieces_storage_idx ON pieces (storage, archived, wish);`,
		`CREATE INDEX IF NOT EXISTS pieces_collection_idx ON pieces (collection_id);`,
		// Absichtlich NICHT unique: identische PDFs sollen den Start nie blockieren.
		// Duplikat-Erkennung passiert bewusst in der Anwendung (siehe mass.go).
		`CREATE INDEX IF NOT EXISTS pieces_sha_idx ON pieces (pdf_sha256);`,

		// API-Tokens für automatisierte Uploads
		`CREATE TABLE IF NOT EXISTS api_tokens (
			id           SERIAL PRIMARY KEY,
			name         TEXT NOT NULL,
			token_hash   TEXT UNIQUE NOT NULL,
			prefix       TEXT NOT NULL,
			user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
			created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
			last_used_at TIMESTAMPTZ
		);`,
	}
	for _, s := range stmts {
		if _, err := pool.Exec(ctx, s); err != nil {
			return fmt.Errorf("migration %q: %w", firstLine(s), err)
		}
	}
	// Nachtragen von Hash/Größe ist reine Kosmetik an bestehenden Zeilen.
	// Scheitert das, soll die App trotzdem starten – die Noten sind davon
	// nicht betroffen.
	if err := backfillPdfMeta(ctx); err != nil {
		log.Println("Warnung: PDF-Metadaten konnten nicht nachgetragen werden:", err)
	}
	return nil
}

func firstLine(s string) string {
	if i := strings.IndexByte(s, '\n'); i > 0 {
		return strings.TrimSpace(s[:i])
	}
	return strings.TrimSpace(s)
}

// Hash & Größe für PDFs nachtragen, die vor der Migration hochgeladen wurden.
// Nur einmal nötig; läuft danach ins Leere.
func backfillPdfMeta(ctx context.Context) error {
	rows, err := pool.Query(ctx,
		`SELECT id, pdf_data FROM pieces
		 WHERE pdf_data IS NOT NULL AND (pdf_sha256 IS NULL OR pdf_size IS NULL)`)
	if err != nil {
		return err
	}
	type item struct {
		id   int
		sum  string
		size int
	}
	todo := []item{}
	for rows.Next() {
		var id int
		var data []byte
		if err := rows.Scan(&id, &data); err != nil {
			rows.Close()
			return err
		}
		todo = append(todo, item{id: id, sum: sha256hex(data), size: len(data)})
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, it := range todo {
		if _, err := pool.Exec(ctx,
			`UPDATE pieces SET pdf_sha256 = $1, pdf_size = $2 WHERE id = $3`,
			it.sum, it.size, it.id); err != nil {
			return err
		}
	}
	if len(todo) > 0 {
		log.Printf("PDF-Metadaten für %d Stücke nachgetragen", len(todo))
	}
	return nil
}

// Kategorie anlegen/aktualisieren (Farbe wird gesetzt)
func upsertCategory(ctx context.Context, name, color string) error {
	if color == "" {
		color = pickColor(name)
	}
	_, err := pool.Exec(ctx,
		`INSERT INTO categories (name, color) VALUES ($1, $2)
		 ON CONFLICT (name) DO UPDATE SET color = EXCLUDED.color`, name, color)
	return err
}

// Kategorien anlegen, falls noch nicht vorhanden (Farbe nur beim Neuanlegen)
func ensureCategories(ctx context.Context, names []string) error {
	for _, n := range names {
		if _, err := pool.Exec(ctx,
			`INSERT INTO categories (name, color) VALUES ($1, $2)
			 ON CONFLICT (name) DO NOTHING`, n, pickColor(n)); err != nil {
			return err
		}
	}
	return nil
}

// ---------- Startdaten ----------
// Es werden bewusst KEINE PDFs oder Stücke aus dem Repo eingespielt.
// Angelegt werden lediglich ein paar Standard-Kategorien mit Farben.
func seed(ctx context.Context) error {
	seedCats := []struct{ Name, Color string }{
		{"Game", "#3fb950"}, {"Movie", "#d29922"}, {"Anime", "#f778ba"},
	}
	for _, c := range seedCats {
		if err := upsertCategory(ctx, c.Name, c.Color); err != nil {
			return err
		}
	}
	return nil
}
