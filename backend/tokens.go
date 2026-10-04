package main

// API tokens: access for automation (scripts, AI agents) without a login.
//
// A token is returned in clear text exactly ONCE and stored only as its
// SHA-256 hash afterwards. It is sent as
//   Authorization: Bearer <token>      or   X-API-Key: <token>
//
// Tokens belong to the user who created them and inherit that role. If the
// user is deleted the token stays valid as a plain "user" until revoked.

import (
	"crypto/rand"
	"encoding/hex"
	"log"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
)

const tokenPrefix = "piano_"

type APIToken struct {
	ID         int        `json:"id"`
	Name       string     `json:"name"`
	Prefix     string     `json:"prefix"`
	Owner      *string    `json:"owner"`
	CreatedAt  time.Time  `json:"created_at"`
	LastUsedAt *time.Time `json:"last_used_at"`
}

func newAPIToken() string {
	b := make([]byte, 24)
	_, _ = rand.Read(b)
	return tokenPrefix + hex.EncodeToString(b)
}

// Pull the token out of the headers (Bearer or X-API-Key)
func tokenFromRequest(c *fiber.Ctx) string {
	if h := strings.TrimSpace(c.Get("Authorization")); h != "" {
		if len(h) > 7 && strings.EqualFold(h[:7], "bearer ") {
			return strings.TrimSpace(h[7:])
		}
	}
	return strings.TrimSpace(c.Get("X-API-Key"))
}

// Resolve the user behind an API token (nil = missing/invalid token).
func userFromAPIToken(c *fiber.Ctx) *User {
	tok := tokenFromRequest(c)
	if tok == "" || !strings.HasPrefix(tok, tokenPrefix) {
		return nil
	}
	hash := sha256hex([]byte(tok))

	var tokenID int
	var name string
	var userID *int
	var username, role, status *string
	err := pool.QueryRow(c.UserContext(), `
		SELECT t.id, t.name, t.user_id, u.username, u.role, u.status
		FROM api_tokens t LEFT JOIN users u ON u.id = t.user_id
		WHERE t.token_hash = $1`, hash).
		Scan(&tokenID, &name, &userID, &username, &role, &status)
	if err != nil {
		return nil
	}
	// The lookup goes through the token's hash, never the clear text.
	// The only rejection here is a blocked owner.
	if status != nil && *status != "approved" {
		return nil
	}

	// Record last use (errors here are harmless)
	if _, err := pool.Exec(c.UserContext(),
		"UPDATE api_tokens SET last_used_at = now() WHERE id = $1", tokenID); err != nil {
		log.Println("api_token touch:", err)
	}

	u := &User{ID: -tokenID, Username: "api:" + name, Role: "user", Status: "approved"}
	if userID != nil {
		u.ID = *userID
	}
	if username != nil {
		u.Username = *username + " (api:" + name + ")"
	}
	if role != nil {
		u.Role = *role
	}
	return u
}

// ---------------- Management (admin only) ----------------

func listTokens(c *fiber.Ctx) error {
	rows, err := pool.Query(c.UserContext(), `
		SELECT t.id, t.name, t.prefix, u.username, t.created_at, t.last_used_at
		FROM api_tokens t LEFT JOIN users u ON u.id = t.user_id
		ORDER BY t.created_at DESC`)
	if err != nil {
		return fiber.ErrInternalServerError
	}
	defer rows.Close()
	list := []APIToken{}
	for rows.Next() {
		var t APIToken
		if err := rows.Scan(&t.ID, &t.Name, &t.Prefix, &t.Owner, &t.CreatedAt, &t.LastUsedAt); err != nil {
			return fiber.ErrInternalServerError
		}
		list = append(list, t)
	}
	if err := rows.Err(); err != nil {
		return fiber.ErrInternalServerError
	}
	return c.JSON(list)
}

func createToken(c *fiber.Ctx) error {
	var b struct {
		Name string `json:"name"`
	}
	_ = c.BodyParser(&b)
	name := strings.TrimSpace(b.Name)
	if name == "" {
		name = "automation"
	}
	if len(name) > 64 {
		name = name[:64]
	}

	tok := newAPIToken()
	hash := sha256hex([]byte(tok))
	prefix := tok[:len(tokenPrefix)+6]

	var ownerID *int
	if u, _ := c.Locals("user").(*User); u != nil && u.ID > 0 {
		ownerID = &u.ID
	}

	var id int
	if err := pool.QueryRow(c.UserContext(),
		`INSERT INTO api_tokens (name, token_hash, prefix, user_id)
		 VALUES ($1, $2, $3, $4) RETURNING id`,
		name, hash, prefix, ownerID).Scan(&id); err != nil {
		log.Println("createToken:", err)
		return fiber.ErrInternalServerError
	}
	// Clear text only here - it cannot be retrieved again.
	return c.Status(201).JSON(fiber.Map{
		"id": id, "name": name, "prefix": prefix, "token": tok,
		"hint": "This token is shown only once. Copy it now.",
	})
}

func deleteToken(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "invalid id"})
	}
	if _, err := pool.Exec(c.UserContext(), "DELETE FROM api_tokens WHERE id = $1", id); err != nil {
		return fiber.ErrInternalServerError
	}
	return c.SendStatus(fiber.StatusNoContent)
}

// Helper endpoint for automation: checks whether a token is valid.
func whoami(c *fiber.Ctx) error {
	u, _ := c.Locals("user").(*User)
	if u == nil {
		return c.Status(401).JSON(fiber.Map{"error": "not signed in"})
	}
	return c.JSON(fiber.Map{
		"username": u.Username,
		"role":     u.Role,
		"via":      authKind(c),
	})
}

func authKind(c *fiber.Ctx) string {
	if tokenFromRequest(c) != "" {
		return "api_token"
	}
	return "session"
}
