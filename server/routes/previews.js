// /api/previews  Draw (or revise) the four-view preview sheet with OpenAI's image model.
// No Meshy credits are spent here; Meshy only runs when the seller approves and builds.
import { Router } from "express";
import { config } from "../config.js";
import { asyncRoute, userError } from "../middleware/asyncRoute.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { generateImage, editImage } from "../services/openaiClient.js";
import { sheetPrompt, revisePrompt, SHEET_LAYOUT } from "../prompts/previews.js";
import { checkPrompt } from "../../public/js/config/content-rules.js";

const router = Router();
const SHEET_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

router.use((req, res, next) => (config.openaiKey ? next() : res.status(503).json({ error: "Previews need an OpenAI API key (OPENAI_API_KEY in .env)." })));

// Body: { description, previous?, change? } -> { image, layout }
//   previous: the last sheet as a data URL, to revise it instead of starting over
router.post("/",
  rateLimit({ max: config.previewsMaxPerHour, message: `Limit of ${config.previewsMaxPerHour} previews per hour reached. Try again later.` }),
  asyncRoute(async (req, res) => {
    const description = String(req.body?.description || "").trim().slice(0, 1500);
    const change = String(req.body?.change || "").trim().slice(0, 500);
    const previous = req.body?.previous;
    if (!description) throw userError(400, "Describe the object first.");
    for (const text of [description, change]) {
      const verdict = checkPrompt(text);
      if (!verdict.allowed) throw userError(422, verdict.message);
    }
    let image;
    if (previous && change) {
      if (typeof previous !== "string" || previous.length > 12_000_000 || !SHEET_RE.test(previous)) throw userError(400, "The previous preview isn't a valid image.");
      image = await editImage(previous, revisePrompt(change, description));
    } else {
      image = await generateImage(sheetPrompt(description));
    }
    res.json({ image, layout: SHEET_LAYOUT });
  }));

export default router;
