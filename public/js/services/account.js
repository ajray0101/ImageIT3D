// Accounts: talks to /api/auth. Sessions are httpOnly cookies set by the server, so this
// code never sees or stores a token; it only knows who is signed in.
import { api } from "./api.js";

let current = { enabled: false, user: null };
const listeners = new Set();
const emit = () => listeners.forEach(fn => fn(current));

export const onAccountChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };
export const account = () => current;

export async function loadAccount() {
  try { current = await api("/api/auth/me"); } catch { current = { enabled: false, user: null }; }
  emit();
  return current;
}

export async function signIn(email, password) {
  const r = await api("/api/auth/signin", { method: "POST", body: { email, password } });
  current = { ...current, user: r.user }; emit();
  return r;
}

// Returns { user, needsConfirmation, message }.
export async function signUp(email, password) {
  const r = await api("/api/auth/signup", { method: "POST", body: { email, password } });
  if (r.user) { current = { ...current, user: r.user }; emit(); }
  return r;
}

export async function signOut() {
  try { await api("/api/auth/signout", { method: "POST" }); } finally { current = { ...current, user: null }; emit(); }
}
