package main

// Einstiegspunkt: Routen registrieren und Frontend ausliefern.
//
// Zugriffsmodell:
//   - Öffentlich lesbar: Übersicht, Kategorien, Sammlungen, Zahlen.
//   - Die Noten selbst (PDF ansehen/Download/Piano Mode) nur angemeldet.
//   - Schreiben: angemeldet per Session-Cookie ODER per API-Token
//     (Authorization: Bearer …) – letzteres für Automatisierung.
//
// Die vollständige Anleitung für automatisierte Uploads steckt – nur im
// HTML-Quelltext sichtbar – in frontend/index.html (#ai-upload-guide).

import (
	"log"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
)

func main() {
	if err := initDB(); err != nil {
		log.Fatal("Start fehlgeschlagen: ", err)
	}
	defer pool.Close()

	// Großzügiges Limit: der Massenspeicher nimmt viele PDFs pro Request.
	bodyLimitMB := 512
	if v, err := strconv.Atoi(env("BODY_LIMIT_MB", "")); err == nil && v > 0 {
		bodyLimitMB = v
	}

	app := fiber.New(fiber.Config{
		BodyLimit:    bodyLimitMB * 1024 * 1024,
		ReadTimeout:  10 * time.Minute, // große Massen-Uploads brauchen Zeit
		WriteTimeout: 10 * time.Minute,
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

	// ---------- Öffentliche Auth-Routen ----------
	app.Post("/api/register", register)
	app.Post("/api/login", login)
	app.Post("/api/logout", logout)
	app.Get("/api/me", me)

	// ---------- Öffentlich lesbar (aber KEINE PDFs!) ----------
	app.Get("/api/pieces", getPieces)
	app.Get("/api/pieces/:id", getPiece)
	app.Get("/api/categories", getCategories)
	app.Get("/api/collections", getCollections)
	app.Get("/api/stats", getStats)
	// Öffentlich: Wunsch einreichen (auch ohne Login)
	app.Post("/api/wishes", postWish)

	// ---------- Geschützt: Session-Cookie ODER API-Token ----------
	api := app.Group("/api", requireAuth)
	api.Get("/whoami", whoami)

	api.Get("/pieces/:id/pdf", getPDF)
	api.Post("/pieces", postPiece)
	api.Post("/pieces/bulk", bulkUpdatePieces) // Umsortieren in einem Schwung
	api.Put("/pieces/:id", putPiece)
	api.Delete("/pieces/:id", archivePiece)
	api.Post("/pieces/:id/restore", restorePiece)
	api.Post("/pieces/:id/move", movePiece) // zwischen den Ebenen verschieben

	// Massenspeicher: viele Noten auf einmal, unsortiert
	api.Post("/mass/upload", massUpload)

	api.Get("/archive", getArchive)
	api.Get("/wishes", getWishes)
	api.Post("/wishes/:id/approve", approveWish)
	api.Post("/wishes/:id/reject", rejectWish)

	api.Post("/categories", postCategory)
	api.Delete("/categories/:name", deleteCategory)

	api.Post("/collections", postCollection)
	api.Put("/collections/:id", putCollection)
	api.Delete("/collections/:id", deleteCollection)

	// ---------- Admin ----------
	admin := app.Group("/api/admin", requireAuth, requireAdmin)
	admin.Get("/users", listUsers)
	admin.Post("/users/:id/approve", setUserStatus("approved"))
	admin.Post("/users/:id/reject", setUserStatus("rejected"))
	admin.Post("/users/:id/role", setUserRole)
	admin.Delete("/users/:id", deleteUser)
	admin.Get("/tokens", listTokens)
	admin.Post("/tokens", createToken)
	admin.Delete("/tokens/:id", deleteToken)

	// Frontend (statische Dateien) zuletzt registrieren.
	// CacheDuration -1 => Static setzt KEIN eigenes Cache-Control (unsere
	// no-cache-Middleware greift), damit Deploys sofort sichtbar sind.
	app.Static("/", env("FRONTEND_DIR", "/frontend"), fiber.Static{
		CacheDuration: -1 * time.Second,
	})

	port := env("PORT", "3000")
	log.Printf("Piano Noten läuft auf Port %s (Body-Limit %d MB)", port, bodyLimitMB)
	if err := app.Listen(":" + port); err != nil {
		log.Fatal(err)
	}
}
