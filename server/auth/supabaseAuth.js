// Account provider backed by Supabase Auth. The rest of the server only uses the functions
// returned below, so tests can swap in a fake provider (see tests/mocks/fake-auth.js).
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
    // Emails a password-reset link. Never reveals whether the email has an account.
    async sendPasswordReset(email, redirectTo) {
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
      if (error && /rate|too many/i.test(error.message)) throw authError(error, "");
    },
    // Sets a new password for the signed-in user (also used after a reset link).
    async updatePassword(accessToken, refreshToken, password) {
      const c = createClient(url, publishableKey, opts);
      const { error: e1 } = await c.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
      if (e1) throw userError(401, "That link has expired. Ask for a new password reset email.");
      const { error } = await c.auth.updateUser({ password });
      if (error) {
        if (/different from the old|same/i.test(error.message)) throw userError(400, "Choose a password you haven't used before.");
        throw authError(error, "Couldn't change the password. Ask for a new reset email and try again.");
      }
    },
    async signOut(accessToken) {
      // Revokes the session's refresh tokens on Supabase. The cookies are cleared either way.
      try { await admin?.auth.admin.signOut(accessToken); } catch { /* best effort */ }
    }
  };
}
