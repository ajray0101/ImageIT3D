// Saved projects: autosave to your account, the "My projects" list, and the Export step's
// library section.
//   Accounts on:  every change is saved to the signed-in account a moment after you make it.
//   Accounts off: projects save to the local server only when you click "Save project".
// Detailed 3D models (Meshy or imported files) are kept in this browser, per project.
import { $ } from "../core/utils.js";
import { saveState } from "../core/state.js";
import { listProjects, getProject, createProject, updateProject, deleteProject } from "../services/projects.js";
import { blobStore } from "../services/storage.js";
import { account } from "../services/account.js";

const DELAY_MS = 1500;
let auto = false, lastSig = null, timer = null, queue = Promise.resolve();
let stored = { id: null, mesh: null, color: null }; // which local model files were last written

// ---- What gets saved ----
export function projectPayload(ctx) {
  const s = ctx.state;
  return {
    name: s.spec.name, spec: s.spec, listing: s.listing,
    settings: { color: s.color, printer: s.printer, material: s.material, infill: s.infill, market: s.market, costs: s.costs, notes: s.notes, meshyTask: s.meshyTask, showColor: s.showColor }
  };
}
const sig = ctx => JSON.stringify(projectPayload(ctx));
const modelKey = (kind, id) => `u:${account().user?.id || "local"}:${kind}:${id}`;

// Local copies of the detailed model for a project (too big for the database for now).
export async function loadModelFiles(id) {
  return { mesh: await blobStore.get(modelKey("import", id)), color: await blobStore.get(modelKey("color", id)) };
}
async function storeModelFiles(ctx, id) {
  if (ctx.state.spec.template !== "imported" || !ctx.imported) return;
  if (stored.id === id && stored.mesh === ctx.imported && stored.color === ctx.colorBuffer) return;
  await blobStore.set(modelKey("import", id), ctx.imported);
  await blobStore.set(modelKey("color", id), ctx.colorBuffer || null);
  stored = { id, mesh: ctx.imported, color: ctx.colorBuffer };
}

// ---- Save status in the header ----
function showState(text, error = false) {
  const el = $("#saveState");
  el.textContent = text;
  el.classList.toggle("err", error);
}

// Call after loading or resetting work, so it doesn't count as a change.
export function markClean(ctx) {
  lastSig = sig(ctx);
  clearTimeout(timer); timer = null;
  if (auto) showState(ctx.state.projectId ? "All changes saved" : "");
}

// Called on every state change (ctx.save).
export function changed(ctx) {
  if (!auto || sig(ctx) === lastSig) return;
  clearTimeout(timer);
  showState("Saving…");
  timer = setTimeout(() => saveNow(ctx), DELAY_MS);
}

// Save the current work to the account (or the local server). Saves run one at a time.
export function saveNow(ctx, { manual = false } = {}) {
  clearTimeout(timer); timer = null;
  queue = queue.then(async () => {
    const data = projectPayload(ctx), dataSig = JSON.stringify(data);
    if (!manual && dataSig === lastSig) return;
    try {
      let saved = null;
      if (ctx.state.projectId) {
        try { saved = await updateProject(ctx.state.projectId, data); }
        catch (e) { if (e.status !== 404) throw e; } // deleted elsewhere: save it as a new project
      }
      if (!saved) saved = await createProject(data);
      ctx.state.projectId = saved.id;
      saveState();
      lastSig = dataSig;
      await storeModelFiles(ctx, saved.id);
      if (auto) showState(sig(ctx) === lastSig ? "All changes saved" : "Saving…");
      if (manual) $("#libraryStatus").textContent = `Saved ${saved.name}.`;
      if ($("#projectsDialog").open) renderList(ctx);
      if (auto && sig(ctx) !== lastSig) timer = setTimeout(() => saveNow(ctx), DELAY_MS); // changed while saving
    } catch (e) {
      if (e.status === 401) return; // signed out: the account module sends you to the login page
      if (auto) { showState("Not saved. Retrying…", true); timer = setTimeout(() => saveNow(ctx), 10_000); }
      else $("#libraryStatus").textContent = e.message;
    }
  });
  return queue;
}

// Finish any pending save (before opening another project, starting over, or signing out).
export async function flushAutosave(ctx) {
  if (auto && (timer || sig(ctx) !== lastSig)) await saveNow(ctx);
  await queue;
}

// ---- My projects ----
const ago = iso => {
  const s = (Date.now() - new Date(iso)) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
};

async function renderList(ctx) {
  const list = $("#projectList"), st = $("#projectsStatus");
  try {
    const items = await listProjects();
    st.textContent = items.length ? "" : "No saved projects yet. Describe something in the chat to make your first one.";
    list.replaceChildren(...items.map(p => {
      const current = p.id === ctx.state.projectId;
      const li = document.createElement("li");
      if (current) li.className = "current";
      li.innerHTML = `<div><b></b><span></span></div><div class="actions"><button class="btn ghost" data-act="open"></button><button class="btn ghost" data-act="del">Delete</button></div>`;
      li.querySelector("b").textContent = p.name;
      li.querySelector("span").textContent = (current ? "Open now · " : "") + "Edited " + ago(p.updatedAt);
      const open = li.querySelector('[data-act="open"]');
      open.textContent = current ? "Keep editing" : "Open";
      open.onclick = () => (current ? $("#projectsDialog").close() : openProject(ctx, p.id));
      li.querySelector('[data-act="del"]').onclick = () => removeProject(ctx, p);
      return li;
    }));
  } catch (e) { st.textContent = e.message; }
}

async function openProject(ctx, id) {
  const st = $("#projectsStatus");
  st.textContent = "Opening…";
  try {
    await flushAutosave(ctx);
    const p = await getProject(id);
    const files = p.spec?.template === "imported" ? await loadModelFiles(id) : { mesh: null, color: null };
    await ctx.loadProject(p, files);
    stored = { id, mesh: files.mesh, color: files.color };
    markClean(ctx);
    $("#projectsDialog").close();
  } catch (e) { st.textContent = e.message; }
}

async function removeProject(ctx, p) {
  if (!confirm(`Delete "${p.name}"? This can't be undone.`)) return;
  try {
    await deleteProject(p.id);
    await blobStore.set(modelKey("import", p.id), null);
    await blobStore.set(modelKey("color", p.id), null);
    if (ctx.state.projectId === p.id) { ctx.state.projectId = null; saveState(); lastSig = null; }
    renderList(ctx);
  } catch (e) { $("#projectsStatus").textContent = e.message; }
}

export function openProjects(ctx) {
  const { user } = account();
  $("#projectsNote").textContent = user ? `Saved to ${user.email}.` : "Saved on this project server.";
  $("#projectsStatus").textContent = "Loading…";
  $("#projectList").replaceChildren();
  $("#projectsDialog").showModal();
  renderList(ctx);
}

// ---- Setup ----
export function init(ctx) {
  if (!ctx.features.projects) return;
  const { enabled, user } = account();
  auto = Boolean(enabled && user);

  $("#library").hidden = false;
  $("#myProjectsBtn").hidden = false;
  $("#myProjectsBtn").addEventListener("click", () => openProjects(ctx));
  $("#openProjects").addEventListener("click", () => openProjects(ctx));
  $("#projectsClose").addEventListener("click", () => $("#projectsDialog").close());
  $("#newProduct").addEventListener("click", async () => {
    await flushAutosave(ctx);
    ctx.startOver();
    $("#projectsDialog").close();
  });

  if (auto) {
    $("#libraryNote").textContent = `Everything you make is saved to your account (${user.email}) automatically.`;
    $("#saveProject").hidden = true;
    $("#openProjects").textContent = "My projects";
    // Save the last change before the page closes (only updates; new projects save after 1.5 s).
    addEventListener("pagehide", () => {
      if (!ctx.state.projectId || sig(ctx) === lastSig) return;
      fetch(`/api/projects/${encodeURIComponent(ctx.state.projectId)}`, { method: "PUT", keepalive: true, headers: { "Content-Type": "application/json" }, body: sig(ctx) });
    });
  } else {
    $("#saveProject").addEventListener("click", () => saveNow(ctx, { manual: true }));
  }
  markClean(ctx);
}

// Fresh sign-in on a new computer with nothing on screen yet: show their projects.
export async function welcomeBack(ctx, isPristine) {
  if (!auto || !isPristine) return;
  try { if ((await listProjects()).length) openProjects(ctx); } catch { /* not important */ }
}
