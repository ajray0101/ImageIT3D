// Fake OpenAI server for testing the chat and the four-view previews WITHOUT spending credits.
// Chat answers follow simple rules; images are a 2x2 sheet of colored shapes. See tests/mocks/start.js.
import express from "express";
import zlib from "node:zlib";

// ---- Tiny PNG encoder (RGB) so the mock needs no image library ----
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = buf => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, pixel) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const [r, g, b] = pixel(x, y); const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

// A "snowman" seen from four sides: body circles, plus a nose that moves with the view.
function sheet(variant) {
  const S = 1024, half = S / 2, hat = variant ? [200, 30, 30] : [25, 25, 25];
  return png(S, S, (x, y) => {
    const panel = (x >= half ? 1 : 0) + (y >= half ? 2 : 0); // 0 front, 1 left, 2 back, 3 right
    const px = x % half, py = y % half, cx = half / 2;
    const inCircle = (ox, oy, r) => (px - ox) ** 2 + (py - oy) ** 2 < r * r;
    if (py > 60 && py < 120 && Math.abs(px - cx) < 50) return hat;                     // hat
    if (inCircle(cx, 190, 75) || inCircle(cx, 340, 110)) {
      const noseX = [cx, cx - 70, -999, cx + 70][panel];
      if (inCircle(noseX, 195, 14)) return [240, 130, 20];                            // nose
      return [235, 235, 240];                                                          // body
    }
    if (py > 440 && py < 460 && Math.abs(px - cx) < 120) return [120, 120, 130];      // base
    return [255, 255, 255];
  });
}
const SHEETS = { first: sheet(false).toString("base64"), revised: sheet(true).toString("base64") };

function chatReply(messages) {
  const system = messages[0]?.content || "";
  if (/marketplace listings/i.test(system)) {
    return { title: "Mock Product, 3D Printed PLA Figure", description: "A mock listing.\n\nDetails\nSize: 100 mm", tags: ["3d printed", "mock", "figure"] };
  }
  const imageAttached = messages.some(m => Array.isArray(m.content) && m.content.some(block => block.type === "image_url"));
  const lastMessage = messages[messages.length - 1];
  const last = Array.isArray(lastMessage?.content)
    ? lastMessage.content.filter(block => block.type === "text").map(block => block.text).join("\n")
    : String(lastMessage?.content || "");
  const said = (last.split("Seller says:")[1] || last).trim(), t = said.toLowerCase();
  const hasPreviews = /Previews on screen: yes/.test(last);
  const reference = imageAttached ? " I used the uploaded image as a visual reference." : "";
  if (/\b(build|looks good|make it|approve|perfect)\b/.test(t)) return { reply: `Great, building your 3D model now.${reference}`, action: "build" };
  if (hasPreviews && /\b(change|make|add|bigger|taller|smaller|red|blue|remove)\b/.test(t)) return { reply: `Updating the previews.${reference}`, action: "revise", change: said, description: `updated design: ${said}`, name: "Mock Figure" };
  if (/\b(vase|coaster|planter)\b/.test(t)) return { reply: `Here's a vase to start from.${reference}`, action: "template", model: { template: "vessel", name: "Mock Vase", params: { height: 120, radiusBottom: 35, radiusTop: 40, wall: 2, floor: 3 } } };
  if (said.split(/\s+/).length < 2) return { reply: "What would you like it to look like?", action: "none" };
  return { reply: `I can make that. Drawing front, back and side previews of ${said}.${reference}`, action: "preview", description: `${said}, standing on a flat round base`, name: "Mock Figure" };
}

export function createOpenAIMock({ log = console.log } = {}) {
  const app = express();
  app.use(express.json({ limit: "40mb" }));
  const auth = (req, res, next) => (req.get("authorization") ? next() : res.status(401).json({ error: { message: "Missing API key" } }));
  app.post("/v1/chat/completions", auth, (req, res) => {
    const out = chatReply(req.body?.messages || []);
    log("chat ->", out.action || "listing");
    res.json({ choices: [{ message: { role: "assistant", content: JSON.stringify(out) } }] });
  });
  app.post("/v1/images/generations", auth, (req, res) => { log("image: new sheet"); res.json({ data: [{ b64_json: SHEETS.first }] }); });
  app.post("/v1/images/edits", auth, (req, res) => {
    if (!req.body?.images?.[0]?.image_url) return res.status(400).json({ error: { message: "images required" } });
    log("image: revised sheet"); res.json({ data: [{ b64_json: SHEETS.revised }] });
  });
  return app;
}
