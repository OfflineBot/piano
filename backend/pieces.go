package main

// Pieces: data model, reading, creating, editing, moving between tiers.
//
// Two storage tiers (see db.go):
//   selected - the curated library
//   mass     - bulk storage: unsorted collections, filled automatically
//
// They are interchangeable: every piece can be moved either way, one at a
// time via /move or in bulk via /bulk.
//
// Writing endpoints accept BOTH multipart/form-data (browser upload) and
// application/json (automation, PDF as base64). See the hidden guide in
// frontend/index.html.

import (
	"context"
	"encoding/base64"
	"io"
	"log"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
)

type Piece struct {
	ID          int       `json:"id"`
	Title       string    `json:"title"`
	Categories  []string  `json:"categories"`
	Tags        []string  `json:"tags"`
	Source      string    `json:"source"`
	Youtube     string    `json:"youtube"`
	Composer    string    `json:"composer"`
	Arranger    string    `json:"arranger"`
	Difficulty  int       `json:"difficulty"`
	Notes       string    `json:"notes"`
	Storage     string    `json:"storage"`
	HasPDF      bool      `json:"has_pdf"`
	PdfFilename *string   `json:"pdf_filename"`
	PdfSize     *int      `json:"pdf_size"`
	PdfSHA256   *string   `json:"pdf_sha256"`
	Archived    bool      `json:"archived"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

func sanitize(s string) string {
	return strings.NewReplacer("\"", "", "\\", "", "\r", "", "\n", "").Replace(s)
}

// ---------------- Collecting input ----------------

// Values from a repeated form field or a comma-separated list
func normList(vals []string) []string {
	out := []string{}
	seen := map[string]bool{}
	for _, v := range vals {
		for _, part := range strings.Split(v, ",") {
			p := strings.TrimSpace(part)
			if p == "" || seen[p] {
				continue
			}
			seen[p] = true
			out = append(out, p)
		}
	}
	return out
}

// pieceInput is the unified view of multipart and JSON input.
// "set" remembers which fields were actually sent - only those are touched
// by a JSON PUT (partial update).
type pieceInput struct {
	Title      string
	Categories []string
	Tags       []string
	Source     string
	Youtube    string
	Composer   string
	Arranger   string
	Notes      string
	Difficulty int
	Storage    string
	PDF        []byte
	PdfName    string
	PdfMime    string
	RemovePDF  bool
	set        map[string]bool
}

func (in *pieceInput) has(f string) bool { return in.set[f] }

func clampDifficulty(d int) int {
	if d < 0 {
		return 0
	}
	if d > 5 {
		return 5
	}
	return d
}

// Read the PDF from a multipart upload (field "pdf"); nil if there is none
func readPDFFile(c *fiber.Ctx) (data []byte, fname, mime string) {
	fh, err := c.FormFile("pdf")
	if err != nil || fh == nil {
		return nil, "", ""
	}
	f, err := fh.Open()
	if err != nil {
		return nil, "", ""
	}
	defer f.Close()
	b, err := io.ReadAll(f)
	if err != nil || len(b) == 0 {
		return nil, "", ""
	}
	m := fh.Header.Get("Content-Type")
	if m == "" {
		m = "application/pdf"
	}
	return b, fh.Filename, m
}

type pieceJSON struct {
	Title      *string   `json:"title"`
	Categories *[]string `json:"categories"`
	Tags       *[]string `json:"tags"`
	Source     *string   `json:"source"`
	Youtube    *string   `json:"youtube"`
	Composer   *string   `json:"composer"`
	Arranger   *string   `json:"arranger"`
	Notes      *string   `json:"notes"`
	Difficulty *int      `json:"difficulty"`
	Storage    *string   `json:"storage"`
	PdfBase64  *string   `json:"pdf_base64"`
	PdfName    *string   `json:"pdf_filename"`
	RemovePDF  *bool     `json:"remove_pdf"`
}

func isJSONBody(c *fiber.Ctx) bool {
	return strings.HasPrefix(strings.ToLower(c.Get("Content-Type")), "application/json")
}

func parsePieceInput(c *fiber.Ctx) (*pieceInput, error) {
	// Never leave Categories/Tags nil: those columns are NOT NULL, and a nil
	// slice would arrive as SQL NULL.
	in := &pieceInput{
		Categories: []string{},
		Tags:       []string{},
		set:        map[string]bool{},
	}

	if isJSONBody(c) {
		var b pieceJSON
		if err := c.BodyParser(&b); err != nil {
			return nil, fiber.NewError(400, "invalid JSON")
		}
		mark := func(name string, ok bool) {
			if ok {
				in.set[name] = true
			}
		}
		if b.Title != nil {
			in.Title = strings.TrimSpace(*b.Title)
		}
		mark("title", b.Title != nil)
		if b.Categories != nil {
			in.Categories = normList(*b.Categories)
		}
		mark("categories", b.Categories != nil)
		if b.Tags != nil {
			in.Tags = normList(*b.Tags)
		}
		mark("tags", b.Tags != nil)
		if b.Source != nil {
			in.Source = strings.TrimSpace(*b.Source)
		}
		mark("source", b.Source != nil)
		if b.Youtube != nil {
			in.Youtube = strings.TrimSpace(*b.Youtube)
		}
		mark("youtube", b.Youtube != nil)
		if b.Composer != nil {
			in.Composer = strings.TrimSpace(*b.Composer)
		}
		mark("composer", b.Composer != nil)
		if b.Arranger != nil {
			in.Arranger = strings.TrimSpace(*b.Arranger)
		}
		mark("arranger", b.Arranger != nil)
		if b.Notes != nil {
			in.Notes = strings.TrimSpace(*b.Notes)
		}
		mark("notes", b.Notes != nil)
		if b.Difficulty != nil {
			in.Difficulty = clampDifficulty(*b.Difficulty)
		}
		mark("difficulty", b.Difficulty != nil)
		if b.Storage != nil {
			in.Storage = strings.TrimSpace(*b.Storage)
		}
		mark("storage", b.Storage != nil)
		if b.RemovePDF != nil {
			in.RemovePDF = *b.RemovePDF
		}
		if b.PdfBase64 != nil && strings.TrimSpace(*b.PdfBase64) != "" {
			raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(*b.PdfBase64))
			if err != nil {
				return nil, fiber.NewError(400, "pdf_base64 is not valid base64")
			}
			if len(raw) > 0 {
				in.PDF = raw
				in.PdfMime = "application/pdf"
				in.PdfName = "sheet.pdf"
				if b.PdfName != nil && strings.TrimSpace(*b.PdfName) != "" {
					in.PdfName = strings.TrimSpace(*b.PdfName)
				}
			}
		}
		return in, nil
	}

	// multipart / urlencoded: every known field counts as set
	for _, f := range []string{"title", "categories", "tags", "source", "youtube",
		"composer", "arranger", "notes", "difficulty", "storage"} {
		in.set[f] = true
	}
	in.Title = strings.TrimSpace(c.FormValue("title"))
	in.Source = strings.TrimSpace(c.FormValue("source"))
	in.Youtube = strings.TrimSpace(c.FormValue("youtube"))
	in.Composer = strings.TrimSpace(c.FormValue("composer"))
	in.Arranger = strings.TrimSpace(c.FormValue("arranger"))
	in.Notes = strings.TrimSpace(c.FormValue("notes"))
	in.Storage = strings.TrimSpace(c.FormValue("storage"))
	in.Difficulty = clampDifficulty(atoiDefault(c.FormValue("difficulty"), 0))
	in.RemovePDF = c.FormValue("remove_pdf") != ""
	if form, err := c.MultipartForm(); err == nil {
		in.Categories = normList(form.Value["categories"])
		in.Tags = normList(form.Value["tags"])
	} else {
		in.Categories = normList([]string{c.FormValue("categories")})
		in.Tags = normList([]string{c.FormValue("tags")})
	}
	in.PDF, in.PdfName, in.PdfMime = readPDFFile(c)
	return in, nil
}

func atoiDefault(s string, def int) int {
	if n, err := strconv.Atoi(strings.TrimSpace(s)); err == nil {
		return n
	}
	return def
}

// ---------------- Reading ----------------

const pieceCols = `id, title, categories, tags, source, youtube,
	composer, arranger, difficulty, notes, storage,
	(pdf_data IS NOT NULL), pdf_filename, pdf_size, pdf_sha256,
	archived, created_at, updated_at`

type rowScanner interface {
	Scan(dest ...any) error
}

func scanPiece(r rowScanner) (Piece, error) {
	var p Piece
	err := r.Scan(&p.ID, &p.Title, &p.Categories, &p.Tags, &p.Source, &p.Youtube,
		&p.Composer, &p.Arranger, &p.Difficulty, &p.Notes, &p.Storage,
		&p.HasPDF, &p.PdfFilename, &p.PdfSize, &p.PdfSHA256,
		&p.Archived, &p.CreatedAt, &p.UpdatedAt)
	return p, err
}

func loadPiece(ctx context.Context, id int) (Piece, error) {
	return scanPiece(pool.QueryRow(ctx,
		`SELECT `+pieceCols+` FROM pieces WHERE id = $1`, id))
}

// Overview. Filters only ever enter the query as placeholders.
//
//	?storage=selected|mass|all   (default: all)
//	?q=<text>                    title/composer/arranger/filename
//	?limit= &offset=             paging (limit 0 = everything)
func listPieces(c *fiber.Ctx, base string) error {
	where := []string{base}
	args := []any{}

	storage := strings.TrimSpace(c.Query("storage", "all"))
	switch storage {
	case "all", "":
		// no restriction
	case StorageSelected, StorageMass:
		args = append(args, storage)
		where = append(where, "storage = $"+strconv.Itoa(len(args)))
	default:
		return c.Status(400).JSON(fiber.Map{"error": "storage must be selected, mass or all"})
	}

	if q := strings.TrimSpace(c.Query("q")); q != "" {
		args = append(args, "%"+strings.ToLower(q)+"%")
		n := "$" + strconv.Itoa(len(args))
		where = append(where, "(lower(title) LIKE "+n+
			" OR lower(composer) LIKE "+n+
			" OR lower(arranger) LIKE "+n+
			" OR lower(coalesce(pdf_filename,'')) LIKE "+n+")")
	}

	sql := `SELECT ` + pieceCols + ` FROM pieces
		WHERE ` + strings.Join(where, " AND ") + `
		ORDER BY title ASC, id ASC`

	if limit := atoiDefault(c.Query("limit"), 0); limit > 0 {
		args = append(args, limit)
		sql += " LIMIT $" + strconv.Itoa(len(args))
	}
	if offset := atoiDefault(c.Query("offset"), 0); offset > 0 {
		args = append(args, offset)
		sql += " OFFSET $" + strconv.Itoa(len(args))
	}

	rows, err := pool.Query(c.UserContext(), sql, args...)
	if err != nil {
		log.Println("listPieces:", err)
		return fiber.ErrInternalServerError
	}
	defer rows.Close()
	list := []Piece{}
	for rows.Next() {
		p, err := scanPiece(rows)
		if err != nil {
			log.Println("listPieces scan:", err)
			return fiber.ErrInternalServerError
		}
		list = append(list, p)
	}
	if err := rows.Err(); err != nil {
		return fiber.ErrInternalServerError
	}
	return c.JSON(list)
}

func getPieces(c *fiber.Ctx) error  { return listPieces(c, "archived = false") }
func getArchive(c *fiber.Ctx) error { return listPieces(c, "archived = true") }

// Counts per tier - feeds the badges in the sidebar.
func getStats(c *fiber.Ctx) error {
	var sel, mass, selPdf, massPdf, arch int
	var massBytes, selBytes int64
	err := pool.QueryRow(c.UserContext(), `
		SELECT
		  count(*) FILTER (WHERE storage='selected' AND NOT archived),
		  count(*) FILTER (WHERE storage='mass'     AND NOT archived),
		  count(*) FILTER (WHERE storage='selected' AND NOT archived AND pdf_data IS NOT NULL),
		  count(*) FILTER (WHERE storage='mass'     AND NOT archived AND pdf_data IS NOT NULL),
		  count(*) FILTER (WHERE archived),
		  coalesce(sum(pdf_size) FILTER (WHERE storage='mass'     AND NOT archived), 0),
		  coalesce(sum(pdf_size) FILTER (WHERE storage='selected' AND NOT archived), 0)
		FROM pieces`).Scan(&sel, &mass, &selPdf, &massPdf, &arch, &massBytes, &selBytes)
	if err != nil {
		return fiber.ErrInternalServerError
	}
	return c.JSON(fiber.Map{
		"selected":       sel,
		"selected_pdf":   selPdf,
		"selected_bytes": selBytes,
		"mass":           mass,
		"mass_pdf":       massPdf,
		"mass_bytes":     massBytes,
		"archived":       arch,
		"total":          sel + mass,
		"storage_levels": []string{StorageSelected, StorageMass},
	})
}

func getPiece(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "invalid id"})
	}
	p, err := loadPiece(c.UserContext(), id)
	if err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "not found"})
	}
	return c.JSON(p)
}

// Serving a PDF happens in two steps on purpose: first the cheap metadata
// query, then the blob. With a matching If-None-Match we answer 304 and
// never touch the BYTEA column at all - so re-opening a sheet costs one
// small round trip instead of re-sending megabytes.
func getPDF(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(400).SendString("invalid id")
	}

	var sum, fname, mime *string
	var hasPDF bool
	if err := pool.QueryRow(c.UserContext(),
		`SELECT pdf_sha256, pdf_filename, pdf_mime, pdf_data IS NOT NULL
		 FROM pieces WHERE id = $1`, id).Scan(&sum, &fname, &mime, &hasPDF); err != nil || !hasPDF {
		return c.Status(404).SendString("no PDF available")
	}

	ct := "application/pdf"
	if mime != nil && *mime != "" {
		ct = *mime
	}
	disp := "inline"
	if c.Query("dl") != "" {
		disp = "attachment"
	}
	name := "sheet.pdf"
	if fname != nil && *fname != "" {
		name = sanitize(*fname)
	}

	// The content hash is a perfect ETag: it changes exactly when the PDF does.
	if sum != nil && *sum != "" {
		etag := `"` + *sum + `"`
		c.Set("ETag", etag)
		// private: these are behind a login and must not land in shared caches.
		c.Set("Cache-Control", "private, max-age=86400, must-revalidate")
		if match := c.Get("If-None-Match"); match != "" && etagMatches(match, etag) {
			return c.SendStatus(fiber.StatusNotModified)
		}
	}

	var data []byte
	if err := pool.QueryRow(c.UserContext(),
		"SELECT pdf_data FROM pieces WHERE id = $1", id).Scan(&data); err != nil || data == nil {
		return c.Status(404).SendString("no PDF available")
	}

	c.Set("Content-Type", ct)
	c.Set("Content-Disposition", disp+`; filename="`+name+`"`)
	return c.Send(data)
}

// If-None-Match may carry a list and weak validators ("W/" prefix).
func etagMatches(header, etag string) bool {
	for _, part := range strings.Split(header, ",") {
		p := strings.TrimSpace(part)
		if p == "*" || p == etag || strings.TrimPrefix(p, "W/") == etag {
			return true
		}
	}
	return false
}

// ---------------- Writing ----------------

func postPiece(c *fiber.Ctx) error {
	in, err := parsePieceInput(c)
	if err != nil {
		return err
	}
	if in.Title == "" {
		return c.Status(400).JSON(fiber.Map{"error": "title is missing"})
	}
	storage := StorageSelected
	if in.has("storage") && in.Storage != "" {
		if !validStorage(in.Storage) {
			return c.Status(400).JSON(fiber.Map{"error": "storage must be selected or mass"})
		}
		storage = in.Storage
	}
	ctx := c.UserContext()
	if err := ensureCategories(ctx, in.Categories); err != nil {
		return fiber.ErrInternalServerError
	}

	var sum *string
	var size *int
	if in.PDF != nil {
		s := sha256hex(in.PDF)
		n := len(in.PDF)
		sum, size = &s, &n
	}

	var id int
	if err := pool.QueryRow(ctx,
		`INSERT INTO pieces (title, categories, tags, source, youtube, composer, arranger,
		                     difficulty, notes, storage,
		                     pdf_data, pdf_filename, pdf_mime, pdf_sha256, pdf_size)
		 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
		in.Title, in.Categories, in.Tags, in.Source, in.Youtube, in.Composer, in.Arranger,
		in.Difficulty, in.Notes, storage,
		in.PDF, nilIfEmpty(in.PdfName), nilIfEmpty(in.PdfMime), sum, size).Scan(&id); err != nil {
		log.Println("postPiece:", err)
		return fiber.ErrInternalServerError
	}
	p, err := loadPiece(ctx, id)
	if err != nil {
		return fiber.ErrInternalServerError
	}
	return c.Status(201).JSON(p)
}

func nilIfEmpty(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func putPiece(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "invalid id"})
	}
	in, err := parsePieceInput(c)
	if err != nil {
		return err
	}
	ctx := c.UserContext()
	if _, err := loadPiece(ctx, id); err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "not found"})
	}
	if in.has("title") && in.Title == "" {
		return c.Status(400).JSON(fiber.Map{"error": "title is missing"})
	}
	if in.has("storage") && in.Storage != "" && !validStorage(in.Storage) {
		return c.Status(400).JSON(fiber.Map{"error": "storage must be selected or mass"})
	}
	if err := ensureCategories(ctx, in.Categories); err != nil {
		return fiber.ErrInternalServerError
	}

	sets := []string{"updated_at = now()"}
	args := []any{}
	put := func(col string, v any) {
		args = append(args, v)
		sets = append(sets, col+" = $"+strconv.Itoa(len(args)))
	}

	if in.has("title") {
		put("title", in.Title)
	}
	if in.has("categories") {
		put("categories", in.Categories)
	}
	if in.has("tags") {
		put("tags", in.Tags)
	}
	if in.has("source") {
		put("source", in.Source)
	}
	if in.has("youtube") {
		put("youtube", in.Youtube)
	}
	if in.has("composer") {
		put("composer", in.Composer)
	}
	if in.has("arranger") {
		put("arranger", in.Arranger)
	}
	if in.has("notes") {
		put("notes", in.Notes)
	}
	if in.has("difficulty") {
		put("difficulty", in.Difficulty)
	}
	if in.has("storage") && in.Storage != "" {
		put("storage", in.Storage)
	}

	switch {
	case in.PDF != nil:
		// New PDF -> replaces the existing one; becomes "have it" automatically
		put("pdf_data", in.PDF)
		put("pdf_filename", in.PdfName)
		put("pdf_mime", in.PdfMime)
		put("pdf_sha256", sha256hex(in.PDF))
		put("pdf_size", len(in.PDF))
	case in.RemovePDF:
		// Remove the PDF -> back to "don't have it"
		sets = append(sets,
			"pdf_data = NULL", "pdf_filename = NULL", "pdf_mime = NULL",
			"pdf_sha256 = NULL", "pdf_size = NULL")
	}

	args = append(args, id)
	if _, err := pool.Exec(ctx,
		"UPDATE pieces SET "+strings.Join(sets, ", ")+
			" WHERE id = $"+strconv.Itoa(len(args)), args...); err != nil {
		log.Println("putPiece:", err)
		return fiber.ErrInternalServerError
	}

	p, err := loadPiece(ctx, id)
	if err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "not found"})
	}
	return c.JSON(p)
}

// "Deleting" = moving to the archive (nothing is ever really lost).
func archivePiece(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "invalid id"})
	}
	if _, err := pool.Exec(c.UserContext(),
		"UPDATE pieces SET archived = true, updated_at = now() WHERE id = $1", id); err != nil {
		return fiber.ErrInternalServerError
	}
	return c.SendStatus(fiber.StatusNoContent)
}

func restorePiece(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "invalid id"})
	}
	if _, err := pool.Exec(c.UserContext(),
		"UPDATE pieces SET archived = false, updated_at = now() WHERE id = $1", id); err != nil {
		return fiber.ErrInternalServerError
	}
	return c.SendStatus(fiber.StatusNoContent)
}

// ---------------- Moving between tiers ----------------

// Move a single piece to the other tier. Works in both directions.
func movePiece(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "invalid id"})
	}
	var b struct {
		Storage string `json:"storage"`
	}
	if err := c.BodyParser(&b); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "invalid request"})
	}
	storage := strings.TrimSpace(b.Storage)
	if !validStorage(storage) {
		return c.Status(400).JSON(fiber.Map{"error": "storage must be selected or mass"})
	}
	ctx := c.UserContext()
	if _, err := pool.Exec(ctx,
		"UPDATE pieces SET storage=$1, updated_at=now() WHERE id=$2", storage, id); err != nil {
		return fiber.ErrInternalServerError
	}
	p, err := loadPiece(ctx, id)
	if err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "not found"})
	}
	return c.JSON(p)
}

// Bulk action for many pieces at once - the workhorse for re-sorting.
// Every field is optional; only what should change needs to be given.
func bulkUpdatePieces(c *fiber.Ctx) error {
	var b struct {
		IDs              []int     `json:"ids"`
		Storage          string    `json:"storage"`
		AddCategories    []string  `json:"add_categories"`
		RemoveCategories []string  `json:"remove_categories"`
		SetCategories    *[]string `json:"set_categories"`
		AddTags          []string  `json:"add_tags"`
		Composer         *string   `json:"composer"`
		Arranger         *string   `json:"arranger"`
		Difficulty       *int      `json:"difficulty"`
		Archived         *bool     `json:"archived"`
	}
	if err := c.BodyParser(&b); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "invalid request"})
	}
	if len(b.IDs) == 0 {
		return c.Status(400).JSON(fiber.Map{"error": "ids are missing"})
	}
	if len(b.IDs) > 1000 {
		return c.Status(400).JSON(fiber.Map{"error": "at most 1000 ids per call"})
	}
	if b.Storage != "" && !validStorage(b.Storage) {
		return c.Status(400).JSON(fiber.Map{"error": "storage must be selected or mass"})
	}

	ctx := c.UserContext()
	sets := []string{"updated_at = now()"}
	args := []any{}
	put := func(expr string, v any) {
		args = append(args, v)
		sets = append(sets, strings.ReplaceAll(expr, "?", "$"+strconv.Itoa(len(args))))
	}

	if b.Storage != "" {
		put("storage = ?", b.Storage)
	}
	if b.SetCategories != nil {
		cats := normList(*b.SetCategories)
		if err := ensureCategories(ctx, cats); err != nil {
			return fiber.ErrInternalServerError
		}
		put("categories = ?", cats)
	} else {
		if add := normList(b.AddCategories); len(add) > 0 {
			if err := ensureCategories(ctx, add); err != nil {
				return fiber.ErrInternalServerError
			}
			// Union without duplicates, order kept stable
			put(`categories = (
				SELECT coalesce(array_agg(x ORDER BY ord), '{}')
				FROM (SELECT DISTINCT ON (x) x, ord FROM unnest(categories || ?::text[])
				      WITH ORDINALITY AS t(x, ord) ORDER BY x, ord) u)`, add)
		}
		if rem := normList(b.RemoveCategories); len(rem) > 0 {
			put(`categories = (
				SELECT coalesce(array_agg(x ORDER BY ord), '{}')
				FROM unnest(categories) WITH ORDINALITY AS t(x, ord)
				WHERE NOT (x = ANY(?::text[])))`, rem)
		}
	}
	if add := normList(b.AddTags); len(add) > 0 {
		put(`tags = (
			SELECT coalesce(array_agg(x ORDER BY ord), '{}')
			FROM (SELECT DISTINCT ON (x) x, ord FROM unnest(tags || ?::text[])
			      WITH ORDINALITY AS t(x, ord) ORDER BY x, ord) u)`, add)
	}
	if b.Composer != nil {
		put("composer = ?", strings.TrimSpace(*b.Composer))
	}
	if b.Arranger != nil {
		put("arranger = ?", strings.TrimSpace(*b.Arranger))
	}
	if b.Difficulty != nil {
		put("difficulty = ?", clampDifficulty(*b.Difficulty))
	}
	if b.Archived != nil {
		put("archived = ?", *b.Archived)
	}
	if len(sets) == 1 {
		return c.Status(400).JSON(fiber.Map{"error": "no change given"})
	}

	args = append(args, b.IDs)
	tag, err := pool.Exec(ctx,
		"UPDATE pieces SET "+strings.Join(sets, ", ")+
			" WHERE id = ANY($"+strconv.Itoa(len(args))+")", args...)
	if err != nil {
		log.Println("bulkUpdatePieces:", err)
		return fiber.ErrInternalServerError
	}
	return c.JSON(fiber.Map{"updated": tag.RowsAffected()})
}

// ---------------- Categories ----------------
func getCategories(c *fiber.Ctx) error {
	rows, err := pool.Query(c.UserContext(), "SELECT name, color FROM categories ORDER BY name")
	if err != nil {
		return fiber.ErrInternalServerError
	}
	defer rows.Close()
	type Cat struct {
		Name  string `json:"name"`
		Color string `json:"color"`
	}
	list := []Cat{}
	for rows.Next() {
		var ct Cat
		if err := rows.Scan(&ct.Name, &ct.Color); err != nil {
			return fiber.ErrInternalServerError
		}
		list = append(list, ct)
	}
	return c.JSON(list)
}

func postCategory(c *fiber.Ctx) error {
	var body struct {
		Name  string `json:"name"`
		Color string `json:"color"`
	}
	if err := c.BodyParser(&body); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "invalid request"})
	}
	name := strings.TrimSpace(body.Name)
	if name == "" {
		return c.Status(400).JSON(fiber.Map{"error": "name is missing"})
	}
	color := strings.TrimSpace(body.Color)
	if err := upsertCategory(c.UserContext(), name, color); err != nil {
		return fiber.ErrInternalServerError
	}
	return c.Status(201).JSON(fiber.Map{"name": name, "color": color})
}

// Removes the category itself. Pieces keep their category names, so no
// sheet is affected by this.
func deleteCategory(c *fiber.Ctx) error {
	name, err := url.PathUnescape(c.Params("name"))
	if err != nil {
		name = c.Params("name")
	}
	if _, err := pool.Exec(c.UserContext(), "DELETE FROM categories WHERE name = $1", name); err != nil {
		return fiber.ErrInternalServerError
	}
	return c.SendStatus(fiber.StatusNoContent)
}
