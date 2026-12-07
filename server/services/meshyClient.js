// Meshy API client. Two kinds of tasks:
//   text:  Text to 3D (docs: https://docs.meshy.ai/api/text-to-3d), used when there are no previews
//   multi: Multi-Image to 3D (docs: https://docs.meshy.ai/api/multi-image-to-3d), built from the four previews
import { config } from "../config.js";
import { userError } from "../middleware/asyncRoute.js";

export const ENDPOINTS = { text: "/v2/text-to-3d", multi: "/v1/multi-image-to-3d" };

async function call(kind, path = "", init = {}) {
  let r;
  try {
    r = await fetch(config.meshyApiBase + ENDPOINTS[kind] + path, {
      ...init,
      headers: { Authorization: `Bearer ${config.meshyKey}`, "Content-Type": "application/json", ...(init.headers || {}) }
    });
  } catch {
    throw userError(502, "Couldn't reach Meshy. Check the server's internet connection and try again.");
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = { 401: "Meshy rejected the API key.", 402: "The Meshy account is out of credits or needs a paid plan.", 403: "Meshy's content filter blocked that. Try describing something else.", 429: "Meshy is rate limiting requests. Wait a minute." }[r.status];
    throw userError(r.status, msg || data.message || "Meshy didn't accept the request.");
  }
  return data;
}

// Added to every text request so Meshy aims for something a home printer can handle.
export const PRINT_GUIDANCE = "Single solid object for 3D printing, standing on a flat base, chunky sturdy proportions, no thin fragile parts.";
export const MAX_PROMPT = 800 - PRINT_GUIDANCE.length - 2; // Meshy accepts up to 800 characters in total

const MESH_OPTIONS = { should_remesh: true, target_polycount: 100000, moderation: true }; // keeps triangle counts manageable for the browser checks

// Text to 3D preview = geometry only.
export async function createPreview(prompt) {
  const data = await call("text", "", {
    method: "POST",
    body: JSON.stringify({ mode: "preview", prompt: `${prompt.replace(/[.\s]+$/, "")}. ${PRINT_GUIDANCE}`, ai_model: "latest", target_formats: ["glb", "stl"], ...MESH_OPTIONS })
  });
  return data.result;
}

// Text to 3D refine = paint colors onto a finished preview.
export async function createRefine(previewTaskId, texturePrompt) {
  const body = { mode: "refine", preview_task_id: previewTaskId, target_formats: ["glb"], moderation: true };
  if (texturePrompt) body.texture_prompt = texturePrompt;
  return (await call("text", "", { method: "POST", body: JSON.stringify(body) })).result;
}

// Multi-Image to 3D from the four previews (front first). Optionally textured from the same images.
export async function createFromImages(images) {
  const body = { image_urls: images, ai_model: "latest", target_formats: ["glb", "stl"], ...MESH_OPTIONS, should_texture: config.meshyTextureMulti };
  if (config.meshyTextureMulti) body.texture_image_urls = images;
  return (await call("multi", "", { method: "POST", body: JSON.stringify(body) })).result;
}

export const getTask = (id, kind = "text") => call(kind, "/" + id);

// Download a finished model file. Only fetches URLs Meshy returned for this task.
export async function downloadModel(id, format, kind = "text") {
  const t = await getTask(id, kind);
  if (t.status !== "SUCCEEDED") throw userError(409, "The model isn't finished yet.");
  const url = t.model_urls?.[format];
  if (!url) throw userError(404, `Meshy didn't produce a ${format.toUpperCase()} file for this task.`);
  const file = await fetch(url);
  if (!file.ok) throw userError(502, "Couldn't download the file from Meshy.");
  return Buffer.from(await file.arrayBuffer());
}
