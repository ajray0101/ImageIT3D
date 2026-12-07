// Account provider backed by Supabase Auth. The rest of the server only uses these five
// functions, so tests can swap in a fake provider (see tests/accounts.test.js).
import { createClient } from "@supabase/supabase-js";
import { userError } from "../middleware/asyncRoute.js";

const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const toSession = s => s && { accessToken: s.access_token, refreshToken: s.refresh_token, expiresIn: s.expires_in || 3600 };
const toUser = u => u && { id: u.id, email: u.email };

// Turn Supabase's messages into plain ones without revealing whether an email is registered.
function authError(error, fallback) {
  const m = String(error?.message || "").toLowerCase();
  if (/rate|too many/.test(m)) return userError(429, "Too many attempts. Wait a few minutes and try again.");
  if (/password/.test(m) && /(short|weak|least|character)/.test(m)) return userError(400, "Choose a stronger password: at least 8 characters, mixing letters and numbers.");
  if (/email/.test(m) && /(invalid|format)/.test(m)) return userError(400, "Enter a valid email address.");
  if (/not confirmed/.test(m)) return userError(403, "Confirm your email first. Check your inbox for the link from Supabase.");
  return userError(401, fallback);
}

export function createSupabaseAuth({ url, publishableKey, secretKey }) {
  const client = createClient(url, publishableKey, opts);
  const admin = secretKey ? createClient(url, secretKey, opts) : null; // only used to revoke sessions on sign-out
  return {
    // Returns { user, session } where session is null when email confirmation is required.
    async signUp(email, password, redirectTo) {
      const { data, error } = await client.auth.signUp({ email, password, options: redirectTo ? { emailRedirectTo: redirectTo } : undefined });
      if (error) throw authError(error, "Couldn't create that account. Try a different email or sign in.");
      return { user: toUser(data.user), session: toSession(data.session) };
    },
    async signIn(email, password) {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw authError(error, "That email and password don't match an account.");
      return { user: toUser(data.user), session: toSession(data.session) };
    },
    async refresh(refreshToken) {
      const { data, error } = await client.auth.refreshSession({ refresh_token: refreshToken });
      if (error || !data.session) return null;
      return { user: toUser(data.user), session: toSession(data.session) };
    },
    // Verifies an access token with Supabase and returns the user, or null.
    async getUser(accessToken) {
      const { data, error } = await client.auth.getUser(accessToken);
      return error ? null : toUser(data.user);
    },
    async signOut(accessToken) {
      // Revokes the session's refresh tokens on Supabase. The cookies are cleared either way.
      try { await admin?.auth.admin.signOut(accessToken); } catch { /* best effort */ }
    }
  };
}
