// Run the app with FAKE accounts (in memory) to try the sign-in screens without Supabase.
//   npm run dev:accounts   then open http://localhost:3000
// Accounts and saved projects disappear when you stop it.
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { config } from "../../server/config.js";
import { createApp } from "../../server/app.js";
import { createProjectStore } from "../../server/db/projectStore.js";
import { fakeAuth } from "./fake-auth.js";

const dir = await fs.mkdtemp(path.join(os.tmpdir(), "it3d-fake-accounts-"));
createApp({ store: createProjectStore(dir), auth: fakeAuth() }).listen(config.port, () =>
  console.log(`ImageIT3D with FAKE accounts at http://localhost:${config.port} (nothing is saved for real)`));
