// Accounts: talks to /api/auth. Sessions are httpOnly cookies set by the server, so this
// code never sees or stores a token; it only knows who is signed in. Signing in happens on
// the login page (public/login.html, js/login.js).
import { api } from "./api.js";

let current = { enabled: false, user: null };
export const account = () => current;

export async function loadAccount() {
  try { current = await api("/api/auth/me"); } catch { current = { enabled: false, user: null }; }
  return current;
}

export async function signOut() {
  try { await api("/api/auth/signout", { method: "POST" }); } catch { /* cookies may already be gone */ }
  current = { ...current, user: null };
}
