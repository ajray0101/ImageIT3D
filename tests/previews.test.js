// The chat -> four previews -> Meshy build flow, against the mock OpenAI and Meshy servers.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createOpenAIMock } from "./mocks/openai-mock.js";
import { createMeshyMock } from "./mocks/meshy-mock.js";

const listen = app => new Promise(r => { const s = app.listen(0, () => r(s)); });
let servers = [], base, dir;

before(async () => {
  const openai = await listen(createOpenAIMock({ log: () => {} }));
  const meshy = await listen(createMeshyMock({ delayMs: 50, log: () => {} }));
  process.env.OPENAI_API_KEY = "mock"; process.env.OPENAI_BASE_URL = `http://localhost:${openai.address().port}/v1`;
  process.env.MESHY_API_KEY = "mock"; process.env.MESHY_API_BASE = `http://localhost:${meshy.address().port}/openapi`;
  process.env.ANTHROPIC_API_KEY = "";
  const { createApp } = await import("../server/app.js");
  const { createProjectStore } = await import("../server/db/projectStore.js");
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "it3d-prev-"));
  const app = await listen(createApp({ store: createProjectStore(dir) }));
  base = `http://localhost:${app.address().port}`;
  servers = [openai, meshy, app];
});
after(async () => { servers.forEach(s => s.close()); await fs.rm(dir, { recursive: true, force: true }); });

const post = (p, body) => fetch(base + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const chat = async (text, hasPreviews = false) => (await post("/api/assistant/design", { messages: [{ role: "user", content: text }], spec: null, hasPreviews })).json();

test("health reports OpenAI as the chat AI with previews on", async () => {
  const h = await (await fetch(base + "/api/health")).json();
  assert.equal(h.chatProvider, "openai");
  assert.equal(h.previews, true);
  assert.equal(h.meshy, true);
});

test("chat decides between talking, templates, previews, revisions and building", async () => {
  assert.equal((await chat("hmm")).action, "none");
  const tpl = await chat("a tall vase");
  assert.equal(tpl.action, "template");
  assert.equal(tpl.model.template, "vessel");
  const prev = await chat("a small dog sitting");
  assert.equal(prev.action, "preview");
  assert.match(prev.description, /dog/);
  assert.equal((await chat("make the ears bigger", true)).action, "revise");
  assert.equal((await chat("looks good, build it", true)).action, "build");
  assert.equal((await chat("build it", false)).action, "none", "can't build without previews");
});

test("design chat sends one validated image to the chat AI", async () => {
  const image = Buffer.from("sample image bytes").toString("base64");
  const response = await post("/api/assistant/design", {
    messages: [{ role: "user", content: "a small dog sitting", image: { mediaType: "image/png", data: image } }],
    spec: null, hasPreviews: false
  });
  assert.equal(response.status, 200);
  assert.match((await response.json()).reply, /uploaded image as a visual reference/);

  const invalid = await post("/api/assistant/design", {
    messages: [{ role: "user", content: "make a dog", image: { mediaType: "image/svg+xml", data: image } }]
  });
  assert.equal(invalid.status, 400);
});

test("blocked requests never reach the image AI or Meshy", async () => {
  const r = await chat("a pistol");
  assert.equal(r.action, "none");
  assert.match(r.reply, /can't make that/);
  assert.equal((await post("/api/previews", { description: "a nude statue" })).status, 422);
});

test("previews: a new sheet, then a revision of it", async () => {
  const first = await (await post("/api/previews", { description: "a small dog" })).json();
  assert.match(first.image, /^data:image\/png;base64,/);
  assert.deepEqual(first.layout, ["front", "left", "back", "right"]);
  const revised = await (await post("/api/previews", { description: "a small dog with a red hat", previous: first.image, change: "red hat" })).json();
  assert.match(revised.image, /^data:image\/png;base64,/);
  assert.notEqual(revised.image, first.image);
});

test("Meshy builds a colored model from four previews", async () => {
  const tiny = "data:image/png;base64," + Buffer.from("not really a png but valid base64").toString("base64");
  const start = await post("/api/meshy/multi", { images: [tiny, tiny, tiny, tiny] });
  assert.equal(start.status, 200);
  const { taskId, kind } = await start.json();
  assert.equal(kind, "multi");
  await new Promise(r => setTimeout(r, 120));
  const t = await (await fetch(`${base}/api/meshy/tasks/${taskId}?kind=multi`)).json();
  assert.equal(t.status, "SUCCEEDED");
  const glb = Buffer.from(await (await fetch(`${base}/api/meshy/tasks/${taskId}/model?format=glb&kind=multi`)).arrayBuffer());
  assert.equal(glb.subarray(0, 4).toString(), "glTF");
});

test("Meshy build rejects bad image input", async () => {
  assert.equal((await post("/api/meshy/multi", { images: [] })).status, 400);
  assert.equal((await post("/api/meshy/multi", { images: ["https://example.com/a.png"] })).status, 400);
  assert.equal((await post("/api/meshy/multi", { images: Array(5).fill("data:image/png;base64,AAAA") })).status, 400);
});
