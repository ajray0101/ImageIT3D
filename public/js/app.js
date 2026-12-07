// App entry point. Wires state, geometry, analysis and the UI panels together.
//
// Flow on every change:  state.spec -> buildModel -> analyze -> evaluate -> pricing -> render panels
//
// Each UI module in ui/ exports init(ctx) (runs once) and render(ctx) (runs after every refresh).
// `ctx` is the shared context below; see docs/ARCHITECTURE.md.
import { $ } from "./core/utils.js";
import { slugify, deepCopy } from "./core/utils.js";
import { state, saveState, replaceState, defaultState, clearSavedState } from "./core/state.js";
import { sanitizeSpec } from "./core/spec.js";
import { COLORS, PRINTERS, PRESETS } from "./config/catalog.js";
import { buildModel } from "./geometry/build.js";
import { loadFont } from "./geometry/text.js";
import { analyze, evaluate } from "./analysis/printability.js";
import { pricing } from "./analysis/pricing.js";
import { createViewer } from "./viewer/viewer.js";
import { features } from "./services/api.js";
import { blobStore } from "./services/storage.js";
import { parseColorScene } from "./services/importer.js";
import { loadAccount } from "./services/account.js";

import * as tabs from "./ui/tabs.js";
import * as stage from "./ui/stage.js";
import * as designChat from "./ui/design-chat.js";
import * as designShape from "./ui/design-shape.js";
import * as designImport from "./ui/design-import.js";
import * as check from "./ui/check.js";
import * as price from "./ui/price.js";
import * as listing from "./ui/listing.js";
import * as exportPanel from "./ui/export.js";
import * as color from "./ui/color.js";
import * as accountUi from "./ui/account.js";
import * as library from "./ui/library.js";

const PANELS = [stage, designChat, designShape, color, check, price, listing, exportPanel];

const ctx = {
  state,
  current: null,        // { mesh, textInfo, analysis, evaluation, price } for the current spec
  imported: null,       // source mesh for the "imported" template
  colorBuffer: null,    // textured GLB from Meshy's color step, for display and download
  features: {},         // { meshy, assistant, projects } reported by the server
  viewer: null,

  // Every change goes through here: remembered in this browser, and autosaved to the account.
  save() { saveState(); library.changed(ctx); },
  colorName: () => COLORS[state.color].name,
  dimsText: () => { const z = ctx.current.analysis.size; return `${z[0].toFixed(0)} × ${z[1].toFixed(0)} × ${z[2].toFixed(0)} mm`; },
  slug: () => slugify(state.spec.name),

  // Recompute everything from state and redraw.
  refresh({ animate = false } = {}) {
    const { mesh, textInfo } = buildModel(state.spec, ctx.imported);
    const analysis = analyze(mesh);
    const evaluation = evaluate(analysis, { printer: state.printer, material: state.material, infill: state.infill, textInfo });
    ctx.current = { mesh, textInfo, analysis, evaluation, price: pricing(evaluation, state) };
    const imported = state.spec.template === "imported";
    if (imported) ctx.viewer.setColorTurn(state.spec.params.turn);
    ctx.viewer.setColorMode(imported && ctx.hasColor() && state.showColor);
    ctx.viewer.showMesh(mesh, animate);
    for (const p of PANELS) if (p.render) p.render(ctx);
    ctx.save();
  },

  setSpec(spec, { animate = false, resetListing = false } = {}) {
    state.spec = sanitizeSpec(spec);
    if (resetListing) state.listing = { title: "", description: "", tags: "" };
    ctx.refresh({ animate });
  },

  // meshyTask: { id, prompt } when the mesh came from Meshy (needed to add colors later).
  // keepColor: a repair of the same model keeps its Meshy task and colors.
  async setImported(mesh, meshyTask = null, { keepColor = false } = {}) {
    ctx.imported = mesh;
    await blobStore.set("import", mesh);
    if (keepColor) return;
    state.meshyTask = meshyTask; state.showColor = false;
    await ctx.setColorBuffer(null);
  },
  hasColor: () => Boolean(ctx.colorBuffer),
  async setColorBuffer(buf) {
    ctx.colorBuffer = buf;
    ctx.viewer.setColorModel(buf ? await parseColorScene(buf) : null, state.spec.params.turn || 0);
    await blobStore.set("color", buf);
  },
  renderChat: () => designChat.render(ctx),

  // Open a saved project. `mesh` and `color` are its detailed model files from this browser, if any.
  async loadProject(p, { mesh = null, color = null } = {}) {
    const s = p.settings || {};
    replaceState({
      ...s, owner: state.owner, spec: p.spec, listing: p.listing || defaultState().listing, projectId: p.id,
      meshyTask: s.meshyTask || null, showColor: Boolean(s.showColor && color), latestPreview: null,
      chat: [{ role: "assistant", content: `Opened "${p.name}". Tell me what you'd like to change.` }]
    });
    ctx.imported = null;
    if (state.spec.template === "imported") {
      if (mesh) { ctx.imported = mesh; await blobStore.set("import", mesh); }
      else {
        state.spec = sanitizeSpec({ ...deepCopy(PRESETS.vase), text: state.spec.text });
        state.meshyTask = null;
        state.chat.push({ role: "assistant", content: "This project's detailed 3D model is stored only in the browser where it was made, so a vase is standing in for it here. Describe it again to rebuild it on this computer." });
      }
    }
    await ctx.setColorBuffer(ctx.imported && color ? color : null);
    ctx.viewer.setColor(COLORS[state.color].hex);
    ctx.viewer.setPrinter(PRINTERS[state.printer]);
    designChat.render(ctx); listing.render(ctx);
    ctx.selectTab("design");
    ctx.refresh({ animate: true });
  },

  // Clear this browser's copy of the current work (on sign out).
  async forgetLocalWork() {
    clearSavedState();
    await blobStore.set("import", null);
    await blobStore.set("color", null);
  },

  startOver() {
    const keep = { printer: state.printer, material: state.material, costs: state.costs, market: state.market, color: state.color, owner: state.owner };
    replaceState(keep);
    ctx.imported = null;
    designChat.render(ctx); listing.render(ctx);
    ctx.selectTab("design");
    ctx.refresh({ animate: true });
    library.markClean(ctx);
    $("#prompt").focus();
  }
};

async function boot() {
  // With accounts on, the app is only for signed-in users: everyone else goes to the login page.
  const [acct, feats] = await Promise.all([loadAccount(), features()]);
  if (acct.enabled && !acct.user) { location.replace("/login"); return; }
  ctx.features = feats;
  // This browser's saved work belongs to whoever used it last. Start fresh for someone new.
  if (acct.enabled && state.owner !== acct.user.id) {
    replaceState({ owner: acct.user.id });
    await blobStore.set("import", null);
    await blobStore.set("color", null);
  }
  const pristine = !state.projectId && state.chat.length <= 1 && JSON.stringify(state.spec) === JSON.stringify(sanitizeSpec(PRESETS.vase));
  try { await loadFont("assets/fonts/helvetiker_bold.typeface.json"); } catch { /* letters disabled */ }
  if (state.spec.template === "imported") {
    ctx.imported = await blobStore.get("import");
    if (!ctx.imported) { state.spec = sanitizeSpec(PRESETS.vase); state.meshyTask = null; }
  }

  ctx.viewer = createViewer($("#viewport"), { color: COLORS[state.color].hex });
  ctx.viewer.setPrinter(PRINTERS[state.printer]);
  if (ctx.imported && state.meshyTask) {
    const buf = await blobStore.get("color");
    if (buf) { try { ctx.colorBuffer = buf; ctx.viewer.setColorModel(await parseColorScene(buf), state.spec.params.turn); } catch { ctx.colorBuffer = null; } }
  }

  tabs.init(ctx, { onSelect: id => { if (id === "listing") listing.ensureListing(ctx); } });
  stage.init(ctx);
  designChat.init(ctx);
  designShape.init(ctx);
  designImport.init(ctx);
  color.init(ctx);
  check.init(ctx);
  price.init(ctx);
  listing.init(ctx);
  exportPanel.init(ctx);
  library.init(ctx);
  accountUi.init(ctx);

  $("#aboutBtn").onclick = () => $("#about").showModal();
  $("#aboutClose").onclick = () => $("#about").close();

  ctx.refresh({ animate: true });
  library.welcomeBack(ctx, pristine);
}

boot();
