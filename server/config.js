// All server settings come from .env (see .env.example). Nothing secret is hard-coded.
import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const num = (v, d) => (Number.isFinite(Number(v)) && v !== "" && v !== undefined ? Number(v) : d);

// Older .env files set MESHY_BASE_URL to the full text-to-3d URL; turn that into the API root.
const meshyRoot = process.env.MESHY_API_BASE
  || (process.env.MESHY_BASE_URL ? process.env.MESHY_BASE_URL.replace(/\/v\d+\/text-to-3d\/?$/, "") : "https://api.meshy.ai/openapi");

export const config = {
  port: num(process.env.PORT, 3000),
  publicDir: path.join(root, "public"),
  dataDir: process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(root, "data"),

  // Meshy: builds the 3D model. Only point MESHY_API_BASE elsewhere for the mock server.
  meshyKey: process.env.MESHY_API_KEY || "",
  meshyApiBase: meshyRoot,
  meshyMaxPerHour: num(process.env.MESHY_MAX_PER_HOUR, 10),
  meshyTextureMulti: (process.env.MESHY_TEXTURE_FROM_PREVIEWS || "true") !== "false", // paint the model from the previews

  // OpenAI: design chat, listing copy, and the four preview images.
  openaiKey: process.env.OPENAI_API_KEY || "",
  openaiBaseUrl: (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, ""),
  openaiChatModel: process.env.OPENAI_CHAT_MODEL || "gpt-5.6",
  openaiImageModel: process.env.OPENAI_IMAGE_MODEL || "gpt-image-2.6-flare",
  openaiImageQuality: process.env.OPENAI_IMAGE_QUALITY || "medium",
  previewsMaxPerHour: num(process.env.PREVIEWS_MAX_PER_HOUR, 20),

  // Supabase: user accounts and project storage. Without these, projects save to a local file
  // and there are no accounts (fine for development).
  supabaseUrl: (process.env.SUPABASE_URL || "").replace(/\/$/, ""),
  supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY || "",
  supabaseSecretKey: process.env.SUPABASE_SECRET_KEY || "",
  authMaxPer15Min: num(process.env.AUTH_MAX_PER_15_MIN, 20),
  production: process.env.NODE_ENV === "production",

  // Optional fallback chat AI when there's no OpenAI key.
  anthropicKey: process.env.ANTHROPIC_API_KEY || "",
  anthropicModel: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
  assistantMaxPerHour: num(process.env.ASSISTANT_MAX_PER_HOUR, 120)
};

// Which chat AI is active: OpenAI first, then Claude, else none (the browser's built-in designer answers).
export const chatProvider = () => (config.openaiKey ? "openai" : config.anthropicKey ? "anthropic" : null);

// Accounts are on only when all three Supabase settings are present.
export const accountsEnabled = () => Boolean(config.supabaseUrl && config.supabasePublishableKey && config.supabaseSecretKey);
