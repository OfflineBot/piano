package main

// Database: connection, schema, migrations, seed.
// Everything (metadata *and* the PDF bytes) lives in PostgreSQL.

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

// The two storage tiers:
//
//	selected = hand-picked, fully curated (the actual library)
//	mass     = bulk storage: unsorted collections, filled automatically
//
// Both tiers look and behave the same in the UI; a sheet can be moved
// freely in either direction.
const (
	StorageSelected = "selected"
	StorageMass     = "mass"
)

func validStorage(s string) bool {
	return s == StorageSelected || s == StorageMass
}

// Colour palette for categories created automatically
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
		log.Println("Waiting for the database...")
		time.Sleep(1500 * time.Millisecond)
	}
	if err != nil {
		return err
	}

	// Auth tables first: api_tokens in migrate() references users.
	if err := initAuth(ctx); err != nil {
		return err
	}
	if err := migrate(ctx); err != nil {
		return err
	}
	return seed(ctx)
}

// Migrations are strictly additive: nothing is ever dropped or reset.
// Columns of features that were removed again (wishes, collections) stay in
// place on purpose - dropping them could destroy sheets.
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

		// Migrations for older databases
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS youtube TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT false;`,

		// Storage tier + extended metadata
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS storage TEXT NOT NULL DEFAULT 'selected';`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS composer TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS arranger TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS difficulty SMALLINT NOT NULL DEFAULT 0;`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS pdf_sha256 TEXT;`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS pdf_size INTEGER;`,
		`ALTER TABLE pieces ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();`,

		// Pull old rows onto a valid tier (the default only applies to new rows)
		`UPDATE pieces SET storage = 'selected' WHERE storage IS NULL OR storage NOT IN ('selected','mass');`,

		`CREATE INDEX IF NOT EXISTS pieces_storage_idx ON pieces (storage, archived);`,
		// Deliberately NOT unique: identical PDFs must never block startup.
		// Duplicate detection happens in the application (see mass.go).
		`CREATE INDEX IF NOT EXISTS pieces_sha_idx ON pieces (pdf_sha256);`,

		// API tokens for automated uploads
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
	// Backfilling hash/size only touches metadata of existing rows. If it
	// fails the app must still start - the sheets themselves are unaffected.
	if err := backfillPdfMeta(ctx); err != nil {
		log.Println("Warning: could not backfill PDF metadata:", err)
	}
	return nil
}

func firstLine(s string) string {
	if i := strings.IndexByte(s, '\n'); i > 0 {
		return strings.TrimSpace(s[:i])
	}
	return strings.TrimSpace(s)
}

// Backfill hash & size for PDFs uploaded before the migration.
// Only needed once; a no-op afterwards.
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
		log.Printf("Backfilled PDF metadata for %d pieces", len(todo))
	}
	return nil
}

// Create or update a category (its colour is set)
func upsertCategory(ctx context.Context, name, color string) error {
	if color == "" {
		color = pickColor(name)
	}
	_, err := pool.Exec(ctx,
		`INSERT INTO categories (name, color) VALUES ($1, $2)
		 ON CONFLICT (name) DO UPDATE SET color = EXCLUDED.color`, name, color)
	return err
}

// Create categories unless they already exist (colour only set on creation)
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

// ---------- Initial data ----------
// No PDFs or pieces are seeded from the repo on purpose. Sheets (including
// their PDFs) are managed solely through the app and live only on the hosting
// machine (volume "pgdata"). All that is created here are a few default
// categories with colours.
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
