package main

// REST-API (Fiber) + Auslieferung des Frontends.
// Jeder mit Zugriff auf die Seite kann Noten sehen UND hinzufügen/bearbeiten.

import (
	"io"
	"log"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
)

type Piece struct {
	ID          int      `json:"id"`
	Title       string   `json:"title"`
	Categories  []string `json:"categories"`
	Source      string   `json:"source"`
	Youtube     string   `json:"youtube"`
	HasPDF      bool     `json:"has_pdf"`
	PdfFilename *string  `json:"pdf_filename"`
}

func sanitize(s string) string {
	return strings.NewReplacer("\"", "", "\\", "", "\r", "", "\n", "").Replace(s)
}

// Kategorien aus dem (mehrfach vorkommenden) Formularfeld einsammeln
func normCats(vals []string) []string {
	out := []string{}
	for _, v := range vals {
		for _, part := range strings.Split(v, ",") {
			if p := strings.TrimSpace(part); p != "" {
				out = append(out, p)
			}
		}
	}
	return out
}

func formCats(c *fiber.Ctx) []string {
	if form, err := c.MultipartForm(); err == nil {
		return normCats(form.Value["categories"])
	}
	return normCats([]string{c.FormValue("categories")})
}

// PDF aus dem Upload lesen; gibt nil zurück, wenn keins dabei ist
func readPDF(c *fiber.Ctx) (data []byte, fname, mime *string) {
	fh, err := c.FormFile("pdf")
	if err != nil || fh == nil {
		return nil, nil, nil
	}
	f, err := fh.Open()
	if err != nil {
		return nil, nil, nil
	}
	defer f.Close()
	b, err := io.ReadAll(f)
	if err != nil || len(b) == 0 {
		return nil, nil, nil
	}
	name := fh.Filename
	m := fh.Header.Get("Content-Type")
	if m == "" {
		m = "application/pdf"
	}
	return b, &name, &m
}

// ---------------- Kategorien ----------------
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
		return c.Status(400).JSON(fiber.Map{"error": "ungültige Anfrage"})
	}
	name := strings.TrimSpace(body.Name)
	if name == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Name fehlt"})
	}
	color := strings.TrimSpace(body.Color)
	if err := upsertCategory(c.UserContext(), name, color); err != nil {
		return fiber.ErrInternalServerError
	}
	return c.Status(201).JSON(fiber.Map{"name": name, "color": color})
}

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

// ---------------- Stücke ----------------
// Öffentlich lesbar: Übersicht (Titel, Kategorien, Links) – aber NICHT die PDFs.
// where ist ein fester, interner String (keine Nutzereingabe) -> kein Injection-Risiko.
func queryPiecesWhere(c *fiber.Ctx, where string) error {
	rows, err := pool.Query(c.UserContext(),
		`SELECT id, title, categories, source, youtube,
		        (pdf_data IS NOT NULL), pdf_filename
		 FROM pieces WHERE `+where+` ORDER BY title ASC`)
	if err != nil {
		return fiber.ErrInternalServerError
	}
	defer rows.Close()
	list := []Piece{}
	for rows.Next() {
		var p Piece
		if err := rows.Scan(&p.ID, &p.Title, &p.Categories, &p.Source, &p.Youtube, &p.HasPDF, &p.PdfFilename); err != nil {
			return fiber.ErrInternalServerError
		}
		list = append(list, p)
	}
	return c.JSON(list)
}

func getPieces(c *fiber.Ctx) error  { return queryPiecesWhere(c, "wish = false AND archived = false") }
func getArchive(c *fiber.Ctx) error { return queryPiecesWhere(c, "archived = true AND wish = false") }
func getWishes(c *fiber.Ctx) error  { return queryPiecesWhere(c, "wish = true") }

func getPDF(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(400).SendString("ungültige ID")
	}
	var data []byte
	var fname, mime *string
	err = pool.QueryRow(c.UserContext(),
		"SELECT pdf_data, pdf_filename, pdf_mime FROM pieces WHERE id = $1", id).
		Scan(&data, &fname, &mime)
	if err != nil || data == nil {
		return c.Status(404).SendString("Kein PDF vorhanden")
	}
	ct := "application/pdf"
	if mime != nil && *mime != "" {
		ct = *mime
	}
	c.Set("Content-Type", ct)
	disp := "inline"
	if c.Query("dl") != "" {
		disp = "attachment"
	}
	name := "noten.pdf"
	if fname != nil && *fname != "" {
		name = sanitize(*fname)
	}
	c.Set("Content-Disposition", disp+`; filename="`+name+`"`)
	return c.Send(data)
}

func postPiece(c *fiber.Ctx) error {
	title := strings.TrimSpace(c.FormValue("title"))
	if title == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Titel fehlt"})
	}
	cats := formCats(c)
	if err := ensureCategories(c.UserContext(), cats); err != nil {
		return fiber.ErrInternalServerError
	}
	source := strings.TrimSpace(c.FormValue("source"))
	youtube := strings.TrimSpace(c.FormValue("youtube"))
	data, fname, mime := readPDF(c)

	var id int
	if err := pool.QueryRow(c.UserContext(),
		`INSERT INTO pieces (title, categories, source, youtube, pdf_data, pdf_filename, pdf_mime)
		 VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
		title, cats, source, youtube, data, fname, mime).Scan(&id); err != nil {
		log.Println("postPiece:", err)
		return fiber.ErrInternalServerError
	}
	return c.Status(201).JSON(Piece{
		ID: id, Title: title, Categories: cats, Source: source,
		Youtube: youtube, HasPDF: data != nil, PdfFilename: fname,
	})
}

func putPiece(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "ungültige ID"})
	}
	title := strings.TrimSpace(c.FormValue("title"))
	if title == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Titel fehlt"})
	}
	cats := formCats(c)
	if err := ensureCategories(c.UserContext(), cats); err != nil {
		return fiber.ErrInternalServerError
	}
	source := strings.TrimSpace(c.FormValue("source"))
	youtube := strings.TrimSpace(c.FormValue("youtube"))
	data, fname, mime := readPDF(c)
	removePdf := c.FormValue("remove_pdf") != ""

	ctx := c.UserContext()
	switch {
	case data != nil:
		// Neues PDF -> ersetzt vorhandenes; wird automatisch "Have it"
		_, err = pool.Exec(ctx,
			`UPDATE pieces SET title=$1, categories=$2, source=$3, youtube=$4,
			        pdf_data=$5, pdf_filename=$6, pdf_mime=$7 WHERE id=$8`,
			title, cats, source, youtube, data, fname, mime, id)
	case removePdf:
		// PDF entfernen -> wird wieder "Don't have it"
		_, err = pool.Exec(ctx,
			`UPDATE pieces SET title=$1, categories=$2, source=$3, youtube=$4,
			        pdf_data=NULL, pdf_filename=NULL, pdf_mime=NULL WHERE id=$5`,
			title, cats, source, youtube, id)
	default:
		_, err = pool.Exec(ctx,
			`UPDATE pieces SET title=$1, categories=$2, source=$3, youtube=$4 WHERE id=$5`,
			title, cats, source, youtube, id)
	}
	if err != nil {
		log.Println("putPiece:", err)
		return fiber.ErrInternalServerError
	}

	var p Piece
	if err := pool.QueryRow(ctx,
		`SELECT id, title, categories, source, youtube, (pdf_data IS NOT NULL), pdf_filename
		 FROM pieces WHERE id = $1`, id).
		Scan(&p.ID, &p.Title, &p.Categories, &p.Source, &p.Youtube, &p.HasPDF, &p.PdfFilename); err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "nicht gefunden"})
	}
	return c.JSON(p)
}

// "Löschen" = ins Archiv verschieben (nichts geht wirklich verloren).
func archivePiece(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "ungültige ID"})
	}
	if _, err := pool.Exec(c.UserContext(), "UPDATE pieces SET archived = true WHERE id = $1", id); err != nil {
		return fiber.ErrInternalServerError
	}
	return c.SendStatus(fiber.StatusNoContent)
}

func restorePiece(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "ungültige ID"})
	}
	if _, err := pool.Exec(c.UserContext(), "UPDATE pieces SET archived = false WHERE id = $1", id); err != nil {
		return fiber.ErrInternalServerError
	}
	return c.SendStatus(fiber.StatusNoContent)
}

// ---------------- Wünsche ----------------
// Öffentlich: jeder (auch ohne Login) kann etwas vorschlagen.
func postWish(c *fiber.Ctx) error {
	title := strings.TrimSpace(c.FormValue("title"))
	if title == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Titel fehlt"})
	}
	cats := formCats(c)
	_ = ensureCategories(c.UserContext(), cats)
	source := strings.TrimSpace(c.FormValue("source"))
	youtube := strings.TrimSpace(c.FormValue("youtube"))
	data, fname, mime := readPDF(c)
	if _, err := pool.Exec(c.UserContext(),
		`INSERT INTO pieces (title, categories, source, youtube, pdf_data, pdf_filename, pdf_mime, wish)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, true)`,
		title, cats, source, youtube, data, fname, mime); err != nil {
		log.Println("postWish:", err)
		return fiber.ErrInternalServerError
	}
	return c.Status(201).JSON(fiber.Map{"message": "Wunsch eingereicht – muss noch bestätigt werden."})
}

// Angemeldete Nutzer bestätigen einen Wunsch -> wird zur echten Note.
func approveWish(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "ungültige ID"})
	}
	if _, err := pool.Exec(c.UserContext(),
		"UPDATE pieces SET wish = false WHERE id = $1 AND wish = true", id); err != nil {
		return fiber.ErrInternalServerError
	}
	return c.SendStatus(fiber.StatusNoContent)
}

// Ablehnen: mit PDF -> ins Archiv (nichts geht verloren), ohne PDF -> löschen.
func rejectWish(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "ungültige ID"})
	}
	var hasPDF bool
	if err := pool.QueryRow(c.UserContext(),
		"SELECT pdf_data IS NOT NULL FROM pieces WHERE id = $1 AND wish = true", id).Scan(&hasPDF); err != nil {
		return c.SendStatus(fiber.StatusNoContent) // schon weg / nicht gefunden
	}
	if hasPDF {
		_, err = pool.Exec(c.UserContext(),
			"UPDATE pieces SET wish = false, archived = true WHERE id = $1", id)
	} else {
		_, err = pool.Exec(c.UserContext(),
			"DELETE FROM pieces WHERE id = $1 AND wish = true", id)
	}
	if err != nil {
		return fiber.ErrInternalServerError
	}
	return c.SendStatus(fiber.StatusNoContent)
}

func main() {
	if err := initDB(); err != nil {
		log.Fatal("Start fehlgeschlagen: ", err)
	}
	defer pool.Close()

	app := fiber.New(fiber.Config{
		BodyLimit: 50 * 1024 * 1024, // große PDFs erlauben
	})

	// Kein Caching für HTML/JS/CSS -> Updates kommen nach jedem Deploy sofort an
	app.Use(func(c *fiber.Ctx) error {
		p := c.Path()
		if p == "/" || strings.HasSuffix(p, ".html") ||
			strings.HasSuffix(p, ".js") || strings.HasSuffix(p, ".css") {
			c.Set("Cache-Control", "no-cache, no-store, must-revalidate")
		}
		return c.Next()
	})

	// Öffentliche Auth-Routen
	app.Post("/api/register", register)
	app.Post("/api/login", login)
	app.Post("/api/logout", logout)
	app.Get("/api/me", me)

	// Öffentlich lesbar: Übersicht & Kategorien (aber KEINE PDFs!)
	app.Get("/api/pieces", getPieces)
	app.Get("/api/categories", getCategories)
	// Öffentlich: Wunsch einreichen (auch ohne Login)
	app.Post("/api/wishes", postWish)

	// Geschützt: PDFs, Änderungen, Archiv und Wunsch-Freigabe – nur angemeldet.
	// Ohne Login gibt es KEINEN Zugriff auf die Noten selbst.
	api := app.Group("/api", requireAuth)
	api.Get("/pieces/:id/pdf", getPDF)
	api.Post("/pieces", postPiece)
	api.Put("/pieces/:id", putPiece)
	api.Delete("/pieces/:id", archivePiece)
	api.Post("/pieces/:id/restore", restorePiece)
	api.Get("/archive", getArchive)
	api.Get("/wishes", getWishes)
	api.Post("/wishes/:id/approve", approveWish)
	api.Post("/wishes/:id/reject", rejectWish)
	api.Post("/categories", postCategory)
	api.Delete("/categories/:name", deleteCategory)

	// Admin-Bereich
	admin := app.Group("/api/admin", requireAuth, requireAdmin)
	admin.Get("/users", listUsers)
	admin.Post("/users/:id/approve", setUserStatus("approved"))
	admin.Post("/users/:id/reject", setUserStatus("rejected"))
	admin.Post("/users/:id/role", setUserRole)
	admin.Delete("/users/:id", deleteUser)

	// Frontend (statische Dateien) zuletzt registrieren.
	// CacheDuration -1 => Static setzt KEIN eigenes Cache-Control (unsere no-cache-
	// Middleware greift), damit Deploys sofort sichtbar sind.
	app.Static("/", env("FRONTEND_DIR", "/frontend"), fiber.Static{
		CacheDuration: -1 * time.Second,
	})

	port := env("PORT", "3000")
	log.Println("Piano Noten läuft auf Port " + port)
	if err := app.Listen(":" + port); err != nil {
		log.Fatal(err)
	}
}
