// Server entry point: `npm start`
import { config, accountsEnabled } from "./config.js";
import { createApp } from "./app.js";

createApp().listen(config.port, () => {
  console.log(`ImageIT3D running at http://localhost:${config.port}`);
  console.log(accountsEnabled() ? "Accounts: on (Supabase)" : "Accounts: off. Projects save to the local data folder. Add the Supabase keys to .env for accounts.");
  if (!config.meshyKey) console.warn("MESHY_API_KEY is not set: the Generate with Meshy panel stays hidden.");
  if (!config.openaiKey) console.warn("OPENAI_API_KEY is not set: no previews" + (config.anthropicKey ? "; Claude handles the chat." : ", and the chat uses the built-in designer."));
});
