package main

// Massenspeicher: viele Noten in einem Rutsch hochladen, unsortiert.
//
// Gedacht für Automatisierung – ganze Ordner/Sammlungen werden hochgeladen,
// ohne sie vorher zu kategorisieren. Sortiert wird später in der App
// ("Umsortieren" -> /api/pieces/bulk, /api/pieces/:id/move).
//
// Zwei Wege, beide unter POST /api/mass/upload:
//   multipart/form-data  – Feld "files" mehrfach (echte Datei-Uploads)
//   application/json     – {"collection":"…","items":[{"title":…,"pdf_base64":…}]}
//
// Doppelte werden standardmäßig übersprungen (gleiche PDF-Bytes oder exakt
// gleicher Titel in der ausgewählten Bibliothek) – "skip_existing=false"
// schaltet das ab.

import (
	"context"
	"encoding/base64"
	"io"
	"log"
	"mime/multipart"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/gofiber/fiber/v2"
)

// Ergebnis pro Datei – der Aufrufer sieht genau, was passiert ist.
type uploadResult struct {
	Filename string `json:"filename"`
	Title    string `json:"title,omitempty"`
	Status   string `json:"status"` // "created" | "skipped" | "error"
	Reason   string `json:"reason,omitempty"`
	ID       int    `json:"id,omitempty"`
	Bytes    int    `json:"bytes,omitempty"`
}

var spaceRe = regexp.MustCompile(`\s+`)

// Titel aus einem Dateinamen: Endung weg, Unterstriche zu Leerzeichen,
// Mehrfach-Leerzeichen zusammenziehen. Bewusst keine Interpretation –
// im Massenspeicher bleibt alles so, wie es hochgeladen wurde.
func titleFromFilename(name string) string {
	base := filepath.Base(name)
	stem := strings.TrimSuffix(base, filepath.Ext(base))
	stem = strings.ReplaceAll(stem, "_", " ")
	stem = spaceRe.ReplaceAllString(stem, " ")
	return strings.TrimSpace(stem)
}

func normTitle(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(s) {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			b.WriteRune(r)
		case r > 127: // Umlaute, Kana, … unverändert mitnehmen
			b.WriteRune(r)
		}
	}
	return b.String()
}

// dupIndex ist eine Momentaufnahme des Bestands: identische PDF-Bytes (überall)
// und Titel der ausgewählten Bibliothek. Einmal pro Upload geladen – damit
// werden auch Duplikate *innerhalb* desselben Uploads erkannt.
type dupIndex struct {
	sums   map[string]bool
	titles map[string]bool
}

func loadDupIndex(ctx context.Context) (*dupIndex, error) {
	idx := &dupIndex{sums: map[string]bool{}, titles: map[string]bool{}}

	rows, err := pool.Query(ctx, "SELECT pdf_sha256 FROM pieces WHERE pdf_sha256 IS NOT NULL")
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			rows.Close()
			return nil, err
		}
		idx.sums[s] = true
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	rows, err = pool.Query(ctx,
		"SELECT title FROM pieces WHERE storage = 'selected' AND NOT wish")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var t string
		if err := rows.Scan(&t); err != nil {
			return nil, err
		}
		if n := normTitle(t); n != "" {
			idx.titles[n] = true
		}
	}
	return idx, rows.Err()
}

// Rein mechanische Duplikat-Prüfung: identische Bytes, oder exakt derselbe
// Titel in der ausgewählten Bibliothek.
func (d *dupIndex) reason(title, sum string) string {
	if sum != "" && d.sums[sum] {
		return "identisches PDF ist bereits gespeichert"
	}
	if n := normTitle(title); n != "" && d.titles[n] {
		return "Titel existiert schon in der ausgewählten Bibliothek"
	}
	return ""
}

// Neu angelegtes Stück im Index vermerken, damit der nächste Eintrag
// desselben Uploads das Duplikat sieht.
func (d *dupIndex) add(title, sum, storage string) {
	if sum != "" {
		d.sums[sum] = true
	}
	if storage == StorageSelected {
		if n := normTitle(title); n != "" {
			d.titles[n] = true
		}
	}
}

type massItem struct {
	Filename   string
	Title      string
	Data       []byte
	Mime       string
	Composer   string
	Arranger   string
	Notes      string
	Source     string
	Youtube    string
	Difficulty int
	Categories []string
	Tags       []string
}

type massOptions struct {
	Storage      string
	Collection   string
	Categories   []string
	Tags         []string
	SkipExisting bool
}

func massUpload(c *fiber.Ctx) error {
	items, opt, err := collectMassItems(c)
	if err != nil {
		return err
	}
	if len(items) == 0 {
		return c.Status(400).JSON(fiber.Map{
			"error": "keine Dateien übergeben (multipart-Feld \"files\" oder JSON \"items\")",
		})
	}

	ctx := c.UserContext()
	colID, err := resolveCollection(ctx, opt.Collection)
	if err != nil {
		return fiber.ErrInternalServerError
	}
	baseCats := normList(opt.Categories)
	if err := ensureCategories(ctx, baseCats); err != nil {
		return fiber.ErrInternalServerError
	}
	dup, err := loadDupIndex(ctx)
	if err != nil {
		log.Println("massUpload index:", err)
		return fiber.ErrInternalServerError
	}

	results := make([]uploadResult, 0, len(items))
	created, skipped, failed := 0, 0, 0

	for _, it := range items {
		res := uploadResult{Filename: it.Filename, Title: it.Title, Bytes: len(it.Data)}
		if it.Title == "" {
			res.Status, res.Reason = "error", "Titel fehlt"
			failed++
			results = append(results, res)
			continue
		}

		var sum *string
		var size *int
		shaStr := ""
		if len(it.Data) > 0 {
			shaStr = sha256hex(it.Data)
			n := len(it.Data)
			sum, size = &shaStr, &n
		}

		if opt.SkipExisting {
			if reason := dup.reason(it.Title, shaStr); reason != "" {
				res.Status, res.Reason = "skipped", reason
				skipped++
				results = append(results, res)
				continue
			}
		}

		cats := normList(append(append([]string{}, baseCats...), it.Categories...))
		if err := ensureCategories(ctx, cats); err != nil {
			return fiber.ErrInternalServerError
		}
		tags := normList(append(append([]string{}, opt.Tags...), it.Tags...))

		mime := it.Mime
		if mime == "" && len(it.Data) > 0 {
			mime = "application/pdf"
		}

		var id int
		if err := pool.QueryRow(ctx,
			`INSERT INTO pieces (title, categories, tags, source, youtube, composer, arranger,
			                     difficulty, notes, storage, collection_id,
			                     pdf_data, pdf_filename, pdf_mime, pdf_sha256, pdf_size)
			 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
			it.Title, cats, tags, it.Source, it.Youtube, it.Composer, it.Arranger,
			clampDifficulty(it.Difficulty), it.Notes, opt.Storage, colID,
			nilIfEmptyBytes(it.Data), nilIfEmpty(it.Filename), nilIfEmpty(mime), sum, size,
		).Scan(&id); err != nil {
			log.Println("massUpload insert:", err)
			res.Status, res.Reason = "error", "konnte nicht gespeichert werden"
			failed++
			results = append(results, res)
			continue
		}
		dup.add(it.Title, shaStr, opt.Storage)
		res.Status, res.ID = "created", id
		created++
		results = append(results, res)
	}

	status := 201
	if created == 0 {
		status = 200
	}
	return c.Status(status).JSON(fiber.Map{
		"storage":    opt.Storage,
		"collection": opt.Collection,
		"received":   len(items),
		"created":    created,
		"skipped":    skipped,
		"failed":     failed,
		"results":    results,
	})
}

func nilIfEmptyBytes(b []byte) []byte {
	if len(b) == 0 {
		return nil
	}
	return b
}

type massJSON struct {
	Collection   string   `json:"collection"`
	Storage      string   `json:"storage"`
	Categories   []string `json:"categories"`
	Tags         []string `json:"tags"`
	SkipExisting *bool    `json:"skip_existing"`
	Items        []struct {
		Title      string   `json:"title"`
		Filename   string   `json:"filename"`
		PdfBase64  string   `json:"pdf_base64"`
		Composer   string   `json:"composer"`
		Arranger   string   `json:"arranger"`
		Notes      string   `json:"notes"`
		Source     string   `json:"source"`
		Youtube    string   `json:"youtube"`
		Difficulty int      `json:"difficulty"`
		Categories []string `json:"categories"`
		Tags       []string `json:"tags"`
	} `json:"items"`
}

func collectMassItems(c *fiber.Ctx) ([]massItem, massOptions, error) {
	opt := massOptions{Storage: StorageMass, SkipExisting: true}

	if isJSONBody(c) {
		var b massJSON
		if err := c.BodyParser(&b); err != nil {
			return nil, opt, fiber.NewError(400, "ungültiges JSON")
		}
		opt.Collection = strings.TrimSpace(b.Collection)
		opt.Categories = b.Categories
		opt.Tags = b.Tags
		if b.SkipExisting != nil {
			opt.SkipExisting = *b.SkipExisting
		}
		if s := strings.TrimSpace(b.Storage); s != "" {
			if !validStorage(s) {
				return nil, opt, fiber.NewError(400, "storage muss selected oder mass sein")
			}
			opt.Storage = s
		}
		items := make([]massItem, 0, len(b.Items))
		for _, raw := range b.Items {
			it := massItem{
				Filename:   strings.TrimSpace(raw.Filename),
				Title:      strings.TrimSpace(raw.Title),
				Composer:   strings.TrimSpace(raw.Composer),
				Arranger:   strings.TrimSpace(raw.Arranger),
				Notes:      strings.TrimSpace(raw.Notes),
				Source:     strings.TrimSpace(raw.Source),
				Youtube:    strings.TrimSpace(raw.Youtube),
				Difficulty: raw.Difficulty,
				Categories: raw.Categories,
				Tags:       raw.Tags,
			}
			if s := strings.TrimSpace(raw.PdfBase64); s != "" {
				data, err := base64.StdEncoding.DecodeString(s)
				if err != nil {
					return nil, opt, fiber.NewError(400,
						"pdf_base64 ist kein gültiges Base64 bei \""+it.Title+it.Filename+"\"")
				}
				it.Data = data
				it.Mime = "application/pdf"
			}
			if it.Title == "" {
				if it.Filename != "" {
					it.Title = titleFromFilename(it.Filename)
				}
			}
			if it.Filename == "" && it.Title != "" && len(it.Data) > 0 {
				it.Filename = it.Title + ".pdf"
			}
			items = append(items, it)
		}
		return items, opt, nil
	}

	form, err := c.MultipartForm()
	if err != nil {
		return nil, opt, fiber.NewError(400, "multipart/form-data oder application/json erwartet")
	}
	opt.Collection = strings.TrimSpace(c.FormValue("collection"))
	opt.Categories = normList(form.Value["categories"])
	opt.Tags = normList(form.Value["tags"])
	if v := strings.TrimSpace(c.FormValue("skip_existing")); v != "" {
		opt.SkipExisting = v != "0" && strings.ToLower(v) != "false"
	}
	if s := strings.TrimSpace(c.FormValue("storage")); s != "" {
		if !validStorage(s) {
			return nil, opt, fiber.NewError(400, "storage muss selected oder mass sein")
		}
		opt.Storage = s
	}

	// "files" ist der dokumentierte Name; "files[]"/"pdf" nehmen wir kulant mit.
	headers := []*multipart.FileHeader{}
	for _, key := range []string{"files", "files[]", "pdf", "pdfs"} {
		headers = append(headers, form.File[key]...)
	}

	items := make([]massItem, 0, len(headers))
	for _, fh := range headers {
		it := massItem{Filename: filepath.Base(fh.Filename), Title: titleFromFilename(fh.Filename)}
		f, err := fh.Open()
		if err != nil {
			items = append(items, it)
			continue
		}
		data, err := io.ReadAll(f)
		f.Close()
		if err == nil && len(data) > 0 {
			it.Data = data
			it.Mime = fh.Header.Get("Content-Type")
			if it.Mime == "" {
				it.Mime = "application/pdf"
			}
		}
		items = append(items, it)
	}
	return items, opt, nil
}
