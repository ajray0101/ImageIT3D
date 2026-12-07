// ImageIT3D design chat: the one place to create products.
//   1. The chat AI talks it through (and refuses off-limits requests).
//   2. Simple products appear instantly from templates.
//   3. Anything else: the AI draws front, left, back and right previews to approve or change.
//   4. On approval, Meshy builds the 3D model from those four views.
import { $ } from "../core/utils.js";
import { STARTERS } from "../config/catalog.js";
import { designReply } from "../services/assistant.js";
import { drawPreviews, getPreview, splitSheet, VIEWS, VIEW_LABELS } from "../services/previews.js";
import { buildFromViews } from "../services/meshy.js";
import { generateAndImport, importBuiltModel } from "./design-import.js";
import { addColors } from "./color.js";

const COLOR_INTENT = /\b(add|show|apply|paint|put|give)\b[^.?!]*\bcolou?rs?\b|\bin (full )?colou?r\b|\bcolou?r (it|this|him|her|them)\b/i;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
let busy = false;
let selectedImage = null;

function setBusy(on) { busy = on; $("#send").disabled = on; }
function scrollEnd() { $("#chat").lastElementChild?.scrollIntoView({ block: "nearest" }); }
function setSelectedImage(image, resetInput = true) {
  selectedImage = image;
  const attachment = $("#imageAttachment");
  attachment.hidden = !image;
  if (image) {
    $("#imagePreview").src = image.dataUrl;
    $("#imageName").textContent = image.name;
  } else {
    $("#imagePreview").removeAttribute("src");
    $("#imageName").textContent = "";
    if (resetInput) $("#imageFile").value = "";
  }
}
function liveBubble(text) {
  const b = document.createElement("div");
  b.className = "msg bot thinking"; b.textContent = text;
  $("#chat").append(b); b.scrollIntoView({ block: "nearest" });
  return b;
}
function say(ctx, content) { ctx.state.chat.push({ role: "assistant", content }); }

// ---- Preview cards ----
function previewCard(ctx, m) {
  const latest = ctx.state.latestPreview?.id === m.previewId, built = ctx.state.latestPreview?.built;
  const card = document.createElement("div");
  card.className = "msg bot previews";
  const head = document.createElement("p");
  head.textContent = latest ? "Here's how it would look from each side:" : "Earlier version:";
  const sheet = document.createElement("div"); sheet.className = "pv-sheet";
  const img = document.createElement("img"); img.alt = `Front, left side, back and right side previews of ${m.description}`;
  sheet.append(img);
  VIEWS.forEach((v, i) => { const s = document.createElement("span"); s.className = `pv-label pv-${i}`; s.textContent = VIEW_LABELS[v]; sheet.append(s); });
  getPreview(m.previewId).then(p => { if (p) img.src = p.sheet; else sheet.replaceChildren(Object.assign(document.createElement("p"), { textContent: "This preview is no longer saved in this browser." })); });
  card.append(head, sheet);
  if (latest && !built && ctx.features.meshy) {
    const row = document.createElement("div"); row.className = "pv-actions";
    const btn = document.createElement("button"); btn.className = "btn"; btn.textContent = "Build 3D model";
    btn.onclick = () => runBuild(ctx);
    const hint = document.createElement("span"); hint.className = "note";
    hint.textContent = "Uses Meshy credits. Want changes? Describe them below.";
    row.append(btn, hint); card.append(row);
  } else if (latest && !ctx.features.meshy) {
    card.append(Object.assign(document.createElement("p"), { className: "note", textContent: "Building the 3D model needs a Meshy key on the server." }));
  }
  return card;
}

function renderChat(ctx) {
  $("#chat").replaceChildren(...ctx.state.chat.map(m => {
    if (m.kind === "previews") return previewCard(ctx, m);
    const d = document.createElement("div");
    d.className = "msg " + (m.role === "user" ? "user" : "bot");
    d.textContent = m.content;
    if (m.image) {
      const image = m.imageData;
      if (image) {
        const img = document.createElement("img");
        img.src = image.dataUrl;
        img.alt = `Attached image: ${m.image.name}`;
        d.append(img);
      } else {
        const note = document.createElement("small");
        note.textContent = `Image attached: ${m.image.name} (available until this page is refreshed)`;
        d.append(document.createElement("br"), note);
      }
    }
    return d;
  }));
}

// ---- Steps ----
async function runPreviews(ctx, { description, change = "", name = null }) {
  setBusy(true);
  const bubble = liveBubble(change ? "Updating the previews…" : "Drawing front, back and side previews… (about a minute)");
  try {
    const previousId = change ? ctx.state.latestPreview?.id : null;
    const { id } = await drawPreviews({ description, previousId, change });
    ctx.state.latestPreview = { id, description, name, built: false };
    ctx.state.chat.push({ role: "assistant", kind: "previews", previewId: id, description, content: `[Showed front, left, back and right previews of: ${description}]` });
  } catch (err) {
    say(ctx, err.message || "I couldn't draw the previews. Try again.");
  } finally {
    bubble.remove(); setBusy(false); renderChat(ctx); ctx.save(); scrollEnd();
  }
}

async function runBuild(ctx) {
  const latest = ctx.state.latestPreview;
  if (!latest || busy) return;
  setBusy(true);
  renderChat(ctx);
  const bubble = liveBubble("Preparing the four views…");
  try {
    const p = await getPreview(latest.id);
    if (!p) throw new Error("That preview is no longer saved in this browser. Ask me to draw it again.");
    const views = await splitSheet(p.sheet);
    const built = await buildFromViews(VIEWS.map(v => views[v]), msg => { bubble.textContent = msg; });
    const title = await importBuiltModel(ctx, built, latest.description, msg => { bubble.textContent = msg; }, latest.name);
    ctx.state.latestPreview = { ...latest, built: true };
    say(ctx, `Here's your ${title.toLowerCase()}, built from the previews. I set it to 100 mm tall; adjust it under "Adjust shape by hand", then check Printability.` +
      (ctx.hasColor() ? " Switch between Full color and Filament under the 3D view." : ""));
  } catch (err) {
    say(ctx, err.message || "Meshy couldn't build that. Try again.");
  } finally {
    bubble.remove(); setBusy(false); renderChat(ctx); ctx.save(); scrollEnd();
  }
}

// Text to 3D straight from a description (when previews aren't available).
async function runGeneration(ctx, description) {
  setBusy(true);
  const bubble = liveBubble("Sending to Meshy…");
  try {
    const title = await generateAndImport(ctx, description, msg => { bubble.textContent = msg; });
    say(ctx, `Here's your ${title.toLowerCase()}. I set it to 100 mm tall; adjust it under "Adjust shape by hand", then check printability. Say "add colors" to see it painted.`);
  } catch (err) {
    say(ctx, err.message || "Meshy couldn't make that. Try describing it differently.");
  } finally {
    bubble.remove(); setBusy(false); renderChat(ctx); ctx.save(); scrollEnd();
  }
}

// "Add colors" for Text to 3D models.
async function runColors(ctx, text) {
  setBusy(true);
  const bubble = liveBubble("Sending to Meshy…");
  const custom = text.replace(COLOR_INTENT, "").replace(/\b(please|can you|could you|the|it|to|now)\b/gi, "").trim().split(/\s+/).filter(Boolean).length >= 3;
  try {
    await addColors(ctx, custom ? text : "", msg => { bubble.textContent = msg; });
    say(ctx, "Here it is in color. Switch between Full color and Filament under the preview. The file you print is still one filament color; the colors are for previews and listing photos.");
  } catch (err) {
    say(ctx, err.message || "Meshy couldn't add colors. Try again.");
  } finally {
    bubble.remove(); setBusy(false); renderChat(ctx); ctx.save(); scrollEnd();
  }
}

async function send(ctx) {
  const box = $("#prompt");
  const text = box.value.trim() || (selectedImage ? "Please use this image as a visual reference for a 3D-printable product." : "");
  if (busy) return;
  if (!text) { box.focus(); return; }
  box.value = "";
  const message = { role: "user", content: text };
  if (selectedImage) {
    message.image = { name: selectedImage.name, type: selectedImage.type };
    Object.defineProperty(message, "imageData", { value: selectedImage });
    setSelectedImage(null);
  }
  ctx.state.chat.push(message);
  renderChat(ctx); scrollEnd();

  const m = ctx.state.meshyTask;
  if (!message.image && COLOR_INTENT.test(text) && ctx.features.meshy && m && m.kind !== "multi" && ctx.state.spec.template === "imported") return runColors(ctx, text);

  setBusy(true);
  const think = liveBubble("Thinking…");
  const hasPreviews = Boolean(ctx.state.latestPreview && !ctx.state.latestPreview.built);
  const result = await designReply({ text, spec: ctx.state.spec, chat: ctx.state.chat, hasImport: Boolean(ctx.imported), hasPreviews });
  think.remove(); setBusy(false);
  if (result.note) $("#aiNote").textContent = result.note;
  say(ctx, result.reply);
  renderChat(ctx); scrollEnd();

  if (result.action === "template" && result.model) ctx.setSpec(result.model, { animate: true, resetListing: true });
  else ctx.save();
  if (result.action === "preview") return runPreviews(ctx, { description: result.description, name: result.name });
  if (result.action === "revise") return runPreviews(ctx, { description: result.description, change: result.change || text, name: result.name || ctx.state.latestPreview?.name });
  if (result.action === "build") return runBuild(ctx);
  if (result.generate) return runGeneration(ctx, result.generate);
}

function aiNote(f) {
  if (f.previews) return "The design chat uses OpenAI. For custom ideas it draws front, back and side previews first; Meshy builds the 3D model only when you approve.";
  if (f.chatProvider === "anthropic") return "The design chat uses Claude. Add OPENAI_API_KEY to .env to get previews before building.";
  return "A built-in designer handles the chat. Add OPENAI_API_KEY to .env for the AI chat and previews.";
}

export function init(ctx) {
  STARTERS.forEach(label => {
    const b = document.createElement("button");
    b.className = "chip"; b.textContent = label;
    b.onclick = () => { $("#prompt").value = label; send(ctx); };
    $("#starters").append(b);
  });
  $("#send").addEventListener("click", () => send(ctx));
  $("#prompt").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(ctx); } });
  $("#attachImage").addEventListener("click", () => $("#imageFile").click());
  $("#imageFile").addEventListener("change", () => {
    const file = $("#imageFile").files[0];
    $("#imageStatus").textContent = "";
    if (!file) return;
    setSelectedImage(null, false);
    if (!IMAGE_TYPES.has(file.type)) {
      $("#imageStatus").textContent = "Choose a PNG, JPEG or WebP image.";
      $("#imageFile").value = "";
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      $("#imageStatus").textContent = "Images must be 4 MB or smaller.";
      $("#imageFile").value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if ($("#imageFile").files[0] !== file) return;
      if (typeof reader.result !== "string") {
        $("#imageStatus").textContent = "The image couldn't be read. Please try another file.";
        return;
      }
      setSelectedImage({ name: file.name, type: file.type, dataUrl: reader.result });
    };
    reader.onerror = () => {
      if ($("#imageFile").files[0] === file) $("#imageStatus").textContent = "The image couldn't be read. Please try another file.";
    };
    reader.readAsDataURL(file);
  });
  $("#removeImage").addEventListener("click", () => setSelectedImage(null));
  $("#aiNote").textContent = aiNote(ctx.features);
  renderChat(ctx);
}

export const render = renderChat;
