// Builds the Express app. Kept separate from index.js so tests can start it on any port.
import express from "express";
import { config, chatProvider, accountsEnabled } from "./config.js";
import meshyRoutes from "./routes/meshy.js";
import assistantRoutes from "./routes/assistant.js";
import previewRoutes from "./routes/previews.js";
import { projectRoutes } from "./routes/projects.js";
import { createProjectStore } from "./db/projectStore.js";
import { createSupabaseStore } from "./db/supabaseStore.js";
import { createSupabaseAuth } from "./auth/supabaseAuth.js";
import { attachUser, sameOrigin } from "./auth/session.js";
import { authRoutes } from "./routes/auth.js";

// With Supabase configured: accounts + database. Otherwise: no accounts + local JSON file.
function defaults() {
  if (!accountsEnabled()) return { auth: null, store: createProjectStore(config.dataDir) };
  return {
    auth: createSupabaseAuth({ url: config.supabaseUrl, publishableKey: config.supabasePublishableKey, secretKey: config.supabaseSecretKey }),
    store: createSupabaseStore({ url: config.supabaseUrl, secretKey: config.supabaseSecretKey })
  };
}

// Tests pass their own `store` (and optionally a fake `auth` provider). Passing a store
// without auth means no accounts, so tests never touch a real Supabase project.
export function createApp(options = {}) {
  const base = options.store ? { store: options.store, auth: null } : defaults();
  const store = base.store;
  const auth = "auth" in options ? options.auth : base.auth;
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", "loopback");
  // Routes that carry images get a bigger body limit; everything else stays small.
  app.use(["/api/previews", "/api/meshy/multi"], express.json({ limit: "15mb" }));
  app.use("/api/assistant/design", express.json({ limit: "6mb" })); // chat with one reference image
  app.use(express.json({ limit: "300kb" }));
  app.use("/api", sameOrigin, attachUser(auth));
  app.use(express.static(config.publicDir, { extensions: ["html"] })); // /login serves login.html

  // With accounts on, the design tools (which spend OpenAI and Meshy credits) need a signed-in user.
  if (auth) {
    app.use(["/api/assistant", "/api/previews", "/api/meshy"], (req, res, next) =>
      req.user ? next() : res.status(401).json({ error: "Sign in to use the design tools." }));
  }

  // The page calls this on load to decide which panels to show.
  app.get("/api/health", (req, res) => res.json({
    meshy: Boolean(config.meshyKey), assistant: Boolean(chatProvider()), chatProvider: chatProvider(),
    previews: Boolean(config.openaiKey), projects: true, accounts: Boolean(auth)
  }));

  app.use("/api/meshy", meshyRoutes);
  app.use("/api/assistant", assistantRoutes);
  app.use("/api/previews", previewRoutes);
  app.use("/api/auth", authRoutes(auth));
  app.use("/api/projects", projectRoutes(store, { accounts: Boolean(auth) }));

  app.use("/api", (req, res) => res.status(404).json({ error: "Unknown API route." }));

  // Bad JSON bodies and other unexpected errors come back as JSON, not HTML.
  app.use((err, req, res, next) => {
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "The request body isn't valid JSON." });
    if (err.type === "entity.too.large") return res.status(413).json({ error: "The request is too large." });
    console.error(err);
    res.status(500).json({ error: "Something went wrong on the server." });
  });
  return app;
}
