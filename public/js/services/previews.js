// Four-view previews: ask the server to draw (or revise) a 2x2 turnaround sheet, split it into
// front / left / back / right images in the browser, and keep sheets in IndexedDB.
import { api } from "./api.js";
import { blobStore } from "./storage.js";

export const VIEWS = ["front", "left", "back", "right"]; // sheet order: top-left, top-right, bottom-left, bottom-right
export const VIEW_LABELS = { front: "Front", left: "Left side", back: "Back", right: "Right side" };

// Returns { id, sheet } where sheet is a PNG data URL.
export async function drawPreviews({ description, previousId = null, change = "" }) {
  const previous = previousId && change ? (await blobStore.get("preview:" + previousId))?.sheet : null;
  const r = await api("/api/previews", { method: "POST", body: { description, change, previous } });
  const id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await blobStore.set("preview:" + id, { sheet: r.image, description });
  return { id, sheet: r.image };
}

export const getPreview = id => blobStore.get("preview:" + id);

const loadImage = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Couldn't read the preview image.")); i.src = src; });

// Cut the sheet into four JPEG data URLs, in VIEWS order. A small inset trims any panel borders.
export async function splitSheet(sheet, { size = 768, inset = 0.02 } = {}) {
  const img = await loadImage(sheet);
  const w = img.naturalWidth / 2, h = img.naturalHeight / 2, ix = w * inset, iy = h * inset;
  const out = {};
  VIEWS.forEach((view, i) => {
    const c = document.createElement("canvas"); c.width = size; c.height = size;
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, size, size);
    g.drawImage(img, (i % 2) * w + ix, Math.floor(i / 2) * h + iy, w - 2 * ix, h - 2 * iy, 0, 0, size, size);
    out[view] = c.toDataURL("image/jpeg", 0.9);
  });
  return out;
}
