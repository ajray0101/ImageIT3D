// Step 5: seller package download. (Saved projects live in ui/library.js.)
import { $ } from "../core/utils.js";
import { toSTL, buildPackage, downloadBlob } from "../services/exporter.js";
import { ensureListing } from "./listing.js";

function renderFiles(ctx) {
  const c = ctx.current, f = [
    [`${ctx.slug()}.stl`, `3D model, ${c.analysis.tris.toLocaleString()} triangles, Z-up, millimeters`],
    ["listing.txt", ctx.state.listing.title ? "Title, description and tags" : "Title, description and tags (auto-written if you skipped step 4)"],
    ["printability-report.txt", "Every check with fixes"], ["pricing.csv", "Cost breakdown and three price points"],
    ["specs.json", "Model settings to reopen or rebuild it"]
  ];
  if (ctx.state.spec.template === "imported" && ctx.hasColor()) f.splice(1, 0, [`${ctx.slug()}-color.glb`, "Full-color model for previews and listing photos (not for printing)"]);
  $("#fileList").replaceChildren(...f.map(([n, d]) => {
    const li = document.createElement("li"); li.innerHTML = "<code></code><span></span>";
    li.children[0].textContent = n; li.children[1].textContent = d;
    return li;
  }));
}

export function init(ctx) {
  const st = $("#exportStatus");
  $("#dlStl").addEventListener("click", () => {
    downloadBlob(`${ctx.slug()}.stl`, new Blob([toSTL(ctx.current.mesh, ctx.state.spec.name)], { type: "model/stl" }));
    st.textContent = `Saved ${ctx.slug()}.stl.`;
  });
  $("#dlZip").addEventListener("click", async () => {
    try {
      ensureListing(ctx);
      st.textContent = "Packing files…";
      const colorGlb = ctx.state.spec.template === "imported" && ctx.hasColor() ? ctx.colorBuffer : null;
      const blob = await buildPackage({ state: ctx.state, current: ctx.current, colorName: ctx.colorName(), dims: ctx.dimsText(), slug: ctx.slug(), colorGlb });
      downloadBlob(`${ctx.slug()}-seller-package.zip`, blob);
      st.textContent = `Saved ${ctx.slug()}-seller-package.zip.`;
    } catch (e) { st.textContent = e.message; }
  });
  $("#dlGlb").addEventListener("click", () => {
    if (!ctx.colorBuffer) return;
    downloadBlob(`${ctx.slug()}-color.glb`, new Blob([ctx.colorBuffer], { type: "model/gltf-binary" }));
    st.textContent = `Saved ${ctx.slug()}-color.glb.`;
  });
  $("#startOver").addEventListener("click", () => ctx.startOver());
}

export const render = renderFiles;
