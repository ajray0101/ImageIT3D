// Header account controls: who is signed in, My projects, and Sign out.
// With accounts on, the app is only reachable after signing in on /login.
import { $ } from "../core/utils.js";
import { account, signOut } from "../services/account.js";
import { flushAutosave } from "./library.js";

export function init(ctx) {
  const { enabled, user } = account();
  $("#account").hidden = !enabled || !user;
  if (!enabled || !user) return;
  $("#accountEmail").textContent = user.email;

  $("#signOutBtn").addEventListener("click", async () => {
    $("#signOutBtn").disabled = true;
    await flushAutosave(ctx); // don't lose the last few seconds of work
    await signOut();
    await ctx.forgetLocalWork();
    location.replace("/login?signedout=1");
  });

  // Any request that comes back "not signed in" means the session ended.
  window.addEventListener("it3d:signed-out", () => location.replace("/login?expired=1"), { once: true });
}
