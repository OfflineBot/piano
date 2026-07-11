/* ===================================================================
 *  Authentifizierung (Frontend-Gate)
 *  - Ohne Login ist die App komplett ausgeblendet.
 *  - Registrierung ist möglich, aber ein Admin muss freigeben.
 *  - Admins bekommen ein Dashboard zum Freigeben/Ablehnen.
 * =================================================================== */

const authEl      = document.getElementById("auth");
const authForm    = document.getElementById("auth-form");
const authUser    = document.getElementById("auth-user");
const authPass    = document.getElementById("auth-pass");
const authMsg     = document.getElementById("auth-msg");
const authSubmit  = document.getElementById("auth-submit");
const tabLogin    = document.getElementById("tab-login");
const tabRegister = document.getElementById("tab-register");

const userArea = document.getElementById("user-area");
const userName = document.getElementById("user-name");
const logoutBtn = document.getElementById("logout-btn");
const adminBtn  = document.getElementById("admin-btn");

const adminModal = document.getElementById("admin-modal");
const adminClose = document.getElementById("admin-close");
const adminUsers = document.getElementById("admin-users");

let authMode = "login"; // "login" | "register"

function showMsg(text, kind) {
  authMsg.textContent = text;
  authMsg.className = "auth-msg" + (kind ? " " + kind : "");
  authMsg.hidden = !text;
}

function setMode(mode) {
  authMode = mode;
  const login = mode === "login";
  tabLogin.classList.toggle("active", login);
  tabRegister.classList.toggle("active", !login);
  authSubmit.textContent = login ? "Anmelden" : "Registrieren";
  authPass.autocomplete = login ? "current-password" : "new-password";
  showMsg("", "");
}

tabLogin.addEventListener("click", () => setMode("login"));
tabRegister.addEventListener("click", () => setMode("register"));

/* ---------- App sichtbar/versteckt ---------- */
function enterApp(user) {
  authEl.hidden = true;
  document.body.classList.remove("gated");
  userName.textContent = user.username;
  adminBtn.hidden = user.role !== "admin";
  userArea.hidden = false;
  window.startApp();
}

function showLogin() {
  document.body.classList.add("gated");
  userArea.hidden = true;
  authEl.hidden = false;
  authUser.focus();
}

/* ---------- Login / Registrieren ---------- */
authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const username = authUser.value.trim();
  const password = authPass.value;
  if (!username || !password) return;
  authSubmit.disabled = true;
  try {
    const path = authMode === "login" ? "/api/login" : "/api/register";
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showMsg(data.error || "Fehler", "err");
      return;
    }
    if (authMode === "register") {
      setMode("login");
      showMsg(data.message || "Registriert – warte auf Freigabe.", "ok");
      authPass.value = "";
    } else {
      enterApp({ username, role: data.role });
    }
  } catch (err) {
    showMsg("Netzwerkfehler", "err");
  } finally {
    authSubmit.disabled = false;
  }
});

logoutBtn.addEventListener("click", async () => {
  try { await fetch("/api/logout", { method: "POST" }); } catch (_) {}
  location.reload();
});

/* ---------- Admin-Dashboard ---------- */
function timeAgo(iso) {
  const d = new Date(iso);
  return isNaN(d) ? "" : d.toLocaleDateString("de-DE");
}

async function loadAdminUsers() {
  adminUsers.innerHTML = "<p class='admin-loading'>Lädt…</p>";
  try {
    const res = await fetch("/api/admin/users");
    if (!res.ok) throw new Error("HTTP " + res.status);
    const users = await res.json();
    renderAdminUsers(users);
  } catch (err) {
    adminUsers.innerHTML = "<p class='auth-msg err'>Konnte Benutzer nicht laden.</p>";
  }
}

function adminAction(id, action, method) {
  return async () => {
    try {
      const res = await fetch(`/api/admin/users/${id}/${action}`, { method: method || "POST" });
      if (!res.ok && res.status !== 204) throw new Error("HTTP " + res.status);
      await loadAdminUsers();
    } catch (err) { console.error(err); }
  };
}

function renderAdminUsers(users) {
  adminUsers.innerHTML = "";
  if (!users.length) {
    adminUsers.innerHTML = "<p class='admin-loading'>Keine Benutzer.</p>";
    return;
  }
  users.forEach((u) => {
    const row = document.createElement("div");
    row.className = "admin-row";

    const info = document.createElement("div");
    info.className = "admin-info";
    const name = document.createElement("span");
    name.className = "admin-name";
    name.textContent = u.username;
    const meta = document.createElement("span");
    meta.className = "admin-meta";
    meta.innerHTML =
      `<span class="admin-status admin-${u.status}">${u.status}</span>` +
      (u.role === "admin" ? ` · <span class="admin-role">admin</span>` : "") +
      ` · ${timeAgo(u.created_at)}`;
    info.append(name, meta);

    const acts = document.createElement("div");
    acts.className = "admin-acts";

    if (u.status === "pending") {
      const ok = mkBtn("Freigeben", "btn-primary", adminAction(u.id, "approve"));
      const no = mkBtn("Ablehnen", "btn-ghost btn-danger", adminAction(u.id, "reject"));
      acts.append(ok, no);
    } else if (u.status === "approved") {
      const roleBtn = mkBtn(
        u.role === "admin" ? "Zu User" : "Zu Admin", "btn-ghost",
        async () => {
          await fetch(`/api/admin/users/${u.id}/role`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ role: u.role === "admin" ? "user" : "admin" }),
          });
          loadAdminUsers();
        });
      const del = mkBtn("Löschen", "btn-ghost btn-danger", adminAction(u.id, "", "DELETE"));
      acts.append(roleBtn, del);
    } else {
      const ok = mkBtn("Freigeben", "btn-ghost", adminAction(u.id, "approve"));
      const del = mkBtn("Löschen", "btn-ghost btn-danger", adminAction(u.id, "", "DELETE"));
      acts.append(ok, del);
    }

    row.append(info, acts);
    adminUsers.appendChild(row);
  });
}

function mkBtn(label, cls, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn " + cls;
  b.textContent = label;
  b.addEventListener("click", onClick);
  return b;
}

function openAdmin() {
  adminModal.hidden = false;
  document.body.style.overflow = "hidden";
  loadAdminUsers();
}
function closeAdmin() {
  adminModal.hidden = true;
  document.body.style.overflow = "";
}
adminBtn.addEventListener("click", openAdmin);
adminClose.addEventListener("click", closeAdmin);
adminModal.addEventListener("click", (e) => { if (e.target === adminModal) closeAdmin(); });
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !adminModal.hidden) closeAdmin();
});

/* ---------- Beim Laden: bin ich angemeldet? ---------- */
async function checkAuth() {
  try {
    const res = await fetch("/api/me");
    if (res.ok) {
      enterApp(await res.json());
      return;
    }
  } catch (_) {}
  showLogin();
}
checkAuth();
