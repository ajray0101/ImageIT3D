// /api/auth  Create an account, sign in, sign out, and "who am I".
import { Router } from "express";
import { config } from "../config.js";
import { asyncRoute, userError } from "../middleware/asyncRoute.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { setSession, clearSession, readTokens } from "../auth/session.js";

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

function credentials(body) {
  const email = String(body?.email || "").trim().toLowerCase();
  const password = String(body?.password || "");
  if (!EMAIL_RE.test(email) || email.length > 254) throw userError(400, "Enter a valid email address.");
  if (password.length < 8 || password.length > 72) throw userError(400, "Passwords need 8 to 72 characters.");
  if (!/[a-z]/i.test(password) || !/\d/.test(password)) throw userError(400, "Use at least one letter and one number in your password.");
  return { email, password };
}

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
    const redirect = `${req.protocol}://${req.get("host")}/`;
    const { user, session } = await auth.signUp(email, password, redirect);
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

  router.post("/signout", asyncRoute(async (req, res) => {
    const { access } = readTokens(req);
    if (access) await auth.signOut(access);
    clearSession(req, res);
    res.json({ user: null });
  }));

  return router;
}
