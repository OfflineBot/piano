package main

// Authentication: registration (with admin approval), login/logout, session
// cookies, plus the middleware and the admin endpoints.

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"log"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
	"golang.org/x/crypto/bcrypt"
)

type User struct {
	ID        int       `json:"id"`
	Username  string    `json:"username"`
	Role      string    `json:"role"`   // "admin" | "user"
	Status    string    `json:"status"` // "pending" | "approved" | "rejected"
	CreatedAt time.Time `json:"created_at"`
}

const sessionCookie = "session"
const sessionTTL = 30 * 24 * time.Hour

func newToken() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func setSession(c *fiber.Ctx, token string, exp time.Time) {
	c.Cookie(&fiber.Cookie{
		Name: sessionCookie, Value: token, Path: "/",
		HTTPOnly: true, SameSite: "Lax", Expires: exp,
	})
}

func clearSession(c *fiber.Ctx) {
	c.Cookie(&fiber.Cookie{
		Name: sessionCookie, Value: "", Path: "/",
		HTTPOnly: true, SameSite: "Lax", Expires: time.Now().Add(-time.Hour),
	})
}

// Creates the tables and makes sure an admin exists.
func initAuth(ctx context.Context) error {
	if _, err := pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS users (
		id            SERIAL PRIMARY KEY,
		username      TEXT UNIQUE NOT NULL,
		password_hash TEXT NOT NULL,
		role          TEXT NOT NULL DEFAULT 'user',
		status        TEXT NOT NULL DEFAULT 'pending',
		created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
	);`); err != nil {
		return err
	}
	if _, err := pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS sessions (
		token      TEXT PRIMARY KEY,
		user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
		expires_at TIMESTAMPTZ NOT NULL
	);`); err != nil {
		return err
	}

	// Create the first admin unless one exists already
	adminUser := env("ADMIN_USERNAME", "admin")
	var n int
	if err := pool.QueryRow(ctx, "SELECT COUNT(*) FROM users WHERE role='admin'").Scan(&n); err != nil {
		return err
	}
	if n == 0 {
		pass := env("ADMIN_PASSWORD", "admin")
		hash, err := bcrypt.GenerateFromPassword([]byte(pass), bcrypt.DefaultCost)
		if err != nil {
			return err
		}
		if _, err := pool.Exec(ctx,
			`INSERT INTO users (username, password_hash, role, status)
			 VALUES ($1, $2, 'admin', 'approved')
			 ON CONFLICT (username) DO NOTHING`, adminUser, string(hash)); err != nil {
			return err
		}
		log.Printf("Created admin user %q - please set ADMIN_PASSWORD!", adminUser)
	} else if p := os.Getenv("ADMIN_PASSWORD"); p != "" {
		// If ADMIN_PASSWORD is set, sync the admin's password with it.
		hash, err := bcrypt.GenerateFromPassword([]byte(p), bcrypt.DefaultCost)
		if err != nil {
			return err
		}
		if _, err := pool.Exec(ctx,
			`UPDATE users SET password_hash=$1 WHERE username=$2 AND role='admin'`,
			string(hash), adminUser); err != nil {
			return err
		}
	}
	return nil
}

// Resolve the current user from the session cookie (nil = not signed in)
func userFromSession(c *fiber.Ctx) *User {
	tok := c.Cookies(sessionCookie)
	if tok == "" {
		return nil
	}
	var u User
	err := pool.QueryRow(c.UserContext(),
		`SELECT u.id, u.username, u.role, u.status, u.created_at
		 FROM sessions s JOIN users u ON u.id = s.user_id
		 WHERE s.token = $1 AND s.expires_at > now()`, tok).
		Scan(&u.ID, &u.Username, &u.Role, &u.Status, &u.CreatedAt)
	if err != nil || u.Status != "approved" {
		return nil
	}
	return &u
}

// Accepts a session cookie (browser) OR an API token
// (Authorization: Bearer … / X-API-Key …) - see tokens.go.
func requireAuth(c *fiber.Ctx) error {
	u := userFromSession(c)
	if u == nil {
		u = userFromAPIToken(c)
	}
	if u == nil {
		return c.Status(fiber.StatusUnauthorized).JSON(fiber.Map{
			"error": "not signed in - needs a session cookie or an API token (Authorization: Bearer …)",
		})
	}
	c.Locals("user", u)
	return c.Next()
}

func requireAdmin(c *fiber.Ctx) error {
	u, _ := c.Locals("user").(*User)
	if u == nil || u.Role != "admin" {
		return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"error": "admins only"})
	}
	return c.Next()
}

// ---------------- Handlers ----------------
func register(c *fiber.Ctx) error {
	var b struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := c.BodyParser(&b); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "invalid request"})
	}
	u := strings.TrimSpace(b.Username)
	if len(u) < 3 {
		return c.Status(400).JSON(fiber.Map{"error": "username too short (min. 3 characters)"})
	}
	if len(b.Password) < 4 {
		return c.Status(400).JSON(fiber.Map{"error": "password too short (min. 4 characters)"})
	}

	var exists int
	_ = pool.QueryRow(c.UserContext(), "SELECT 1 FROM users WHERE username=$1", u).Scan(&exists)
	if exists == 1 {
		return c.Status(409).JSON(fiber.Map{"error": "username already taken"})
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(b.Password), bcrypt.DefaultCost)
	if err != nil {
		return fiber.ErrInternalServerError
	}
	if _, err := pool.Exec(c.UserContext(),
		`INSERT INTO users (username, password_hash, status) VALUES ($1, $2, 'pending')`,
		u, string(hash)); err != nil {
		return fiber.ErrInternalServerError
	}
	return c.Status(201).JSON(fiber.Map{"message": "registered - waiting for the admin to approve the account"})
}

func login(c *fiber.Ctx) error {
	var b struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := c.BodyParser(&b); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "invalid request"})
	}
	var id int
	var hash, role, status string
	err := pool.QueryRow(c.UserContext(),
		`SELECT id, password_hash, role, status FROM users WHERE username=$1`,
		strings.TrimSpace(b.Username)).Scan(&id, &hash, &role, &status)
	if err != nil {
		return c.Status(401).JSON(fiber.Map{"error": "wrong credentials"})
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(b.Password)) != nil {
		return c.Status(401).JSON(fiber.Map{"error": "wrong credentials"})
	}
	if status != "approved" {
		if status == "pending" {
			return c.Status(403).JSON(fiber.Map{"error": "account not approved by the admin yet"})
		}
		return c.Status(403).JSON(fiber.Map{"error": "account is blocked"})
	}

	token := newToken()
	exp := time.Now().Add(sessionTTL)
	if _, err := pool.Exec(c.UserContext(),
		`INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, $3)`,
		token, id, exp); err != nil {
		return fiber.ErrInternalServerError
	}
	setSession(c, token, exp)
	return c.JSON(fiber.Map{"username": strings.TrimSpace(b.Username), "role": role})
}

func logout(c *fiber.Ctx) error {
	if tok := c.Cookies(sessionCookie); tok != "" {
		_, _ = pool.Exec(c.UserContext(), "DELETE FROM sessions WHERE token=$1", tok)
	}
	clearSession(c)
	return c.SendStatus(fiber.StatusNoContent)
}

func me(c *fiber.Ctx) error {
	u := userFromSession(c)
	if u == nil {
		u = userFromAPIToken(c)
	}
	if u == nil {
		return c.Status(fiber.StatusUnauthorized).JSON(fiber.Map{"error": "not signed in"})
	}
	return c.JSON(u)
}

// ---------------- Admin ----------------
func listUsers(c *fiber.Ctx) error {
	rows, err := pool.Query(c.UserContext(),
		`SELECT id, username, role, status, created_at FROM users ORDER BY
		 (status='pending') DESC, created_at DESC`)
	if err != nil {
		return fiber.ErrInternalServerError
	}
	defer rows.Close()
	list := []User{}
	for rows.Next() {
		var u User
		if err := rows.Scan(&u.ID, &u.Username, &u.Role, &u.Status, &u.CreatedAt); err != nil {
			return fiber.ErrInternalServerError
		}
		list = append(list, u)
	}
	return c.JSON(list)
}

func setUserStatus(status string) fiber.Handler {
	return func(c *fiber.Ctx) error {
		id, err := strconv.Atoi(c.Params("id"))
		if err != nil {
			return c.Status(400).JSON(fiber.Map{"error": "invalid id"})
		}
		if _, err := pool.Exec(c.UserContext(), "UPDATE users SET status=$1 WHERE id=$2", status, id); err != nil {
			return fiber.ErrInternalServerError
		}
		if status != "approved" {
			// sign out rejected/blocked users right away
			_, _ = pool.Exec(c.UserContext(), "DELETE FROM sessions WHERE user_id=$1", id)
		}
		return c.SendStatus(fiber.StatusNoContent)
	}
}

func setUserRole(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "invalid id"})
	}
	var b struct {
		Role string `json:"role"`
	}
	if err := c.BodyParser(&b); err != nil || (b.Role != "admin" && b.Role != "user") {
		return c.Status(400).JSON(fiber.Map{"error": "role must be admin or user"})
	}
	if _, err := pool.Exec(c.UserContext(), "UPDATE users SET role=$1 WHERE id=$2", b.Role, id); err != nil {
		return fiber.ErrInternalServerError
	}
	return c.SendStatus(fiber.StatusNoContent)
}

func deleteUser(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "invalid id"})
	}
	if cur, _ := c.Locals("user").(*User); cur != nil && cur.ID == id {
		return c.Status(400).JSON(fiber.Map{"error": "you cannot delete yourself"})
	}
	if _, err := pool.Exec(c.UserContext(), "DELETE FROM users WHERE id=$1", id); err != nil {
		return fiber.ErrInternalServerError
	}
	return c.SendStatus(fiber.StatusNoContent)
}
