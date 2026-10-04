package main

// Entry point: register the routes and serve the frontend.
//
// Access model:
//   - Publicly readable: overview, metadata, categories, counts.
//   - The sheets themselves (view PDF / download / Piano Mode) only when
//     signed in.
//   - Writing: signed in via session cookie OR via an API token
//     (Authorization: Bearer …) - the latter is meant for automation.
//
// The full guide for automated uploads sits - visible only in the HTML
// source - in frontend/index.html (#ai-upload-guide).

import (
	"log"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
)

func main() {
	if err := initDB(); err != nil {
		log.Fatal("startup failed: ", err)
	}
	defer pool.Close()

	// Generous limit: bulk storage takes many PDFs per request.
	bodyLimitMB := 512
	if v, err := strconv.Atoi(env("BODY_LIMIT_MB", "")); err == nil && v > 0 {
		bodyLimitMB = v
	}

	app := fiber.New(fiber.Config{
		BodyLimit:    bodyLimitMB * 1024 * 1024,
		ReadTimeout:  10 * time.Minute, // large bulk uploads need time
		WriteTimeout: 10 * time.Minute,
	})

	// No caching for HTML/JS/CSS -> updates show up right after a deploy
	app.Use(func(c *fiber.Ctx) error {
		p := c.Path()
		if p == "/" || strings.HasSuffix(p, ".html") ||
			strings.HasSuffix(p, ".js") || strings.HasSuffix(p, ".css") {
			c.Set("Cache-Control", "no-cache, no-store, must-revalidate")
		}
		return c.Next()
	})

	// ---------- Public auth routes ----------
	app.Post("/api/register", register)
	app.Post("/api/login", login)
	app.Post("/api/logout", logout)
	app.Get("/api/me", me)

	// ---------- Publicly readable (but NOT the PDFs!) ----------
	app.Get("/api/pieces", getPieces)
	app.Get("/api/pieces/:id", getPiece)
	app.Get("/api/categories", getCategories)
	app.Get("/api/stats", getStats)

	// ---------- Protected: session cookie OR API token ----------
	api := app.Group("/api", requireAuth)
	api.Get("/whoami", whoami)

	api.Get("/pieces/:id/pdf", getPDF)
	api.Post("/pieces", postPiece)
	api.Post("/pieces/bulk", bulkUpdatePieces) // re-sort in one go
	api.Put("/pieces/:id", putPiece)
	api.Delete("/pieces/:id", archivePiece)
	api.Post("/pieces/:id/restore", restorePiece)
	api.Post("/pieces/:id/move", movePiece) // switch tier, either direction

	// Bulk storage: many sheets at once, unsorted
	api.Post("/mass/upload", massUpload)

	api.Get("/archive", getArchive)

	api.Post("/categories", postCategory)
	api.Delete("/categories/:name", deleteCategory)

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

	// Frontend (static files) registered last.
	// CacheDuration -1 => Static sets NO Cache-Control of its own (our
	// no-cache middleware applies), so deploys are visible immediately.
	app.Static("/", env("FRONTEND_DIR", "/frontend"), fiber.Static{
		CacheDuration: -1 * time.Second,
	})

	port := env("PORT", "3000")
	log.Printf("Piano Sheets running on port %s (body limit %d MB)", port, bodyLimitMB)
	if err := app.Listen(":" + port); err != nil {
		log.Fatal(err)
	}
}
