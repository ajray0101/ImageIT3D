// One entry point for the chat AI, whichever provider is configured.
import { chatProvider } from "../config.js";
import { userError } from "../middleware/asyncRoute.js";
import * as openai from "./openaiClient.js";
import { complete as claudeComplete } from "./anthropicClient.js";

// Returns the parsed JSON object from the model's reply.
export async function chatJSON({ system, messages }) {
  const provider = chatProvider();
  if (!provider) throw userError(503, "The server has no chat AI key.");
  const text = provider === "openai" ? await openai.chatJSON({ system, messages }) : await claudeComplete({ system, messages });
  return parseJSON(text);
}

// Pull the first JSON object out of a reply (models sometimes wrap it in ``` fences).
export function parseJSON(text) {
  const clean = String(text || "").replace(/```json|```/g, "").trim();
  const s = clean.indexOf("{"), e = clean.lastIndexOf("}");
  if (s < 0 || e < s) throw userError(502, "The chat AI's answer wasn't in the expected format.");
  try { return JSON.parse(clean.slice(s, e + 1)); }
  catch { throw userError(502, "The chat AI's answer wasn't in the expected format."); }
}
