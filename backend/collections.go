package main

// Sammlungen: lose Gruppen für den Massenspeicher ("Collections").
// Beim Massen-Upload gibt man einen Sammlungsnamen an; existiert er nicht,
// wird er angelegt. Sammlungen sortieren nichts – sie bündeln nur, was
// zusammen hochgeladen wurde, damit man es später gemeinsam umsortieren kann.

import (
	"context"
	"log"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
)

type Collection struct {
	ID          int       `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	Pieces      int       `json:"pieces"`
	WithPDF     int       `json:"pieces_with_pdf"`
	Bytes       int64     `json:"bytes"`
	CreatedAt   time.Time `json:"created_at"`
}

// Sammlung nach Name finden oder anlegen. Leerer Name => nil (keine Sammlung).
func resolveCollection(ctx context.Context, name string) (*int, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, nil
	}
	var id int
	err := pool.QueryRow(ctx,
		`INSERT INTO collections (name) VALUES ($1)
		 ON CONFLICT (name) DO UPDATE SET name = collections.name
		 RETURNING id`, name).Scan(&id)
	if err != nil {
		return nil, err
	}
	return &id, nil
}

func getCollections(c *fiber.Ctx) error {
	rows, err := pool.Query(c.UserContext(), `
		SELECT co.id, co.name, co.description,
		       count(p.id),
		       count(p.id) FILTER (WHERE p.pdf_data IS NOT NULL),
		       coalesce(sum(p.pdf_size), 0),
		       co.created_at
		FROM collections co
		LEFT JOIN pieces p ON p.collection_id = co.id AND NOT p.archived AND NOT p.wish
		GROUP BY co.id
		ORDER BY co.name`)
	if err != nil {
		log.Println("getCollections:", err)
		return fiber.ErrInternalServerError
	}
	defer rows.Close()
	list := []Collection{}
	for rows.Next() {
		var co Collection
		if err := rows.Scan(&co.ID, &co.Name, &co.Description,
			&co.Pieces, &co.WithPDF, &co.Bytes, &co.CreatedAt); err != nil {
			log.Println("getCollections scan:", err)
			return fiber.ErrInternalServerError
		}
		list = append(list, co)
	}
	if err := rows.Err(); err != nil {
		return fiber.ErrInternalServerError
	}
	return c.JSON(list)
}

func postCollection(c *fiber.Ctx) error {
	var b struct {
		Name        string `json:"name"`
		Description string `json:"description"`
	}
	if err := c.BodyParser(&b); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "ungültige Anfrage"})
	}
	name := strings.TrimSpace(b.Name)
	if name == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Name fehlt"})
	}
	var id int
	if err := pool.QueryRow(c.UserContext(),
		`INSERT INTO collections (name, description) VALUES ($1, $2)
		 ON CONFLICT (name) DO UPDATE SET description =
		   CASE WHEN EXCLUDED.description <> '' THEN EXCLUDED.description
		        ELSE collections.description END
		 RETURNING id`, name, strings.TrimSpace(b.Description)).Scan(&id); err != nil {
		log.Println("postCollection:", err)
		return fiber.ErrInternalServerError
	}
	return c.Status(201).JSON(fiber.Map{
		"id": id, "name": name, "description": strings.TrimSpace(b.Description),
	})
}

func putCollection(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "ungültige ID"})
	}
	var b struct {
		Name        *string `json:"name"`
		Description *string `json:"description"`
	}
	if err := c.BodyParser(&b); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "ungültige Anfrage"})
	}
	sets := []string{}
	args := []any{}
	if b.Name != nil {
		n := strings.TrimSpace(*b.Name)
		if n == "" {
			return c.Status(400).JSON(fiber.Map{"error": "Name darf nicht leer sein"})
		}
		args = append(args, n)
		sets = append(sets, "name = $"+strconv.Itoa(len(args)))
	}
	if b.Description != nil {
		args = append(args, strings.TrimSpace(*b.Description))
		sets = append(sets, "description = $"+strconv.Itoa(len(args)))
	}
	if len(sets) == 0 {
		return c.Status(400).JSON(fiber.Map{"error": "keine Änderung angegeben"})
	}
	args = append(args, id)
	if _, err := pool.Exec(c.UserContext(),
		"UPDATE collections SET "+strings.Join(sets, ", ")+
			" WHERE id = $"+strconv.Itoa(len(args)), args...); err != nil {
		return c.Status(409).JSON(fiber.Map{"error": "Name bereits vergeben"})
	}
	return c.SendStatus(fiber.StatusNoContent)
}

// Sammlung entfernen. Die Stücke bleiben erhalten (collection_id wird NULL) –
// es geht nie etwas verloren.
func deleteCollection(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "ungültige ID"})
	}
	if _, err := pool.Exec(c.UserContext(), "DELETE FROM collections WHERE id = $1", id); err != nil {
		return fiber.ErrInternalServerError
	}
	return c.SendStatus(fiber.StatusNoContent)
}
