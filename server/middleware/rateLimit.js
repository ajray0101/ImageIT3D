// Simple in-memory limiter, per signed-in account (or per IP when signed out). Protects paid API credits.
// Resets when the server restarts; swap for a shared store if you deploy multiple servers.
export function rateLimit({ max, windowMs = 3600_000, message }) {
  const hits = new Map();
  return (req, res, next) => {
    const key = req.user ? `u:${req.user.id}` : `ip:${req.ip}`;
    const now = Date.now(), recent = (hits.get(key) || []).filter(t => now - t < windowMs);
    if (recent.length >= max) return res.status(429).json({ error: message || "Too many requests. Try again later." });
    recent.push(now); hits.set(key, recent);
    next();
  };
}
