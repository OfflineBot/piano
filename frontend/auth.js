/* ===================================================================
 *  Authentifizierung (Frontend)
 *   - Ohne Login darf man browsen, aber KEINE Noten öffnen/laden.
 *   - Login-Dialog wird bei Bedarf geöffnet (Button „Anmelden" oder 🔒).
 *   - Registrieren -> Admin muss freigeben -> dann Login möglich.
 * =================================================================== */

const authEl      = document.getElementById("auth");
const authForm    = document.getElementById("auth-form");
const authUser    = document.getElementById("auth-user");
const authPass    = document.getElementById("auth-pass");
const authMsg     = document.getElementById("auth-msg");
const authSubmit  = document.getElementById("auth-submit");
const authClose   = document.getElementById("auth-close");
const tabLogin    = document.getElementById("tab-login");
const tabRegister = document.getElementById("tab-register");

const loginBtn  = document.getElementById("login-btn");
const userArea  = document.getElementById("user-area");
const userName  = document.getElementById("user-name");
const logoutBtn = document.getElementById("logout-btn");
const adminBtn  = document.getElementById("admin-btn");

const adminModal = document.getElementById("admin-modal");
const adminClose = document.getElementById("admin-close");
const adminUsers = document.getElementById("admin-users");
const adminTabUsers = document.getElementById("admin-tab-users");
const adminTabTokens = document.getElementById("admin-tab-tokens");
const adminTokensPane = document.getElementById("admin-tokens-pane");
const adminTokens = document.getElementById("admin-tokens");
const tokenName = document.getElementById("token-name");
const tokenAdd = document.getElementById("token-add");
const tokenFresh = document.getElementById("token-fresh");

let authMode = "login";

function showMsg(text, kind) {
  authMsg.textContent = text || "";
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

function openAuth() {
  setMode("login");
  authUser.value = "";
  authPass.value = "";
  authEl.hidden = false;
  document.body.style.overflow = "hidden";
  authUser.focus();
}
function closeAuth() {
  authEl.hidden = true;
  document.body.style.overflow = "";
}
window.openAuth = openAuth;

loginBtn.addEventListener("click", openAuth);
authClose.addEventListener("click", closeAuth);
authEl.addEventListener("click", (e) => { if (e.target === authEl) closeAuth(); });
window.addEventListener("keydown", (e) => { if (e.key === "Escape" && !authEl.hidden) closeAuth(); });

/* ---------- Header aktualisieren ---------- */
function setHeader(user) {
  if (user) {
    userArea.hidden = false;
    loginBtn.hidden = true;
    userName.textContent = user.username;
    adminBtn.hidden = user.role !== "admin";
  } else {
    userArea.hidden = true;
    loginBtn.hidden = false;
    adminBtn.hidden = true;
  }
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
    if (!res.ok) { showMsg(data.error || "Fehler", "err"); return; }
    if (authMode === "register") {
      setMode("login");
      showMsg(data.message || "Registriert – warte auf Freigabe.", "ok");
      authPass.value = "";
    } else {
      const user = { username, role: data.role };
      setHeader(user);
      closeAuth();
      if (window.applyAuth) window.applyAuth(user);
    }
  } catch (err) {
    showMsg("Netzwerkfehler", "err");
  } finally {
    authSubmit.disabled = false;
  }
});

logoutBtn.addEventListener("click", async () => {
  try { await fetch("/api/logout", { method: "POST" }); } catch (_) {}
  setHeader(null);
  if (window.applyAuth) window.applyAuth(null);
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
    renderAdminUsers(await res.json());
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

function mkBtn(label, cls, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn " + cls;
  b.textContent = label;
  b.addEventListener("click", onClick);
  return b;
}

function renderAdminUsers(users) {
  adminUsers.innerHTML = "";
  if (!users.length) { adminUsers.innerHTML = "<p class='admin-loading'>Keine Benutzer.</p>"; return; }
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
      acts.append(
        mkBtn("Freigeben", "btn-primary", adminAction(u.id, "approve")),
        mkBtn("Ablehnen", "btn-ghost btn-danger", adminAction(u.id, "reject")),
      );
    } else if (u.status === "approved") {
      acts.append(
        mkBtn(u.role === "admin" ? "Zu User" : "Zu Admin", "btn-ghost", async () => {
          await fetch(`/api/admin/users/${u.id}/role`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ role: u.role === "admin" ? "user" : "admin" }),
          });
          loadAdminUsers();
        }),
        mkBtn("Löschen", "btn-ghost btn-danger", adminAction(u.id, "", "DELETE")),
      );
    } else {
      acts.append(
        mkBtn("Freigeben", "btn-ghost", adminAction(u.id, "approve")),
        mkBtn("Löschen", "btn-ghost btn-danger", adminAction(u.id, "", "DELETE")),
      );
    }
    row.append(info, acts);
    adminUsers.appendChild(row);
  });
}

/* ---------- API-Tokens ---------- */
/* Tokens erlauben automatisierte Uploads ohne Login. Der Klartext ist nur
   genau einmal sichtbar – danach liegt serverseitig nur noch der Hash. */
function setAdminTab(which) {
  const users = which === "users";
  adminTabUsers.classList.toggle("active", users);
  adminTabTokens.classList.toggle("active", !users);
  adminUsers.hidden = !users;
  adminTokensPane.hidden = users;
  if (users) loadAdminUsers(); else loadTokens();
}
adminTabUsers.addEventListener("click", () => setAdminTab("users"));
adminTabTokens.addEventListener("click", () => setAdminTab("tokens"));

async function loadTokens() {
  adminTokens.innerHTML = "<p class='admin-loading'>Lädt…</p>";
  try {
    const res = await fetch("/api/admin/tokens");
    if (!res.ok) throw new Error("HTTP " + res.status);
    renderTokens(await res.json());
  } catch (err) {
    adminTokens.innerHTML = "<p class='auth-msg err'>Konnte Tokens nicht laden.</p>";
  }
}

function renderTokens(tokens) {
  adminTokens.innerHTML = "";
  if (!tokens.length) {
    adminTokens.innerHTML = "<p class='admin-loading'>Noch keine Tokens.</p>";
    return;
  }
  tokens.forEach((t) => {
    const row = document.createElement("div");
    row.className = "admin-row";
    const info = document.createElement("div");
    info.className = "admin-info";
    const name = document.createElement("span");
    name.className = "admin-name";
    name.textContent = t.name;
    const meta = document.createElement("span");
    meta.className = "admin-meta";
    const used = t.last_used_at
      ? "zuletzt genutzt " + timeAgo(t.last_used_at)
      : "noch nie genutzt";
    meta.innerHTML = "<span class='token-prefix'></span> · " + used +
      " · angelegt " + timeAgo(t.created_at);
    meta.querySelector(".token-prefix").textContent = t.prefix + "…";
    info.append(name, meta);

    const acts = document.createElement("div");
    acts.className = "admin-acts";
    acts.appendChild(mkBtn("Widerrufen", "btn-ghost btn-danger", async () => {
      if (!window.confirm("Token „" + t.name + "“ widerrufen? Skripte damit verlieren den Zugang.")) return;
      try {
        const res = await fetch("/api/admin/tokens/" + t.id, { method: "DELETE" });
        if (!res.ok && res.status !== 204) throw new Error("HTTP " + res.status);
        loadTokens();
      } catch (err) { console.error(err); }
    }));
    row.append(info, acts);
    adminTokens.appendChild(row);
  });
}

tokenAdd.addEventListener("click", async () => {
  tokenAdd.disabled = true;
  try {
    const res = await fetch("/api/admin/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: tokenName.value.trim() }),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    tokenFresh.innerHTML = "";
    const head = document.createElement("strong");
    head.textContent = "Neues Token „" + data.name + "“";
    const val = document.createElement("div");
    val.className = "token-value";
    val.textContent = data.token;
    const note = document.createElement("p");
    note.className = "token-note";
    note.textContent = data.hint || "Wird nur einmal angezeigt.";
    const copy = mkBtn("Kopieren", "btn-ghost", async () => {
      try {
        await navigator.clipboard.writeText(data.token);
        copy.textContent = "Kopiert ✓";
      } catch (_) { copy.textContent = "Bitte manuell markieren"; }
    });
    tokenFresh.append(head, val, note, copy);
    tokenFresh.hidden = false;
    tokenName.value = "";
    loadTokens();
  } catch (err) {
    console.error(err);
  } finally {
    tokenAdd.disabled = false;
  }
});

function openAdmin() {
  adminModal.hidden = false;
  document.body.style.overflow = "hidden";
  tokenFresh.hidden = true;
  setAdminTab("users");
}
function closeAdmin() {
  adminModal.hidden = true;
  document.body.style.overflow = "";
}
adminBtn.addEventListener("click", openAdmin);
adminClose.addEventListener("click", closeAdmin);
adminModal.addEventListener("click", (e) => { if (e.target === adminModal) closeAdmin(); });
window.addEventListener("keydown", (e) => { if (e.key === "Escape" && !adminModal.hidden) closeAdmin(); });

/* ---------- Beim Laden: bin ich angemeldet? ---------- */
async function checkAuth() {
  let user = null;
  try {
    const res = await fetch("/api/me");
    if (res.ok) user = await res.json();
  } catch (_) {}
  setHeader(user);
  if (window.applyAuth) window.applyAuth(user);
}
checkAuth();
