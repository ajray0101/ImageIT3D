// Stand-in for Supabase Auth with the same functions as server/auth/supabaseAuth.js.
// Accounts live in memory and vanish when the process stops.
import crypto from "node:crypto";

const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });

export function fakeAuth({ confirmEmail = false } = {}) {
  const users = new Map(), access = new Map(), refresh = new Map();
  const issue = user => {
    const s = { accessToken: crypto.randomUUID(), refreshToken: crypto.randomUUID(), expiresIn: 3600 };
    access.set(s.accessToken, user); refresh.set(s.refreshToken, user);
    return s;
  };
  return {
    access, // exposed so tests can expire every access token
    resets: [], // emails that asked for a password reset
    // Simulates clicking an email link: returns the tokens Supabase would put in the address.
    emailLinkSession(email) { const u = users.get(email); return u ? issue(u.user) : null; },
    async signUp(email, password) {
      if (users.has(email)) throw fail(401, "Couldn't create that account. Try a different email or sign in.");
      const user = { id: crypto.randomUUID(), email };
      users.set(email, { user, password });
      return { user, session: confirmEmail ? null : issue(user) };
    },
    async signIn(email, password) {
      const u = users.get(email);
      if (!u || u.password !== password) throw fail(401, "That email and password don't match an account.");
      return { user: u.user, session: issue(u.user) };
    },
    async refresh(token) {
      const user = refresh.get(token); if (!user) return null;
      refresh.delete(token);
      return { user, session: issue(user) };
    },
    async getUser(token) { return access.get(token) || null; },
    async signOut(token) { access.delete(token); },
    async sendPasswordReset(email) { this.resets.push(email); },
    async updatePassword(accessToken, refreshToken, password) {
      const user = access.get(accessToken);
      if (!user) throw fail(401, "That link has expired. Ask for a new password reset email.");
      users.get(user.email).password = password;
    }
  };
}
