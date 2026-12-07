# Architecture

## How data flows

```mermaid
flowchart LR
  Seller -->|chat, sliders, file, Meshy prompt| Spec[state.spec]
  Spec --> Build[geometry/build.js]
  Build --> Mesh[mesh + textInfo]
  Mesh --> Analyze[analysis/printability.js]
  Analyze --> Eval[checks, grams, hours]
  Eval --> Price[analysis/pricing.js]
  Mesh --> Viewer[viewer/viewer.js]
  Eval --> Panels[ui/*.js render]
  Price --> Panels
  Panels --> Export[services/exporter.js: zip]
```

Every change follows the same loop in `public/js/app.js`:

1. Something updates `state` (a slider, the chat, a loaded project).
2. `ctx.refresh()` rebuilds the mesh, analyzes it, evaluates the checks and works out the price.
3. Every UI module's `render(ctx)` runs, and the state is saved to localStorage.

Nothing else holds model data, so panels never get out of sync.

### Key objects

- **spec**: `{ template, name, params, text }`. Fully describes a model. Always pass it through `sanitizeSpec()` (`core/spec.js`) before use.
- **mesh**: `{ pos: Float32Array, idx: Uint32Array }` in millimeters, Y up. STL export converts to Z up for slicers.
- **ctx**: the shared context every UI module receives.

| `ctx` member | What it is |
| --- | --- |
| `state` | Everything the seller chose (see `core/state.js`) |
| `current` | `{ mesh, textInfo, analysis, evaluation, price }` for the current spec |
| `imported` | Source mesh for the imported template, or `null` |
| `features` | `{ meshy, assistant, projects }` from `GET /api/health` |
| `viewer` | `setPrinter()`, `setColor()`, `showMesh()` |
| `refresh()` | Recompute and redraw from `state` |
| `setSpec(spec, { animate, resetListing })` | Replace the model |
| `save()` | Persist state to localStorage |
| `selectTab(id)` | Switch steps: `design`, `check`, `price`, `listing`, `export` |
| `colorName()`, `dimsText()`, `slug()` | Display helpers |

### Server

```
Browser ──/api/health────────▶ server/app.js
        ──/api/meshy/*────────▶ routes/meshy.js ──▶ services/meshyClient.js ──▶ Meshy
        ──/api/assistant/*────▶ routes/assistant.js ──▶ services/anthropicClient.js ──▶ Claude
        ──/api/projects/*─────▶ routes/projects.js ──▶ db/projectStore.js ──▶ data/projects.json
```

Keys are read from `.env` in `server/config.js` and never sent to the browser. Each optional route answers `503` with a clear message when its key is missing, and the page hides the matching feature.

## API reference

| Method and path | Body | Returns |
| --- | --- | --- |
| `GET /api/health` | | `{ meshy, assistant, projects }` |
| `POST /api/meshy/preview` | `{ prompt }` | `{ taskId }` |
| `POST /api/meshy/refine` | `{ previewTaskId, texturePrompt }` | `{ taskId }` (adds colors to a generated model) |
| `GET /api/meshy/tasks/:id?kind=multi` | | `{ status, progress, thumbnail, error, formats }` |
| `GET /api/meshy/tasks/:id/model?format=glb` | | The model file |
| `POST /api/assistant/design` | `{ messages, spec, hasPreviews }` | `{ reply, action, model, description, change, name }` |
| `POST /api/previews` | `{ description, previous?, change? }` | `{ image, layout }`: a 2x2 sheet (front, left, back, right) |
| `POST /api/meshy/multi` | `{ images: [front, left, back, right] }` as data URLs | `{ taskId, kind: "multi" }` |
| `POST /api/assistant/listing` | listing details | `{ title, description, tags }` |
| `GET /api/auth/me` | | `{ enabled, user }` |
| `POST /api/auth/signup` | `{ email, password }` | `{ user }`, or `{ needsConfirmation, message }` |
| `POST /api/auth/signin` | `{ email, password }` | `{ user }` and session cookies |
| `POST /api/auth/signout` | | `{ user: null }` and clears cookies |
| `POST /api/auth/forgot` | `{ email }` | `{ message }` (same for every email) |
| `POST /api/auth/session` | `{ accessToken, refreshToken, expiresIn }` from an email link | `{ user }` and session cookies |
| `POST /api/auth/password` | `{ password }` (signed in) | `{ user, message }` |
| `GET /api/projects` | | `[{ id, name, createdAt, updatedAt }]` |
| `GET /api/projects/:id` | | Full project |
| `POST /api/projects` | `{ name, spec, settings, listing }` | Created project (201) |
| `PUT /api/projects/:id` | same as POST | Updated project |
| `DELETE /api/projects/:id` | | 204 |

Errors are always JSON: `{ "error": "Plain-language message" }`.

## Recipes

### Add a printer, material or marketplace

Add an entry to `PRINTERS`, `MATERIALS` or `MARKETS` in `public/js/config/catalog.js`. The dropdowns and calculations pick it up automatically.

### How a custom product gets made

1. `ui/design-chat.js` sends the conversation to `POST /api/assistant/design`. One optional PNG, JPEG or WebP image (up to 4 MB) can be attached to a seller turn; the route validates it and each provider converts it to its vision-image format. The chat AI (`server/services/llm.js`: OpenAI, else Claude) answers with an `action`: `none` (just talk or ask one question), `template` (built-in shape), `preview`, `revise` or `build`. The prompt is `server/prompts/design.js`.
2. `preview` / `revise` call `POST /api/previews`. OpenAI draws all four views on one 2x2 sheet (`server/prompts/previews.js`) so they show the same object; a revision edits the previous sheet instead of starting over. Sheets are stored in the browser's IndexedDB.
3. `build` (or the Build 3D model button) splits the sheet into four images in the browser (`services/previews.js`) and sends them to `POST /api/meshy/multi`, which runs Meshy's Multi-Image to 3D. The model comes back painted with the preview colors.
4. Without an OpenAI key, custom requests skip previews and go straight to Meshy's Text to 3D.

To test all of this without spending credits, run `npm run mocks` and point the app at the mock servers (instructions at the top of `tests/mocks/start.js`).

### Change what the app refuses to make

Edit the word lists in `public/js/config/content-rules.js`. The browser uses it for instant feedback, and the server imports the same file for the real check (`/api/meshy/preview` and `/api/assistant/design`), so one edit covers both. Add everyday products that contain a blocked word (like "bath bomb") to `SAFE_PHRASES`. Add a case to `tests/content.test.js` for every change. Meshy's own moderation (`moderation: true`) is a final layer after ours.

### How "Fix printability" works

The button on the Printability step (`public/js/ui/check.js`) runs two stages, then lists what it changed and what's left for the slicer, with an Undo:

1. **Mesh repair** for imported and Meshy models (`geometry/repair.js`): removes duplicate and zero-area faces, loose debris and non-manifold fins, then fills holes.
2. **Setting changes** (`analysis/autofix.js`, `planFixes`): adds a display base (`geometry/shapes/base.js`) when a model can't stand, scales anything too big to fit the printer, thickens thin walls, softens vessel flare and belly, and enlarges small letters. It re-checks after each round.

Every check in `evaluate()` has an `id` (`fit`, `watertight`, `walls`, `letters`, `overhang`, `contact`). To make a new check fixable, give it an id, add a rule in `planFixes`, and add advice for it in `leftoverAdvice`.

### Add a printability check

In `evaluate()` in `public/js/analysis/printability.js`, push another `{ l: "pass" | "warn" | "fail", t: "Short title", d: "What it means and how to fix it" }`. Any measurement it needs goes in `analyze()`. Add a test in `tests/geometry.test.js`.

### Add a product template

1. Add its parameters to `TEMPLATES` in `catalog.js` (label, unit, min, max, step, default). The sliders are generated from this.
2. Write `public/js/geometry/shapes/<name>.js` that returns `{ pos, idx, minWall, info }`. The mesh must be closed (watertight).
3. Register it in `BUILDERS` in `geometry/build.js`.
4. Optional: a preset in `PRESETS`, a placement for letters in `geometry/text.js`, keywords in `localDesigner()` (`services/assistant.js`).
5. Describe it in `server/prompts/design.js` so Claude can choose it.
6. `npm test` automatically checks every preset is watertight.

### Add a UI panel or section

1. Add markup to `public/index.html` (for a new step, add a tab button and a `tabpanel`).
2. Create `public/js/ui/<name>.js` exporting `init(ctx)` for event listeners and `render(ctx)` for drawing from `ctx.current` and `ctx.state`.
3. Import it in `app.js`, call `init` in `boot()`, and add it to `PANELS`.

### Add an API route

1. Create `server/routes/<name>.js` exporting an Express `Router`. Wrap async handlers in `asyncRoute()` and throw `userError(status, message)` for problems the user should see.
2. Mount it in `server/app.js`. If it's optional, add a flag to `/api/health`.
3. Call it from a module in `public/js/services/` using `api()` from `services/api.js`.
4. Add a test in `tests/server.test.js`.

### Accounts and security

- **The login page** (`public/login.html`, `public/js/login.js`) is the only place to sign in, create an account or reset a password. With accounts on, `app.js` sends anyone who isn't signed in there before the app loads, and any request that comes back 401 later (an ended session) does the same.
- **Autosave** (`public/js/ui/library.js`): every change goes through `ctx.save()`, which saves to the signed-in account 1.5 seconds after the last change. **My projects** lists, opens and deletes them. Without accounts, projects save to the local server only when you click Save project.
- **Per-person browser state:** the browser's copy of your work is tagged with your account id and cleared on sign out, so the next person on a shared computer starts fresh. Detailed 3D models (Meshy or imported) are kept in this browser per project; moving them to Supabase Storage is the next step.
- **Sign-up and sign-in** go through our server (`server/routes/auth.js`) to Supabase Auth (`server/auth/supabaseAuth.js`). Supabase stores and hashes passwords; this app never sees them after the request.
- **Sessions** are two httpOnly, SameSite=Lax cookies (`server/auth/session.js`), so JavaScript in the page can't read the tokens. Expired access tokens are refreshed automatically. State-changing requests from other websites are rejected by an Origin check.
- **Every project query is filtered by owner** in `server/db/supabaseStore.js`. The table also has Row Level Security rules (`supabase/schema.sql`) as a second lock, so a user can only reach their own rows even with the public key.
- **Email links:** confirmation and password-reset links land on `/login` with tokens in the address. The page sends them to `POST /api/auth/session`, which checks them with Supabase before setting the cookies. `POST /api/auth/forgot` answers the same way whether or not the email has an account.
- **Paid tools need an account:** with accounts on, `/api/assistant`, `/api/previews` and `/api/meshy` return 401 to anyone not signed in, and hourly limits count per account.
- **Limits:** sign-in and sign-up are rate limited, passwords need 8+ characters with a letter and a number, and wrong-password messages don't reveal whether an email has an account.
- **Tests** (`tests/accounts.test.js`) use a fake account provider (`tests/mocks/fake-auth.js`) and check that one account can't read, change or delete another's projects.

### Swap in a real database

Supabase is already supported (`server/db/supabaseStore.js`). For another database, write a store with the same five async functions, each taking the owner's id last: `list(owner)`, `get(id, owner)`, `create(data, owner)`, `update(id, data, owner)`, `remove(id, owner)`. Nothing else has to change. Put connection settings in `.env` and `.env.example`, and keep the JSON store working for teammates who don't run the database locally.

To store imported meshes in the library, send the mesh to the server separately (they can be several MB) and keep a reference in the project.
