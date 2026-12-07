// OpenAI client: chat (JSON replies) and image generation/editing.
// Docs: https://developers.openai.com/api/reference/resources/images
import { config } from "../config.js";
import { userError } from "../middleware/asyncRoute.js";

async function call(path, body) {
  let r;
  try {
    r = await fetch(config.openaiBaseUrl + path, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.openaiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
  } catch {
    throw userError(502, "Couldn't reach OpenAI. Check the server's internet connection and try again.");
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const code = data.error?.code || "";
    if (code === "moderation_blocked" || /safety|moderation/i.test(data.error?.message || "")) throw userError(422, "The image AI declined that description. Try describing it differently.");
    if (code === "organization_verification_required" || /verif/i.test(data.error?.message || "")) throw userError(403, "OpenAI needs the account's organization to be verified before it can make images. Do that in the OpenAI dashboard, then try again.");
    const msg = { 401: "OpenAI rejected the API key.", 402: "The OpenAI account is out of credits.", 429: "OpenAI is rate limiting requests or the account is out of credits. Wait a minute and try again." }[r.status];
    throw userError(r.status === 401 ? 502 : r.status, msg || data.error?.message || "OpenAI didn't accept the request.");
  }
  return data;
}

// Chat that must answer with one JSON object.
export async function chatJSON({ system, messages }) {
  const data = await call("/chat/completions", {
    model: config.openaiChatModel,
    messages: [{ role: "system", content: system }, ...messages.map(message => ({
      ...message,
      content: Array.isArray(message.content) ? message.content.map(block => block.type === "image"
        ? { type: "image_url", image_url: { url: `data:${block.mediaType};base64,${block.data}` } }
        : { type: "text", text: block.text }) : message.content
    }))],
    response_format: { type: "json_object" }
  });
  return data.choices?.[0]?.message?.content || "";
}

const toDataUrl = b64 => `data:image/png;base64,${b64}`;

// New image from a prompt. Returns a PNG data URL.
export async function generateImage(prompt) {
  const data = await call("/images/generations", { model: config.openaiImageModel, prompt, size: "1024x1024", quality: config.openaiImageQuality, output_format: "png" });
  const b64 = data.data?.[0]?.b64_json;
  if (!b64) throw userError(502, "OpenAI didn't return an image.");
  return toDataUrl(b64);
}

// Edit an existing image (a data URL) with a prompt. Returns a PNG data URL.
export async function editImage(imageDataUrl, prompt) {
  const data = await call("/images/edits", { model: config.openaiImageModel, prompt, images: [{ image_url: imageDataUrl }], size: "1024x1024", quality: config.openaiImageQuality, output_format: "png" });
  const b64 = data.data?.[0]?.b64_json;
  if (!b64) throw userError(502, "OpenAI didn't return an image.");
  return toDataUrl(b64);
}
