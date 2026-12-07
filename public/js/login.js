// Login page: sign in, create an account, reset a password, and finish email links
// (confirm account / reset password). Sessions are httpOnly cookies set by the server.
import { api } from "./services/api.js";

const $ = s => document.querySelector(s);
let mode = "signin"; // signin | signup | forgot | reset

const MODES = {
  signin: {
    title: "Sign in", submit: "Sign in", email: true, password: true, forgot: true, hint: false, autocomplete: "current-password",
    lede: "Your products are saved to your account, so you can pick up where you left off on any computer.",
    switchText: "New here?", switchTo: "signup", switchLabel: "Create an account"
  },
  signup: {
    title: "Create an account", submit: "Create account", email: true, password: true, forgot: false, hint: true, autocomplete: "new-password",
    lede: "It's free. Everything you design is saved to your account automatically.",
    switchText: "Already have an account?", switchTo: "signin", switchLabel: "Sign in"
  },
  forgot: {
    title: "Reset your password", submit: "Send reset link", email: true, password: false, forgot: false, hint: false,
    lede: "Enter the email you signed up with and we'll send you a link to choose a new password.",
    switchText: "Remembered it?", switchTo: "signin", switchLabel: "Back to sign in"
  },
  reset: {
    title: "Choose a new password", submit: "Save new password", email: false, password: true, forgot: false, hint: true, autocomplete: "new-password",
    lede: "Pick a new password for your account. You'll stay signed in afterward.", label: "New password"
  }
};

function setStatus(text, ok = false) {
  const s = $("#loginStatus");
  s.textContent = text || "";
  s.classList.toggle("ok", ok);
}

function setMode(next, { keepStatus = false } = {}) {
  mode = next;
  const m = MODES[next];
  $("#loginTitle").textContent = m.title;
  $("#loginLede").textContent = m.lede;
  $("#loginSubmit").textContent = m.submit;
  $("#emailField").hidden = !m.email;
  $("#passwordField").hidden = !m.password;
  $("#forgotLink").hidden = !m.forgot;
  $("#passwordHint").hidden = !m.hint;
  $("#passwordLabel").textContent = m.label || "Password";
  if (m.autocomplete) $("#password").autocomplete = m.autocomplete;
  $("#switchRow").hidden = !m.switchTo;
  if (m.switchTo) { $("#switchText").textContent = m.switchText; $("#switchMode").textContent = m.switchLabel; }
  document.title = `${m.title} · ImageIT3D`;
  if (!keepStatus) setStatus("");
  (m.email ? $("#email") : $("#password")).focus();
}

const goToApp = () => location.replace("/");

async function submit(e) {
  e.preventDefault();
  const email = $("#email").value.trim(), password = $("#password").value, btn = $("#loginSubmit");
  if (MODES[mode].email && !email) return setStatus("Enter your email address.");
  if (MODES[mode].password && !password) return setStatus("Enter your password.");
  btn.disabled = true;
  setStatus({ signin: "Signing in…", signup: "Creating your account…", forgot: "Sending…", reset: "Saving…" }[mode], true);
  try {
    if (mode === "signin") {
      await api("/api/auth/signin", { method: "POST", body: { email, password } });
      return goToApp();
    }
    if (mode === "signup") {
      const r = await api("/api/auth/signup", { method: "POST", body: { email, password } });
      if (r.user) return goToApp();
      $("#password").value = "";
      setMode("signin");
      $("#email").value = email;
      return setStatus(r.message, true); // email confirmation required
    }
    if (mode === "forgot") {
      const r = await api("/api/auth/forgot", { method: "POST", body: { email } });
      setMode("signin");
      $("#email").value = email;
      return setStatus(r.message, true);
    }
    if (mode === "reset") {
      await api("/api/auth/password", { method: "POST", body: { password } });
      setStatus("Password changed. Opening the app…", true);
      return setTimeout(goToApp, 700);
    }
  } catch (err) {
    setStatus(err.message);
  } finally {
    btn.disabled = false;
  }
}

// Supabase email links put the result in the address after "#".
async function handleEmailLink() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (!h.size) return false;
  history.replaceState(null, "", location.pathname);
  const err = h.get("error_description");
  if (err) { setStatus(err.replace(/\+/g, " ") + ". Ask for a new email and try again."); return false; }
  const accessToken = h.get("access_token"), refreshToken = h.get("refresh_token");
  if (!accessToken || !refreshToken) return false;
  try {
    await api("/api/auth/session", { method: "POST", body: { accessToken, refreshToken, expiresIn: Number(h.get("expires_in")) || 3600 } });
  } catch (e) { setStatus(e.message); return false; }
  if (h.get("type") === "recovery") { setMode("reset"); return true; }
  goToApp(); // confirmed a new account: straight into the app
  return true;
}

// One-time "printing" of the vase on the left, layer by layer.
function drawPrinting() {
  const g = document.querySelector(".printing .layers");
  if (!g) return;
  const layers = [];
  for (let y = 196; y >= 34; y -= 6) {
    const r = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    r.setAttribute("x", 40); r.setAttribute("y", y); r.setAttribute("width", 160); r.setAttribute("height", 5);
    g.append(r); layers.push(r);
  }
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  layers.forEach(r => { r.style.opacity = 0; });
  layers.forEach((r, i) => setTimeout(() => { r.style.transition = "opacity .25s"; r.style.opacity = 1; }, 300 + i * 70));
}

async function init() {
  drawPrinting();
  $("#loginForm").addEventListener("submit", submit);
  $("#switchMode").addEventListener("click", () => setMode(MODES[mode].switchTo));
  $("#forgotLink").addEventListener("click", () => setMode("forgot"));
  $("#showPassword").addEventListener("click", () => {
    const show = $("#password").type === "password";
    $("#password").type = show ? "text" : "password";
    $("#showPassword").textContent = show ? "Hide" : "Show";
    $("#showPassword").setAttribute("aria-pressed", String(show));
  });

  let me = { enabled: false, user: null };
  try { me = await api("/api/auth/me"); } catch { /* server unreachable: show the form anyway */ }
  if (!me.enabled) { $("#loginForm").hidden = true; $("#noAccounts").hidden = false; return; }

  if (await handleEmailLink()) return;
  if (me.user) return goToApp();

  const q = new URLSearchParams(location.search);
  if (q.get("signup") === "1") setMode("signup", { keepStatus: true });
  else setMode("signin", { keepStatus: true });
  if (q.get("expired") === "1") setStatus("Your session ended. Sign in again to keep working.");
  if (q.get("signedout") === "1") setStatus("You're signed out.", true);
  if (q.size) history.replaceState(null, "", location.pathname);
}

init();
