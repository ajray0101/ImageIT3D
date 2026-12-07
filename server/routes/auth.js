// /api/auth  Create an account, sign in, sign out, reset a password, and "who am I".
// The login page (public/login.html) is the only screen that calls the sign-in routes.
import { Router } from "express";
import { config } from "../config.js";
import { asyncRoute, userError } from "../middleware/asyncRoute.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { setSession, clearSession, readTokens } from "../auth/session.js";

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

function checkEmail(raw) {
  const email = String(raw || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) throw userError(400, "Enter a valid email address.");
  return email;
}
function checkPassword(raw) {
  const password = String(raw || "");
  if (password.length < 8 || password.length > 72) throw userError(400, "Passwords need 8 to 72 characters.");
  if (!/[a-z]/i.test(password) || !/\d/.test(password)) throw userError(400, "Use at least one letter and one number in your password.");
  return password;
}
const credentials = body => ({ email: checkEmail(body?.email), password: checkPassword(body?.password) });
const siteUrl = (req, path) => `${req.protocol}://${req.get("host")}${path}`;
const TOKEN_RE = /^[\w.-]{10,4096}$/;

export function authRoutes(auth) {
  const router = Router();
  router.get("/me", (req, res) => res.json({ enabled: Boolean(auth), user: req.user || null }));

  if (!auth) {
    router.use((req, res) => res.status(503).json({ error: "Accounts aren't set up on this server. Add the Supabase keys to .env." }));
    return router;
  }

  const limit = rateLimit({ max: config.authMaxPer15Min, windowMs: 15 * 60_000, message: "Too many attempts. Wait 15 minutes and try again." });

  router.post("/signup", limit, asyncRoute(async (req, res) => {
    const { email, password } = credentials(req.body);
    const { user, session } = await auth.signUp(email, password, siteUrl(req, "/login"));
    if (!session) return res.status(201).json({ user: null, needsConfirmation: true, message: `Check ${email} for a confirmation link, then sign in.` });
    setSession(req, res, session);
    res.status(201).json({ user, needsConfirmation: false });
  }));

  router.post("/signin", limit, asyncRoute(async (req, res) => {
    const { email, password } = req.body?.email !== undefined ? { email: String(req.body.email).trim().toLowerCase(), password: String(req.body.password || "") } : {};
    if (!email || !password) throw userError(400, "Enter your email and password.");
    const { user, session } = await auth.signIn(email, password);
    setSession(req, res, session);
    res.json({ user });
  }));

  // Email links (confirm account, reset password) land on the login page with tokens in the
  // address. The page hands them here; they're checked with Supabase before becoming a session.
  router.post("/session", limit, asyncRoute(async (req, res) => {
    const { accessToken, refreshToken } = req.body || {};
    const expiresIn = Math.min(Math.max(Number(req.body?.expiresIn) || 3600, 60), 86400);
    if (!TOKEN_RE.test(String(accessToken)) || !TOKEN_RE.test(String(refreshToken))) throw userError(400, "That link isn't valid. Ask for a new email.");
    const user = await auth.getUser(accessToken);
    if (!user) throw userError(401, "That link has expired. Sign in, or ask for a new email.");
    setSession(req, res, { accessToken, refreshToken, expiresIn });
    res.json({ user });
  }));

  // Always answers the same way, so it can't be used to find out who has an account.
  router.post("/forgot", limit, asyncRoute(async (req, res) => {
    const email = checkEmail(req.body?.email);
    await auth.sendPasswordReset(email, siteUrl(req, "/login"));
    res.json({ message: `If ${email} has an account, a password reset link is on its way.` });
  }));

  router.post("/password", limit, asyncRoute(async (req, res) => {
    if (!req.user) throw userError(401, "Open the reset link from your email again, or sign in first.");
    const password = checkPassword(req.body?.password);
    const { access, refresh } = readTokens(req);
    await auth.updatePassword(access, refresh, password);
    res.json({ user: req.user, message: "Password changed." });
  }));

  router.post("/signout", asyncRoute(async (req, res) => {
    const { access } = readTokens(req);
    if (access) await auth.signOut(access);
    clearSession(req, res);
    res.json({ user: null });
  }));

  return router;
}
