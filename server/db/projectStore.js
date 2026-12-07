// Project storage in one JSON file (data/projects.json). Used when Supabase isn't set up,
// so teammates can run the app with no database. Every function takes the owner's id and
// only ever touches that owner's projects. Same interface as supabaseStore.js.
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

export function createProjectStore(dir) {
  const file = path.join(dir, "projects.json");
  let queue = Promise.resolve(); // serialize writes

  async function readAll() {
    try { return JSON.parse(await fs.readFile(file, "utf8")); }
    catch (e) { if (e.code === "ENOENT") return []; throw e; }
  }
  async function writeAll(items) {
    await fs.mkdir(dir, { recursive: true });
    const tmp = file + ".tmp";
    await fs.writeFile(tmp, JSON.stringify(items, null, 2));
    await fs.rename(tmp, file); // atomic replace
  }
  const mutate = fn => (queue = queue.then(async () => { const items = await readAll(); const out = fn(items); await writeAll(items); return out; }));
  const mine = owner => p => (p.owner ?? "local") === owner;
  const strip = ({ owner, ...p }) => p;

  return {
    // Summaries only, newest first.
    async list(owner) {
      return (await readAll()).filter(mine(owner))
        .map(({ id, name, createdAt, updatedAt }) => ({ id, name, createdAt, updatedAt }))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async get(id, owner) {
      const p = (await readAll()).find(x => x.id === id && mine(owner)(x));
      return p ? strip(p) : null;
    },
    create(data, owner) {
      return mutate(items => {
        const now = new Date().toISOString();
        const p = { id: crypto.randomUUID(), owner, ...data, createdAt: now, updatedAt: now };
        items.push(p); return strip(p);
      });
    },
    update(id, data, owner) {
      return mutate(items => {
        const i = items.findIndex(p => p.id === id && mine(owner)(p));
        if (i < 0) return null;
        items[i] = { ...items[i], ...data, id, owner, updatedAt: new Date().toISOString() };
        return strip(items[i]);
      });
    },
    remove(id, owner) {
      return mutate(items => {
        const i = items.findIndex(p => p.id === id && mine(owner)(p));
        if (i < 0) return false;
        items.splice(i, 1); return true;
      });
    }
  };
}
