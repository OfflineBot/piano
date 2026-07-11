package main

// Datenbank: Verbindung, Schema, Seed.
// Alles (Metadaten + PDF-Bytes) liegt in PostgreSQL – nichts mehr in git.

import (
	"context"
	"fmt"
	"hash/fnv"
	"log"
	"os"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

var pool *pgxpool.Pool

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

	if _, err = pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS categories (
		name  TEXT PRIMARY KEY,
		color TEXT NOT NULL DEFAULT '#6ea8fe'
	);`); err != nil {
		return err
	}

	if _, err = pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS pieces (
		id           SERIAL PRIMARY KEY,
		title        TEXT NOT NULL,
		categories   TEXT[] NOT NULL DEFAULT '{}',
		source       TEXT NOT NULL DEFAULT '',
		youtube      TEXT NOT NULL DEFAULT '',
		pdf_data     BYTEA,
		pdf_filename TEXT,
		pdf_mime     TEXT,
		created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
	);`); err != nil {
		return err
	}

	// Migration für bestehende DBs
	if _, err = pool.Exec(ctx, `ALTER TABLE pieces ADD COLUMN IF NOT EXISTS youtube TEXT NOT NULL DEFAULT '';`); err != nil {
		return err
	}
	if _, err = pool.Exec(ctx, `ALTER TABLE pieces ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT false;`); err != nil {
		return err
	}
	if _, err = pool.Exec(ctx, `ALTER TABLE pieces ADD COLUMN IF NOT EXISTS wish BOOLEAN NOT NULL DEFAULT false;`); err != nil {
		return err
	}

	// Auth-Tabellen + Admin anlegen
	if err = initAuth(ctx); err != nil {
		return err
	}

	return seed(ctx)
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
// Noten (inkl. PDFs) werden ausschließlich über die App in der Datenbank
// verwaltet und liegen nur auf dem hostenden Gerät (Volume "pgdata").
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
