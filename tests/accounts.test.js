// Accounts: sign up, sign in, sessions in httpOnly cookies, and each user only sees their own projects.
// Uses a fake account provider so tests never touch a real Supabase project.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

process.env.MESHY_API_KEY = ""; process.env.OPENAI_API_KEY = ""; process.env.ANTHROPIC_API_KEY = "";
process.env.AUTH_MAX_PER_15_MIN = "1000"; // this file makes many sign-ins from one address; the limit has its own test
const { createApp } = await import("../server/app.js");
const { createProjectStore } = await import("../server/db/projectStore.js");
const { fakeAuth } = await import("./mocks/fake-auth.js");

let server, base, dir, auth;
before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "it3d-acct-"));
  auth = fakeAuth();
  server = createApp({ store: createProjectStore(dir), auth }).listen(0);
  await new Promise(r => server.once("listening", r));
  base = `http://localhost:${server.address().port}`;
});
after(async () => { server.close(); await fs.rm(dir, { recursive: true, force: true }); });

// A tiny cookie-keeping client, like one browser.
function browser() {
  const jar = new Map();
  return async (p, { method = "GET", body, headers = {} } = {}) => {
    const r = await fetch(base + p, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { "Content-Type": "application/json", Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), ...headers }
    });
    for (const c of r.headers.getSetCookie()) {
      const [pair] = c.split(";"); const [k, v] = pair.split("=");
      if (/Max-Age=0/.test(c)) jar.delete(k); else jar.set(k, v);
    }
    r.cookies = r.headers.getSetCookie();
    return r;
  };
}
const project = name => ({ name, spec: { template: "vessel", name, params: {} }, settings: {} });

test("health and /me report accounts on, signed out", async () => {
  const b = browser();
  assert.equal((await (await b("/api/health")).json()).accounts, true);
  assert.deepEqual(await (await b("/api/auth/me")).json(), { enabled: true, user: null });
});

test("projects need a signed-in user", async () => {
  const r = await browser()("/api/projects");
  assert.equal(r.status, 401);
  assert.match((await r.json()).error, /Sign in/);
});

test("sign up sets httpOnly, SameSite cookies and signs you in", async () => {
  const b = browser();
  const r = await b("/api/auth/signup", { method: "POST", body: { email: "Ana@Example.com", password: "printer123" } });
  assert.equal(r.status, 201);
  assert.equal((await r.json()).user.email, "ana@example.com");
  assert.ok(r.cookies.length === 2 && r.cookies.every(c => /HttpOnly/.test(c) && /SameSite=Lax/.test(c) && /Path=\/api/.test(c)));
  assert.equal((await (await b("/api/auth/me")).json()).user.email, "ana@example.com");
});

test("weak passwords and bad emails are refused", async () => {
  const b = browser();
  assert.equal((await b("/api/auth/signup", { method: "POST", body: { email: "x@y.com", password: "short1" } })).status, 400);
  assert.equal((await b("/api/auth/signup", { method: "POST", body: { email: "x@y.com", password: "lettersonly" } })).status, 400);
  assert.equal((await b("/api/auth/signup", { method: "POST", body: { email: "not-an-email", password: "printer123" } })).status, 400);
});

test("wrong password gets a generic message", async () => {
  const b = browser();
  await b("/api/auth/signup", { method: "POST", body: { email: "ben@example.com", password: "printer123" } });
  const r = await browser()("/api/auth/signin", { method: "POST", body: { email: "ben@example.com", password: "wrongpass9" } });
  assert.equal(r.status, 401);
  assert.doesNotMatch((await r.json()).error, /exist|registered|found/i);
});

test("each account only sees and changes its own projects", async () => {
  const cy = browser(), dee = browser();
  await cy("/api/auth/signup", { method: "POST", body: { email: "cy@example.com", password: "printer123" } });
  await dee("/api/auth/signup", { method: "POST", body: { email: "dee@example.com", password: "printer123" } });
  const mine = await (await cy("/api/projects", { method: "POST", body: project("Cy's vase") })).json();
  await dee("/api/projects", { method: "POST", body: project("Dee's tag") });

  assert.deepEqual((await (await cy("/api/projects")).json()).map(p => p.name), ["Cy's vase"]);
  assert.deepEqual((await (await dee("/api/projects")).json()).map(p => p.name), ["Dee's tag"]);
  // Dee can't read, change or delete Cy's project, even knowing its id.
  assert.equal((await dee(`/api/projects/${mine.id}`)).status, 404);
  assert.equal((await dee(`/api/projects/${mine.id}`, { method: "PUT", body: project("hijacked") })).status, 404);
  assert.equal((await dee(`/api/projects/${mine.id}`, { method: "DELETE" })).status, 404);
  assert.equal((await (await cy(`/api/projects/${mine.id}`)).json()).name, "Cy's vase");
});

test("an expired access token is refreshed automatically", async () => {
  const b = browser();
  await b("/api/auth/signup", { method: "POST", body: { email: "eve@example.com", password: "printer123" } });
  auth.access.clear(); // every access token is now invalid, like after an hour
  const r = await b("/api/projects");
  assert.equal(r.status, 200);
  assert.ok(r.cookies.some(c => c.startsWith("it3d_at=") && !/Max-Age=0/.test(c)), "a new access cookie is set");
});

test("sign out ends the session", async () => {
  const b = browser();
  await b("/api/auth/signup", { method: "POST", body: { email: "fay@example.com", password: "printer123" } });
  await b("/api/auth/signout", { method: "POST" });
  assert.equal((await (await b("/api/auth/me")).json()).user, null);
  assert.equal((await b("/api/projects")).status, 401);
});

test("requests from another website are blocked", async () => {
  const b = browser();
  await b("/api/auth/signup", { method: "POST", body: { email: "gus@example.com", password: "printer123" } });
  const r = await b("/api/projects", { method: "POST", body: project("x"), headers: { Origin: "https://evil.example" } });
  assert.equal(r.status, 403);
});

test("email confirmation flow returns a message instead of a session", async () => {
  const dir2 = await fs.mkdtemp(path.join(os.tmpdir(), "it3d-acct2-"));
  const s = createApp({ store: createProjectStore(dir2), auth: fakeAuth({ confirmEmail: true }) }).listen(0);
  await new Promise(r => s.once("listening", r));
  const r = await fetch(`http://localhost:${s.address().port}/api/auth/signup`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "hal@example.com", password: "printer123" }) });
  const j = await r.json();
  assert.equal(j.needsConfirmation, true);
  assert.match(j.message, /confirmation link/);
  assert.equal(r.headers.getSetCookie().length, 0);
  s.close(); await fs.rm(dir2, { recursive: true, force: true });
});

test("design tools need a signed-in user when accounts are on", async () => {
  const b = browser();
  for (const p of ["/api/assistant/design", "/api/previews", "/api/meshy/preview"]) {
    const r = await b(p, { method: "POST", body: {} });
    assert.equal(r.status, 401, p);
    assert.match((await r.json()).error, /Sign in/);
  }
  await b("/api/auth/signup", { method: "POST", body: { email: "ivy@example.com", password: "printer123" } });
  // Signed in, the request gets past the login check (this test server has no AI keys, so 503).
  assert.equal((await b("/api/assistant/design", { method: "POST", body: {} })).status, 503);
});

test("the login page is served at /login", async () => {
  const r = await fetch(base + "/login");
  assert.equal(r.status, 200);
  assert.match(await r.text(), /id="loginForm"/);
});

test("forgot password answers the same whether or not the email has an account", async () => {
  const b = browser();
  await b("/api/auth/signup", { method: "POST", body: { email: "jo@example.com", password: "printer123" } });
  const known = await (await browser()("/api/auth/forgot", { method: "POST", body: { email: "jo@example.com" } })).json();
  const unknown = await (await browser()("/api/auth/forgot", { method: "POST", body: { email: "nobody@example.com" } })).json();
  assert.equal(known.message.replace("jo@example.com", "X"), unknown.message.replace("nobody@example.com", "X"));
  assert.ok(auth.resets.includes("jo@example.com"));
});

test("a reset link signs you in and lets you set a new password", async () => {
  await browser()("/api/auth/signup", { method: "POST", body: { email: "kai@example.com", password: "printer123" } });
  const link = auth.emailLinkSession("kai@example.com");
  const b = browser();
  const s = await b("/api/auth/session", { method: "POST", body: { accessToken: link.accessToken, refreshToken: link.refreshToken, expiresIn: 3600 } });
  assert.equal(s.status, 200);
  assert.equal((await s.json()).user.email, "kai@example.com");
  assert.equal((await b("/api/auth/password", { method: "POST", body: { password: "weak" } })).status, 400);
  assert.equal((await b("/api/auth/password", { method: "POST", body: { password: "newprinter9" } })).status, 200);
  assert.equal((await browser()("/api/auth/signin", { method: "POST", body: { email: "kai@example.com", password: "printer123" } })).status, 401);
  assert.equal((await browser()("/api/auth/signin", { method: "POST", body: { email: "kai@example.com", password: "newprinter9" } })).status, 200);
});

test("fake or expired email-link tokens are refused", async () => {
  const b = browser();
  const r = await b("/api/auth/session", { method: "POST", body: { accessToken: "made-up-token-123", refreshToken: "also-made-up-456" } });
  assert.equal(r.status, 401);
  assert.equal((await b("/api/auth/me").then(x => x.json())).user, null);
  assert.equal((await b("/api/auth/password", { method: "POST", body: { password: "newprinter9" } })).status, 401);
});

test("too many sign-in attempts are slowed down", async () => {
  const { config } = await import("../server/config.js");
  const saved = config.authMaxPer15Min;
  config.authMaxPer15Min = 3;
  const dir3 = await fs.mkdtemp(path.join(os.tmpdir(), "it3d-acct3-"));
  const s = createApp({ store: createProjectStore(dir3), auth: fakeAuth() }).listen(0);
  await new Promise(r => s.once("listening", r));
  config.authMaxPer15Min = saved;
  const url = `http://localhost:${s.address().port}/api/auth/signin`;
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "x@example.com", password: "guess1234" }) })).status);
  assert.deepEqual(codes, [401, 401, 401, 429, 429]);
  s.close(); await fs.rm(dir3, { recursive: true, force: true });
});
