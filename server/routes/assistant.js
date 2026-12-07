// /api/assistant/*  The design chat and listing copy, using whichever chat AI is configured
// (OpenAI first, then Claude). Without either, the browser's built-in designer answers.
import { Router } from "express";
import { config, chatProvider } from "../config.js";
import { asyncRoute, userError } from "../middleware/asyncRoute.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { chatJSON } from "../services/llm.js";
import { DESIGN_PROMPT } from "../prompts/design.js";
import { LISTING_SYSTEM, listingPrompt } from "../prompts/listing.js";
import { checkPrompt, BLOCKED_MESSAGE } from "../../public/js/config/content-rules.js";

const router = Router();
const str = (v, max) => String(v ?? "").slice(0, max);
const ACTIONS = new Set(["none", "template", "preview", "revise", "build"]);
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const blocked = { reply: BLOCKED_MESSAGE, action: "none", model: null, description: null, change: null };

function validateImage(image) {
  if (!image || typeof image !== "object" || !IMAGE_TYPES.has(image.mediaType) || typeof image.data !== "string" ||
      image.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data)) {
    throw userError(400, "Attach a valid PNG, JPEG or WebP image.");
  }
  const buffer = Buffer.from(image.data, "base64");
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES || buffer.toString("base64") !== image.data) {
    throw userError(400, "Images must be 4 MB or smaller and use PNG, JPEG or WebP format.");
  }
  return { mediaType: image.mediaType, data: image.data };
}

router.use((req, res, next) => (chatProvider() ? next() : res.status(503).json({ error: "The server has no chat AI key." })));
router.use(rateLimit({ max: config.assistantMaxPerHour, message: "Assistant limit reached for this hour." }));

// Body: { messages: [{role, content}], spec, hasPreviews } -> { reply, action, model, description, change }
router.post("/design", asyncRoute(async (req, res) => {
  const raw = Array.isArray(req.body?.messages) ? req.body.messages.slice(-14) : [];
  if (raw.filter(m => m?.image !== undefined).length > 1) throw userError(400, "Attach one image at a time.");
  const turns = raw
    .filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content)
    .map(m => ({ role: m.role, content: str(m.content, 2000), ...(m.image !== undefined ? { image: validateImage(m.image) } : {}) }));
  if (turns.some(m => m.image && m.role !== "user")) throw userError(400, "Images can only be attached to a seller message.");
  while (turns.length && turns[0].role !== "user") turns.shift();
  if (!turns.length || turns[turns.length - 1].role !== "user") throw userError(400, "Send the seller's message last.");
  const last = turns[turns.length - 1];
  if (!checkPrompt(last.content).allowed) return res.json(blocked);
  last.content = `Current model: ${JSON.stringify(req.body?.spec || null).slice(0, 3000)}\n` +
    `Previews on screen: ${req.body?.hasPreviews ? "yes" : "no"}\n\nSeller says: ${last.content}`;
  for (const turn of turns) {
    if (turn.image) {
      turn.content = [
        { type: "text", text: turn.content },
        { type: "image", mediaType: turn.image.mediaType, data: turn.image.data }
      ];
      delete turn.image;
    }
  }

  const out = await chatJSON({ system: DESIGN_PROMPT, messages: turns });
  if (typeof out.reply !== "string") throw userError(502, "The chat AI's answer was missing a reply.");
  let action = ACTIONS.has(out.action) ? out.action : (out.model ? "template" : "none");
  const description = typeof out.description === "string" ? str(out.description, 1500).trim() : null;
  const change = typeof out.change === "string" ? str(out.change, 500).trim() : null;
  const name = typeof out.name === "string" ? str(out.name, 40).trim() || null : null;
  if ((action === "preview" || action === "revise") && !description) action = "none";
  if (action === "revise" && !req.body?.hasPreviews) action = "preview";
  if (action === "build" && !req.body?.hasPreviews) action = "none";
  // Filter what goes on to the image AI and Meshy here too, not just what the seller typed.
  if ((description && !checkPrompt(description).allowed) || (change && !checkPrompt(change).allowed)) return res.json(blocked);
  res.json({ reply: out.reply, action, model: action === "template" ? out.model || null : null, description, change, name }); // the browser re-validates the model
}));

// Body: listing details from the browser -> { title, description, tags[] }
router.post("/listing", asyncRoute(async (req, res) => {
  const b = req.body || {};
  const d = {
    name: str(b.spec?.name, 60), template: str(b.template, 30), dims: str(b.dims, 40), material: str(b.material, 10),
    colorName: str(b.colorName, 30), letters: str(b.letters, 24), price: str(b.price, 12), notes: str(b.notes, 400),
    marketplace: str(b.marketplace, 30) || "Etsy"
  };
  const out = await chatJSON({ system: LISTING_SYSTEM, messages: [{ role: "user", content: listingPrompt(d) }] });
  res.json({
    title: str(out.title, 140),
    description: str(out.description, 5000),
    tags: (Array.isArray(out.tags) ? out.tags : []).slice(0, 13).map(t => str(t, 20))
  });
}));

export default router;
