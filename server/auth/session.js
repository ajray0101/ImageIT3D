// Sessions live in two httpOnly cookies, so page scripts (and anything injected into the
// page) can never read the tokens. SameSite=Lax plus an Origin check blocks cross-site
// requests that try to act as the signed-in user.
import { config } from "../config.js";

const ACCESS = "it3d_at", REFRESH = "it3d_rt";
const REFRESH_DAYS = 30;

export function parseCookies(header = "") {
  const out = {};
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function cookie(name, value, maxAgeSec, req) {
  const secure = config.production || req.secure ? "; Secure" : "";
  return `${name}=${encodeURIComponent(value)}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
}

export function setSession(req, res, session) {
  res.append("Set-Cookie", cookie(ACCESS, session.accessToken, session.expiresIn, req));
  res.append("Set-Cookie", cookie(REFRESH, session.refreshToken, REFRESH_DAYS * 86400, req));
}

export function clearSession(req, res) {
  res.append("Set-Cookie", cookie(ACCESS, "", 0, req));
  res.append("Set-Cookie", cookie(REFRESH, "", 0, req));
}

export const readTokens = req => { const c = parseCookies(req.headers.cookie); return { access: c[ACCESS], refresh: c[REFRESH] }; };

// Looks up the signed-in user and puts it on req.user (or null). Verified users are cached
// for a minute so every request doesn't call Supabase. Expired access tokens are refreshed.
export function attachUser(auth) {
  const cache = new Map();
  return async (req, res, next) => {
    req.user = null;
    if (!auth) return next();
    try {
      const { access, refresh } = readTokens(req);
      const hit = access && cache.get(access);
      if (hit && hit.until > Date.now()) { req.user = hit.user; return next(); }
      let user = access ? await auth.getUser(access) : null;
      if (user) cache.set(access, { user, until: Date.now() + 60_000 });
      if (!user && refresh) {
        const r = await auth.refresh(refresh);
        if (r) { setSession(req, res, r.session); user = r.user; }
        else clearSession(req, res);
      }
      if (cache.size > 5000) cache.clear();
      req.user = user;
    } catch (err) {
      console.error("Session check failed:", err.message);
    }
    next();
  };
}

// Rejects state-changing requests sent from another website.
export function sameOrigin(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.get("origin");
  if (!origin) return next(); // same-origin fetches from older browsers, curl, tests
  try {
    if (new URL(origin).host === req.get("host")) return next();
  } catch { /* fall through */ }
  res.status(403).json({ error: "Requests from other websites aren't allowed." });
}
