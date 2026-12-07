// Project storage in Supabase (table created by supabase/schema.sql). Uses the secret key,
// which bypasses Row Level Security, so EVERY query here also filters by owner. The table's
// RLS rules are a second lock behind this one. Same interface as projectStore.js.
import { createClient } from "@supabase/supabase-js";
import { userError } from "../middleware/asyncRoute.js";

const toProject = r => r && ({ id: r.id, name: r.name, spec: r.spec, settings: r.settings, listing: r.listing, createdAt: r.created_at, updatedAt: r.updated_at });
const check = ({ data, error }) => {
  if (error) { console.error("Supabase:", error.message); throw userError(502, "The database didn't respond. Try again."); }
  return data;
};

export function createSupabaseStore({ url, secretKey }) {
  const db = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const table = () => db.from("projects");
  return {
    async list(owner) {
      const rows = check(await table().select("id, name, created_at, updated_at").eq("owner", owner).order("updated_at", { ascending: false }).limit(200));
      return rows.map(r => ({ id: r.id, name: r.name, createdAt: r.created_at, updatedAt: r.updated_at }));
    },
    async get(id, owner) {
      return toProject(check(await table().select("*").eq("id", id).eq("owner", owner).maybeSingle()));
    },
    async create(data, owner) {
      return toProject(check(await table().insert({ ...data, owner }).select().single()));
    },
    async update(id, data, owner) {
      return toProject(check(await table().update({ ...data, updated_at: new Date().toISOString() }).eq("id", id).eq("owner", owner).select().maybeSingle()));
    },
    async remove(id, owner) {
      return check(await table().delete().eq("id", id).eq("owner", owner).select("id")).length > 0;
    }
  };
}
