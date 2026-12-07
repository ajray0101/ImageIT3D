// Header account button and the sign-in / create-account dialog.
import { $ } from "../core/utils.js";
import { account, loadAccount, onAccountChange, signIn, signUp, signOut } from "../services/account.js";

let mode = "signin";

function setMode(m) {
  mode = m;
  const up = m === "signup";
  $("#authTitle").textContent = up ? "Create an account" : "Sign in";
  $("#authLede").textContent = up ? "Make a free account to save your products and open them from any computer." : "Sign in to save your products and open them from any computer.";
  $("#authSubmit").textContent = up ? "Create account" : "Sign in";
  $("#authPassword").autocomplete = up ? "new-password" : "current-password";
  $("#authHint").hidden = !up;
  $("#authSwitchText").textContent = up ? "Already have an account?" : "New here?";
  $("#authSwitch").textContent = up ? "Sign in" : "Create an account";
  $("#authStatus").textContent = ""; $("#authStatus").className = "status authstatus";
}

export function openSignIn(m = "signin") {
  setMode(m);
  $("#authPassword").value = "";
  $("#authDialog").showModal();
  $("#authEmail").focus();
}

function renderHeader({ enabled, user }) {
  $("#account").hidden = !enabled;
  $("#accountEmail").textContent = user ? user.email : "";
  $("#accountBtn").textContent = user ? "Sign out" : "Sign in";
}

export async function init(ctx) {
  onAccountChange(renderHeader);
  $("#accountBtn").addEventListener("click", async () => {
    if (account().user) { await signOut(); ctx.state.projectId = null; ctx.save(); }
    else openSignIn();
  });
  $("#authSwitch").addEventListener("click", () => setMode(mode === "signin" ? "signup" : "signin"));
  $("#authCancel").addEventListener("click", () => $("#authDialog").close());

  $("#authForm").addEventListener("submit", async e => {
    e.preventDefault();
    const email = $("#authEmail").value.trim(), password = $("#authPassword").value, st = $("#authStatus"), btn = $("#authSubmit");
    if (!email || !password) { st.textContent = "Enter your email and password."; return; }
    btn.disabled = true; st.className = "status authstatus"; st.textContent = mode === "signup" ? "Creating your account…" : "Signing in…";
    try {
      if (mode === "signup") {
        const r = await signUp(email, password);
        if (r.needsConfirmation) {
          st.className = "status authstatus ok"; st.textContent = r.message;
          setTimeout(() => { setMode("signin"); $("#authStatus").className = "status authstatus ok"; $("#authStatus").textContent = r.message; }, 0);
          return;
        }
      } else {
        await signIn(email, password);
      }
      $("#authPassword").value = "";
      $("#authDialog").close();
    } catch (err) {
      st.textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });

  const a = await loadAccount();
  // Landing here from a confirmation email: Supabase adds the result to the address.
  if (a.enabled && !a.user && /type=signup|access_token=|error_description=/.test(location.hash + location.search)) {
    const err = new URLSearchParams(location.hash.slice(1)).get("error_description");
    history.replaceState(null, "", location.pathname);
    openSignIn();
    $("#authStatus").className = err ? "status authstatus" : "status authstatus ok";
    $("#authStatus").textContent = err ? err.replace(/\+/g, " ") : "Your email is confirmed. Sign in to continue.";
  }
}
