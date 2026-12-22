# FLP baseline record (F01, #136)

Recorded 30 October 2026. This is the starting point for PRD v1.1. It records what the existing playground does, not PRD acceptance.

## Revisions

| What | Revision | Evidence |
| --- | --- | --- |
| Reviewed commit | `98ef4bb` (`origin/master`, merge of #124) | `git rev-parse origin/master` |
| Deployed production | `98ef4bb`, 25 Sep 2026 | GitHub deployments API (`environment: Production`); `vercel ls` shows Ready production |
| Live URL | https://3d-playground-vert.vercel.app/ | README |

The deployed and reviewed revisions match. This is parity of commit only, not a check of behaviour on the deployment.

## Reproduce from a clean checkout

```bash
git worktree add --detach ../baseline origin/master
cd ../baseline
pnpm install --frozen-lockfile
pnpm test
pnpm build
```

Environment used: Node 22.22.3, pnpm 12.15.0, macOS. `engines.node` is `^20.19.0 || >=22.12.0`.

Results on `98ef4bb`:

- `pnpm install --frozen-lockfile`: succeeded with the lockfile unchanged.
- `pnpm test`: 43 files, 267 tests, all passed.
- `pnpm build` (route generation, `tsc --noEmit`, `vite build`): succeeded. One warning: `StudioStage` chunk is 1,033 kB minified (281 kB gzip). It is tracked by the renderer budget task #169.

Environment variables:

- `KV_REST_API_URL`, `KV_REST_API_TOKEN` (Upstash/Vercel KV). Optional: without them, `api/designs` and `api/waitlist` use memory, and seed looks still load.
- `CHROME_PATH`: optional, only for the still/OG bake scripts.
- No Supabase, auth or storage configuration exists yet (F08 #143, A01 #145).

Reproducibility gaps:

- `package.json` had no `packageManager` field, so the pnpm version was not pinned. Pinned to `pnpm@12.15.0` on 10 Nov 2026 (P4). pnpm 12 then writes its own binaries into `pnpm-lock.yaml`, which pnpm 10 can't read, but Vercel reads the field and installs with pnpm 12.15.0 (checked with a preview deployment of the P4 branch), and CI's `pnpm/action-setup` takes the version from it.

## Uncommitted work at audit time

The working copy on `flv/mockup-fidelity-studio` had 16 changed files of landing → studio handoff work (about 1.5k lines). It is preserved without reset as commit `155264c` on `flv/landing-handoff`. It is not merged.

On that branch `tsc --noEmit` passes. Two tests in `src/lib/landing-handoff.test.ts` fail with `sessionStorage is not defined`, because that test file needs a DOM environment. This failure is not on `master`, so it is a fix for that branch before it merges, not a baseline defect.

## Reusable capabilities (reuse and verify, do not rewrite)

| Capability | Where | PRD relevance / gap |
| --- | --- | --- |
| Canonical document: four panels (`front`, `back`, `left`, `right`); paint/graphic/text/art/pattern layers; strokes (brush/eraser/fill) | `src/lib/design-document.ts` | Base for schema v2 (#139). The current parsers return `null` and drop invalid layers silently, which v2 must replace with path errors. There is no `schemaVersion` and no pinned template ref. |
| Patterns `stripe`, `check`, `gradient` | `design-document.ts` | E10 #161 needs Solid/Stripes/Check as base presets |
| Command store / undo | `src/lib/design-commands.ts`, `editor-store.ts` | E01 #152, E09 #160 |
| Panel UV mapping and atlas painting | `panel-uv.ts`, `paint-atlas.ts`, `paint-layout.ts`, `tee-geometry.ts` | R01 #164, R02 #165 |
| 3D studio stage | `src/components/scene/StudioStage.tsx` | R03–R06 #166–#169 |
| Local draft and snapshots (browser storage) | `design-draft.ts`, `design-snapshots.ts` | Guest-only; is not account persistence. S05 #174 replaces it with owner-scoped recovery |
| Design board persistence: one KV key holding all designs with a revision counter | `designs-store.ts`, `designs-persist.ts`, `api/designs.ts` | Superseded by Supabase F08 #143 and S03 #172 |
| Publish → `/look/:id`, OG card, crawler rewrite | `routes/look.$lookId.tsx`, `api/og*.ts`, `vercel.json` | P01–P06 #179–#184; no revocation or pinned revision |
| Published-document sanitizing | `sanitizePublishedDocument` in `design-document.ts` | Input to P07 #185 |

## Paths to retire (F09 #144)

Guest publishing (`POST /api/designs` with no account), the vote endpoint (`/api/designs/:id/vote`, retired in V1: it answers 410 and votes are by account on `/s/:slug`), `routes/vote.tsx`, the board ranking (`rank-designs.ts`, `vote-board.ts`) and challenges. These stay as historical references (#75, #96, #108) and are not alpha acceptance.

## Follow-ups

`master` has no failing checks, so F01 needs no new defect issues. The open items are already tracked:

- Bundle size → #169.
- The landing-handoff test environment → fix on `flv/landing-handoff` before it merges.

## Renderer budgets (R06 #169)

Measured 30 October 2026 on `03f6f07` plus the #168 change (the WebGL guard adds about 1 kB). Production build served by `vite preview` (gzip on), Chrome on an Apple M3 laptop (16 GB, ANGLE Metal), viewport 1440×900 at DPR 2, cold cache, `/create?step=design` with the default garment.

### First load of the editor

| What | Transferred | Notes |
| --- | --- | --- |
| JS, all chunks for `/create` | 489 KiB gzip (1.77 MB minified) | 18 app chunks plus the 12 KiB Draco wrapper |
| ↳ `StudioStage` chunk (three.js, R3F, drei) | 269 KiB gzip (1,020 kB minified) | The only chunk over Vite's 500 kB warning |
| ↳ `index` (React, router) | 94 KiB gzip | |
| ↳ `supabase-client` | 54 KiB gzip | |
| ↳ `create` route | 25 KiB gzip | |
| Draco decoder (`draco_decoder.wasm`) | 188 KiB | |
| GLB | 907 KiB (`garment.glb`) | Preloaded by `Garment.tsx` for the default gown even when another garment is picked; `tee.glb` is 90 KiB |
| Textures | 5 KiB (five fabric PNGs) | |
| CSS + fonts | 9 KiB + 37 KiB | |
| **Total** | **≈1.6 MiB** | |

All JS in `dist/assets` (every route) was 492 KiB gzip; the largest chunk was `StudioStage` at 269 KiB. For today's figures see Budgets below.

### Editor frame time

600 `requestAnimationFrame` intervals on the design step, 3D pane 1001×1186 device px, idle orbit:

| Mode | Median | p95 | Max |
| --- | --- | --- | --- |
| Normal (vsync) | 16.7 ms | 16.8 ms | 16.8 ms |
| Uncapped (`--disable-gpu-vsync --disable-frame-rate-limit`) | 2.4 ms | 3.8 ms | 17.6 ms |

So the editor holds 60 fps with about 4× headroom on this machine. Headless Chrome; the uncapped figure is the useful regression signal.

### Drawing a stroke (A2, 10 Nov 2026)

The 2D panels and the tee each redraw the atlas for every point of a live stroke. Atlas work per frame, in Node on the development laptop (Apple silicon), for a tee with a stripe base and on each panel two images plus two paint layers of eight strokes, while a 40-point brush stroke grows on the front:

| Atlas | Before A2 | Full redraw after A2 | Live stroke, cached | 
| --- | --- | --- | --- |
| 512 px, new layer | 4,178 ms | 87 ms | 2.5 ms |
| 512 px, translucent top layer | 1,963 ms | 84 ms | 3.6 ms |
| 1024 px, new layer | — | 340 ms | 10.0 ms |
| 1024 px, translucent top layer | — | 341 ms | 14.8 ms |

Two changes, both pixel-identical (`atlas-goldens`, `stroke-cover.test.ts`, `live-atlas.test.ts`):
- **Each stroke covers each pixel once** instead of stamping a full disc every 0.7 px; opaque ink and erasers set a pixel outright, so the overdraw changed nothing but time.
- **What lies under a live stroke is cached at pen-down** (`createLiveAtlas`), so each frame copies it and draws only the stroke. It is always on (the `VITE_FLP_LIVE_STROKE_CACHE` switch was retired).

The numbers are atlas work only, before the canvas upload and the WebGL frame. Still to record: the same stroke on a real iPad, and frame time in the browser, both for the 1024 px decision (X1).

### Budgets

Refreshed 10 November 2026 (P4) on the P4 branch, which is `master` at `34808bf` plus the lazily loaded Web Vitals chunk (3 KiB). `master` alone is 531.2 KiB of JS, so the 492 KiB above is out of date: the studio overhaul (rc.6) moved code out of `StudioStage` and into shared chunks.

| Budget | Limit | Today | Enforced |
| --- | --- | --- | --- |
| All JS, gzip | 1320 KiB | 566.5 KiB (#372); 571.0 KiB with the graphics library (#373); 602.9 KiB with Pattern (beta) built in (16 Nov); 640.9 KiB with the Vote feed and layer panel (#401), about 648 KiB with the fabric, fill and stretch tools (17 Nov); 668.0 KiB with the polish and vote work (20 Nov); 684.6 KiB with panel zoom and Download image (27 Nov); 688.9 KiB locally with the share page's 3D view (#437, 27 Nov); 861.9 KiB locally with PostHog product analytics, about 170 KiB of it lazy and loaded only when `VITE_POSTHOG_KEY` is set (28 Nov); 885.8 KiB locally with the production downloads (M5, 30 Nov); 903.6 KiB on CI with the selection toolbar, the command palette and multi-select (#455–#457, 1 Dec); 926.6 KiB locally with the 2 Dec audit work (#459–#470); 940.8 KiB locally with share buttons, colourways, the My Studio gallery, the worn figure and remixing (#472–#476); 877.0 KiB locally after the 4 Dec trim; 888.0 KiB with the 5 Dec collaborator feedback (#487, #488, #489); 892.5 KiB with 3D thumbnails (#490); 844.0 KiB after the 6 Dec trim (P4); 856.2 KiB with the rest of the 6 Dec work merged (#492, #495, #497, #500); 869.9 KiB with #504 (`d82d67d`); 847.9 KiB after the second 6 Dec trim (the meshopt decoder, auth-js passkeys and Web3 and the flag-gated mood board and comments chunks left out, see `vite.config.ts`); 880.5 KiB with `VITE_FLP_TRIMS=true` and Trims anywhere (#517, 8 Dec; 857.2 KiB with flags off); about 2.6 KiB more with the Sentry SDK's loader (#522, 8 Dec). The SDK itself, 94 KiB, is a lazy chunk built only when `VITE_SENTRY_DSN` is set, as on beta, so CI (no DSN) doesn't count it; 877.2 KiB on master (`03e2744`), 867.4 KiB after the 9 Dec trim; 898.1 KiB locally with BVH picking on the garment (9 Dec, limit 915 KiB); 907.1 KiB with pattern import (Phase C) and its flags off, 955.2 KiB with `VITE_FLP_PATTERN_BUILD` and `VITE_FLP_PATTERN_IMPORT` on (9 Dec, limit 970 KiB); 964.0 KiB with flags off and 1122.5 KiB with beta's flags after the 11 Dec client feedback round (#548 to #555, 12 Dec, limit 1300 KiB); 1292.4 KiB with beta's flags on CI on master (`4b3e94f4`, 21 Dec), about 1300.9 KiB with colour blend areas (#615, 22 Dec, limit 1320 KiB) | CI `check` job, `scripts/check-budgets.mjs` |
| Largest JS chunk, gzip | 310 KiB | 155.7 KiB (the entry, 9 Dec; 161.9 KiB before the 9 Dec trim; 144.9 KiB on 6 Dec; 146.6 KiB on 4 Dec; was 173.2 KiB, `StudioStage`) | CI `check` job, `scripts/check-budgets.mjs` |
| GLB per garment template | 1.2 MiB | 1.19 MiB max (`coat.glb`, 1,214 KiB, with print UVs, 11 Nov; was `tailored.glb`, 1,149 KiB) | CI `check` job, `scripts/check-budgets.mjs` |
| Editor first load, all bytes over the wire | 2.0 MiB | 611 KiB (the tee editor, signed in, cold cache). Since M6 (30 Nov) fabric maps load only for the cloth a garment wears: from under 1 KiB (cotton) to 65 KiB (leather) per cloth (colour, roughness and, for eight, a grain normal map; 415 KiB for all sixteen), and none for a garment without a fabric, where all ten colour maps (57 KiB) used to load up front | CI browser tests, `e2e/budgets.spec.ts` |
| Each landing picture (`public/landing/*.webp`) | 40 KiB | 35.7 KiB max (the trailer's 720 px poster; 19.6 KiB at 480 px), the ten studio strip pictures 3–10 KiB each, the six showcase pictures 9–23 KiB each (19 Dec); was 15.4 KiB max (11 Dec). All but the trailer's poster load lazily | CI `check` job, `scripts/check-budgets.mjs` |
| The landing's "How it works" clip (`public/landing/*.mp4`) | 400 KiB | 60.8 KiB (20 s, 720 px, H.264, no sound; 11 Dec). Loads only when scrolled near, never under reduced motion until Play | CI `check` job, `scripts/check-budgets.mjs` (no clip since 19 Dec: the trailer replaced it) |
| The hero's trailer (`public/landing/trailer-*.mp4`), each encoding | 1400 KiB | AV1 1258.3 KiB, H.264 1294.6 KiB (29 s, 720 × 900, 30 fps, about 360 kbit/s, no sound; 19 Dec). A browser fetches one, after the page has loaded and when idle, never under reduced motion until Play; the poster is the first paint | CI `check` job, `scripts/check-budgets.mjs` |
| Editor frame time on a laptop-class GPU | p95 ≤ 16.7 ms (60 fps); uncapped p95 ≤ 8 ms | 16.8 / 3.8 ms (30 Oct) | Manual |
| Editor frame cost on CI (software WebGL), p95 of animation-frame callbacks | 8 ms | 1.1 ms (median 0.5 ms, 384 frames; first CI run of #344) | CI browser tests, `e2e/budgets.spec.ts` |

All limits live in `scripts/budgets.json`. Raising one is a deliberate change: update that file and this table in the same commit. On 12 Nov the all-JS limit went from 570 to 600 KiB. The first tester's feedback added about 32 KiB of real features: two-finger gestures, the selection toolbar, side shapes, the Create page, rankings, the template upgrade and the landing's real tee. The graphics library (#373) and shape editing (#374) then reached 571 and 570.3 KiB. Trimming that much would have meant dropping features. The largest-chunk and first-load budgets are unchanged and well inside their limits. The all-JS limit now has only about 7% headroom, not 15%. Lazy chunks count toward it as well, so a new route or library has to fit.

On 19 Dec the landing's hero became a 25–30 s trailer of the real studio (client review), so the trailer has its own ceiling, `landingTrailerKiB`, 1400 KiB per encoding, rather than the 400 KiB clip limit: thirteen steps of a full-width studio at a size that keeps its type readable on a phone take about 1.25 MiB in either AV1 or H.264. It doesn't touch first paint or LCP: the poster (20–36 KiB) is the hero's first paint, and the video's bytes are fetched only after `load`, when the browser is idle.

On 16 Nov the all-JS limit went from 600 to 640 KiB for Workflow 1 (pattern editing and the cloth drape). With `VITE_PATTERN_BETA=true`, as the e2e build sets it, all JS is 602.9 KiB. Every part of Pattern (beta) is a lazy chunk that loads only when a design uses it:
- the cloth worker, 6.9 KiB;
- the pattern templates, 4.2 KiB;
- the editor, 4.1 KiB;
- mesh storage, 2.7 KiB;
- the draped garment, 1.9 KiB;
- starting a pattern, 0.6 KiB.

The editor's first load and the largest chunk don't change. The new limit also covers the AI assist dialog (behind its own flag) and leaves about 6% headroom.

On 17 Nov the all-JS limit went from 640 to 664 KiB for the founder's second round of feedback: the editable landing demo (#399), reliable drag and drop (#400), the separate Vote feed and the layer panel (#401), the fabric picker and section fills (#402), and stretching one side with the re-baked tee (#403). Together they add about 19 KiB; with all of them the total is about 648 KiB. Each is either on the page it serves (the Vote feed, the landing's tee surface) or a small editor panel, and lazy chunks count toward this limit too, so trimming would mean dropping a requested feature. The largest chunk and the editor's first load stay well inside their own limits. The new limit leaves about 2.5% headroom over the expected total.

On 20 Nov the all-JS limit went from 664 to 680 KiB. CI measured 668.0 KiB after the polish and vote work: the signed-out studio path, structured feedback, head-to-head comparison, and the vote-signal client. Those pieces sit on the pages that use them (the studio, the share page, and Vote), and lazy chunks count toward this limit, so cutting 4 KiB would mean dropping one of them. The largest chunk stays inside its own limit. The new limit leaves about 12 KiB, roughly 1.8%, over the measured total.

On 27 Nov the all-JS limit went from 680 to 696 KiB. CI measured 684.6 KiB after zoom and pan on the flat panels and Download image (#438) were merged with the studio mode and UX review fixes (#435). The panel view maths, the zoom control and the export sheet sit in the studio, and lazy chunks count toward this limit, so lazy-loading them would not shrink the total. Cutting 4.6 KiB would mean dropping one of the two features. The largest chunk stays inside its own limit. The new limit leaves about 11 KiB, roughly 1.7%, over the measured total.

The share page's 3D view (#437) landed under that limit, with no raise of its own: 688.9 KiB measured locally, about 7 KiB under. Its viewer is a 2.0 KiB lazy chunk that loads only after the stills and reuses the studio's lazy chunks, plus about 1.5 KiB on the share route's own lazy chunk. Nothing new is eager.

On 28 Nov the all-JS limit went from 696 to 876 KiB for product analytics ([analytics.md](analytics.md)): 861.9 KiB measured locally. PostHog adds about 170 KiB gzip in three lazy chunks: the library (about 122 KiB), its session-replay recorder (about 47 KiB, bundled so that no script is loaded from PostHog and the CSP needs no script host) and the site's own wrapper (under 2 KiB). They load only when `VITE_POSTHOG_KEY` is set and the browser doesn't send Do Not Track or GPC, after the app has started, so the editor's first load and the largest chunk don't change, and a build without the key never fetches them. PostHog's slim build plus the needed extensions came to about the same size (its extension bundle repeats the core), so it wasn't used then; on 4 Dec it was, see below. The new limit leaves about 14 KiB, roughly 1.6%, over the measured total.

On 30 Nov the all-JS limit went from 876 to 900 KiB for the production downloads (M5): the 3D model (GLB), the spec sheet (PDF) and the pattern pieces (SVG and DXF), 885.8 KiB measured locally. They add about 23 KiB gzip, all of it in two lazy chunks that load on the first click of a download: three's `GLTFExporter` (10.4 KiB) and the export code itself (11 KiB: the pattern geometry, the SVG and DXF writers, the spec sheet and a small PDF writer), plus under 2 KiB for the buttons in the studio. The PDF writer is the studio's own because no PDF library fits: jsPDF is about 107 KiB gzip and pdf-lib about 200 KiB (and unreleased since 2022). The editor's first load and the largest chunk don't change. The new limit leaves about 14 KiB, roughly 1.6%, over the measured total.

On 1 Dec the all-JS limit went from 900 to 920 KiB for the editor work asked for that day: the selection toolbar beside a picked item (#455), the ⌘K command palette (#456) and multi-select with align, space evenly and one colour for all (#457). CI measured 903.6 KiB with all three; grouping, which follows, adds a little more. All of it is studio code that runs where it is used, and lazy chunks count toward this limit, so lazy-loading would not shrink the total; trimming 4 KiB would mean dropping one of them. The editor's first load and the largest chunk stay well inside their own limits. The new limit leaves about 16 KiB, roughly 1.8%, over the measured total.

On 2 Dec the all-JS limit went from 920 to 940 KiB for the round of work from that day's outside audit, merged together: copying whole selections (#459), the beta-pass fixes (#461), studio copy that follows the garment (#464), the studio polish (#465), share cards (#466), pattern and graphic colour (#467), uploads with a print-resolution check, an uploads tray, background removal and SVG (#468), the one-side workspace and phone tool bar (#469) and the hint and Pattern fixes (#470). Together they measured 926.6 KiB locally. Share cards and background removal are already their own lazy chunks, and lazy chunks count toward this limit, so splitting would not shrink the total. The editor's first load and the largest chunk stay inside their own limits. The new limit leaves about 13 KiB, roughly 1.4%, over the measured total.

Later on 2 Dec the all-JS limit went from 940 to 960 KiB for the next round, merged together: share buttons, readable links and Runway (#472), colourways (#473), remixing (#474), the My Studio gallery and version pictures (#475) and the figure saved with a design (#476). Together they measured 940.8 KiB locally. Version pictures load only when history opens, and lazy chunks count toward this limit, so splitting would not shrink the total. The editor's first load and the largest chunk stay inside their own limits. The new limit leaves about 19 KiB, roughly 2%, over the measured total.

On 4 Dec the all-JS limit came down from 960 to 887 KiB after a trim with no change in behaviour: 953.4 KiB before, 877.0 KiB after, measured locally. Three cuts:
- **The browser's Supabase client is the auth client alone** (`@supabase/auth-js`, the same version supabase-js uses). The browser only signs in and keeps a session; its data goes through `/api`. So Postgres, Realtime and Storage clients were never used there: about 30 KiB, all of it in the entry.
- **PostHog's slim build with only the extensions its settings use** (flags, autocapture with dead clicks and pageviews, replay), in `src/lib/posthog-bundle.ts`. Imported statically there, the bundler keeps only those extensions; through `import()` it kept the whole extension bundle, which is why the 28 Nov try came out the same size. The PostHog chunks went from 174 to 128 KiB, about 46 KiB less. It sends the same requests as before (checked against a stubbed PostHog host).
- **three.js left the entry.** The panel UVs read one number from `tee-geometry.ts`, which pulled all of three (about 100 KiB) into every page's first download. That number now has its own module. Pages without a 3D view (Vote, My Studio) no longer load three at all.

The landing's entry went from 176.3 to 146.6 KiB, and its first download (the entry and its preloads) from 328.5 to 199.0 KiB. A cold load of Vote fell from 350 to 221 KiB of JS, My Studio from 365 to 235 KiB, the editor (`/create`) from 643 to 612 KiB and the landing with its 3D tee from 550 to 518 KiB. The largest chunk is now the entry, at 146.6 KiB. The new limit leaves about 10 KiB, roughly 1.1%, over the measured total.

On 6 Dec the all-JS limit went from 887 to 895 KiB for the 5 Dec collaborator feedback. Master with share and studio chrome (#487, #488) was 885.8 KiB. The drag path and outline rules for the 3D view (#489) add 2.2 KiB, giving 888.0 KiB measured locally: one-mark redraws in `createLiveAtlas`, the half-size draft atlas, and the active-side outline timing. The rest of the room is for 3D thumbnails (#490) and the avatars (#491), still open. Trimming 1 KiB would have meant dropping the cached drag path, which takes a drag's p95 at 4× CPU throttle from 53–78 to 17–28 ms in the production build.

Later on 6 Dec the all-JS limit came down from 895 to 858 KiB after a trim with no change in behaviour (P4): master with 3D thumbnails (#490) was 892.5 KiB, and after the trim 844.0 KiB, measured locally. Three cuts:
- **three.js keeps only the classes the app draws.** React Three Fiber's `<Canvas>` calls `extend(THREE)`, which keeps every class in three.js. A small Rolldown plugin in `vite.config.ts` rewrites that call to the nine classes the app and its drei components render (`src/lib/three-catalogue.ts`), in the build and in the dev server's pre-bundle alike. `three-catalogue.test.ts` scans the source and drei for elements and fails on one left out. The three.js core chunk went from 96.8 to 59.3 KiB.
- **One first-load chunk.** Rolldown put modules the entry shares with lazy routes into 16 small common chunks that every page loaded first anyway. They are now one chunk (`firstLoadChunk` in `vite.config.ts`), which also saves their gzip headers and lost dictionaries: about 9 KiB of all JS.
- **The editor store left the entry.** The app shell touched the store at startup (analytics, the account-change reset, sign-out) and the `/create` route check imported guest adoption, so the store, the document model, templates and the graphics catalogue were in every page's first download. The shell now reaches the store through `src/lib/editor-store-handle.ts` once a page that edits has loaded it.

First download (the entry and what it imports, then the route's chunk and its imports), gzip, before → after: the entry 201.9 → 144.9 KiB; the landing 217.3 → 159.9 KiB; Vote 222.2 → 176.9 KiB; a share page 220.9 → 175.5 KiB; My Studio 237.1 → 232.4 KiB; the editor (`/create`) 621.1 → 575.5 KiB. The largest chunk is still the entry, at 144.9 KiB. The new limit is the measured total plus about 15 KiB, roughly 1.7%, on purpose: it leaves room for the PRs open that evening, 3D trims (#492, about 3 KiB) and the this-or-that matchups (#493, about 9 KiB, lazy), which together would bring the total to about 856 KiB. Once they land, bring the limit back to the new total plus about 5 KiB.

At the end of 6 Dec the all-JS limit went from 858 to 870 KiB, still well under the 895 KiB the owner approved earlier that night. Real features landed after the trim: 3D trims (#492), the feedback widget (#495, about 2.3 KiB), the accessibility pass (#497) and the thumbnail fix (#500). Measured locally after merging them: 856.2 KiB, and about 860 KiB once the avatars (#491) land, which takes master past the old limit. The feedback widget had put the editor store back into every page's first download (the entry went from 144.9 to 198.8 KiB); it now reads the store through `editor-store-handle.ts`, which brings the entry back to 150.3 KiB and costs about 2 KiB of all JS, as the store's modules are a chunk of their own again. Presentation framing (#499, about 2.5 KiB) and print fidelity (#501, about 0.3 KiB) were also queued, along with the sketch start (#496) and the this-or-that matchups (#493), both behind flags that are off and adding about 0 KiB each. Each of these would have failed 858 by a few hundred bytes. The new limit covers that queue with roughly 7 KiB, about 0.8%, to spare.

On 8 Dec 2026 the all-JS limit went from 870 to 885 KiB, with the owner's approval, for Trims anywhere (#517). `VITE_FLP_TRIMS=true` is now set for beta, so the flags-on build is what ships. On master with #518 (GLB trims and pocket prints) plus #517, it measures 880.5 KiB locally; with flags off, 857.2 KiB. Trims anywhere's own code is about 21 KiB gzip with the flag on: the 3D trims 9.5, the overlay on the sides 3.1, the Trims tool 3.0, the trims block in the first load 2.2, export about 2, Layers and the selection bar about 1. Lazy-loading moves this out of the first download but not out of this total, which counts every chunk. Merging its chunks saved 0.3 KiB and tightening the code about 0.9 KiB. A savings pass is planned after the Tuesday 8 Dec collaborator call to bring all JS back under 870 KiB, with the trims flag on, and the limit back down with it.

On 9 Dec the limit stayed at 885 KiB for fabric import (#529). Its zip reader (7.6 KiB gzip) is a lazy chunk built only when `VITE_FABRIC_IMPORT=true`, like the mood board's, so with the flag off (as CI builds, and as beta runs for the reader's first 24 h) all JS measures 880.8 KiB locally with size grading (#528) merged; with the flag on, 888.5 KiB. Turning the flag on for beta therefore needs the owner's call: raise the limit to about 895 KiB, or do the planned savings pass first. After the savings pass below (#531), master measures 872.3 KiB with the flag off and 880.5 KiB with it on; the sampling-draft spec sheet (#530) adds about 6.5 KiB, which would put a flag-on build near 887 KiB, so the owner's call still stands once both land.

On 9 Dec 2026 a savings pass with no change in behaviour took all JS from 877.2 to 867.4 KiB, measured locally with the CI check job's flags (no `VITE_` flags beyond the Supabase URL, key and contact address), about 9.8 KiB less. The limit stays at 885 KiB: the three PRs open that day (link-only sharing, fabric import and the sampling-draft spec sheet, about 11.8 KiB together) would bring the total to about 879 KiB rather than 889. Two cuts:
- **The AI suggestion's chunks are left out unless `VITE_AI_ASSIST=true`** (877.2 → 873.6 KiB, 3.6 KiB). The pattern editor's AI panel (`AiAssist`), My Studio's "Start from a sketch" (`StartFromSketch`) and their shared client (`ai-assist.ts`) were lazy chunks gated only at render, so every build carried them. Both `lazy()` sites now read the env var literally, as the mood board and matchups do. The AI suggestion is off on beta (no Anthropic key, `decisions.md`, 17 Nov), so nothing a visitor sees changes; a build with the flag on is the same as before.
- **Supabase's auth client keeps only the methods the browser calls** (873.6 → 867.4 KiB, 6.2 KiB, all of it in the entry). The site signs in with an emailed code and otherwise reads, refreshes and ends the session, so the other ways to sign in, account changes, MFA, recovery codes, passkeys, the OAuth server and every admin method but `signOut` are stubbed by `browserAuthOnly` in `vite.config.ts`; the list is `src/lib/auth-js-trim.ts`. A call into one throws "left out of this build". `auth-js-trim.test.ts` checks every listed method exists once in the installed auth-js, that nothing kept calls one, and that no browser code calls one. Checked by hand on a preview build against local Supabase: email-code sign-in, the session and sign-out work as before.

The entry, which every page loads first, went from 161.9 to 155.7 KiB. Not done, as too risky for the saving: stripping comments and indentation from three.js's GLSL strings (about 1.4 KiB), and dropping PostHog's heatmaps and web-vitals extensions (heatmaps can be switched on from the PostHog project, so leaving them out could change what beta records). Gating PostHog's own chunks (about 124 KiB) on `VITE_POSTHOG_KEY` was not considered: beta sets the key, so it would shrink only CI's figure, not what ships.

Later on 9 Dec the all-JS limit went from 885 to 900 KiB, with the owner's approval, so fabric import can be turned on for beta (`VITE_FABRIC_IMPORT=true`) alongside the sampling-draft spec sheet (#530). Master measured 880.8 KiB with fabric import, link-only sharing and size grading merged and the flag off, and 888.5 KiB with it on; the spec sheet adds about 6.5 KiB and the savings pass (#531) takes off about 9.8 KiB, so the flags-on build should sit near 885 KiB, leaving about 15 KiB, roughly 1.7%, of headroom.

On 9 Dec the all-JS limit went from 900 to 915 KiB, with the owner's approval ("If the 900 budget needs to be increased, feel free to do it"), for faster picking on the garment (`src/lib/mesh-bvh.ts`, `three-mesh-bvh`). It adds about 16 KiB gzip to the studio's 3D chunk: 898.1 KiB measured locally with it, against about 882 KiB without. Every tap, drag and hover over the cloth used to test every triangle. On a 52k-triangle garment that was 1.7 ms a raycast on a desktop in Node, and many times that on a phone, on every pointer move. With the tree it is under 0.01 ms, after an 18 ms build once per shape. The new limit leaves about 17 KiB, roughly 1.9%, of headroom.

On 9 Dec 2026 (late) the all-JS limit went from 915 to 970 KiB, with the owner's approval, for pattern import (2D-to-3D Phase C), so it can be turned on along with Pattern build, which it lives in. Measured locally on this branch with master merged (BVH picking included): 907.1 KiB with the CI check job's flags (both off), 928.3 KiB with `VITE_FLP_PATTERN_BUILD=true`, and 955.2 KiB with `VITE_FLP_PATTERN_IMPORT=true` as well. What Phase C adds:
- **Constrained triangulation in every build** (Delaunator, Constrainautor and their robust predicates): about 7.9 KiB gzip, in the drape's own chunk. The meshing it replaces was a few hundred bytes.
- **The import itself, about 26.3 KiB gzip, one lazy chunk** (`PatternImport`) loaded on the first click of "Import pattern" and built only when `VITE_FLP_PATTERN_IMPORT=true` (the `lazy()` site reads the env var literally): `dxf-parser` 8.4 KiB, the SVG and DXF readers, the curve fitting, role and seam suggestions and the panel.
- **Pattern build** (already behind its flag, not counted by an earlier limit): about 21 KiB.

The editor's first load and the largest chunk don't change. The new limit leaves about 15 KiB, roughly 1.5%, over the flags-on total.

Turning flags on later is not covered and needs its own decision on this budget: the matchups add about 12 KiB gzip and the sketch start about 46 KB minified once their code is no longer dead.

On 9 Dec 2026 the all-JS limit went from 900 to 940 KiB, with the owner's approval, for drawing on paper ("Use a photo" in Draw a garment, behind `VITE_FLP_PAPER_CAPTURE`; `decisions.md`, 9 Dec), measured locally on master (`8f0a0ad`) plus the change:
- **Flags off, as CI builds: 880.7 KiB**, the same as master. Both `lazy()` sites in `SketchStudio.tsx` read the flags literally, so none of the capture code is built.
- **`VITE_FLP_SKETCH=true`: 903.0 KiB.** This is Draw a garment with the wider interpreter (trousers, shorts, unmirrored outlines) and the photo underlay.
- **Both flags on: 926.6 KiB.** Paper capture adds about 23.6 KiB, all of it in lazy chunks that load only when someone picks a photo or downloads the sketch sheet:
  - the trace worker, 17.7 KiB (`js-aruco2` marker detection, the homography, the tracer and the curve fit);
  - the photo panel, 2.2 KiB;
  - the worker's client, 0.9 KiB;
  - the sheet PDF, 0.8 KiB, which reuses the studio's own PDF writer;
  - about 1.4 KiB of buttons in Draw a garment.

OpenCV.js (about 3 MB gzip) was ruled out for this reason. `js-aruco2` is patched (`patches/js-aruco2@2.0.0.patch`) to export through `module.exports`; it set `this.AR` before, which Rolldown can't bundle. The largest chunk is still the entry, at 157.0 KiB, and the editor's first load doesn't change. The new limit is the both-flags total plus about 13 KiB, roughly 1.4%.

When paper capture met the BVH picking on master (9 Dec), the limit went to 960 KiB. The two together measured 897.6 KiB locally with the flags off and 943.6 KiB with `VITE_FLP_SKETCH` and `VITE_FLP_PAPER_CAPTURE` on, so 960 KiB keeps about 16 KiB of headroom on the flags-on build.

When pattern import joined paper capture and BVH picking on master (9 Dec), the limit went to 1015 KiB, with the owner's approval to raise it. All three measured 907.1 KiB locally with the flags off. With `VITE_FLP_SKETCH`, `VITE_FLP_PAPER_CAPTURE`, `VITE_FLP_PATTERN_BUILD` and `VITE_FLP_PATTERN_IMPORT` all on, they measured 1001.1 KiB. So 1015 KiB lets every 2D-to-3D input be turned on together, with about 14 KiB of headroom. The largest chunk stays the entry, at 156.9 KiB.

On 10 Dec 2026 the limit went from 1015 to 1080 KiB, with the owner's approval, when paper capture, Pattern build and pattern import were turned on for beta. The 1015 KiB figure measured the new flags against an otherwise flags-off build, but beta also runs the shoot, This or that, trims, community and fabric import. With beta's flags as they stood that morning, all JS measured 992.5 KiB; with the three new flags on as well, 1064.3 KiB (flags off: 907.1 KiB). From the same day the Beta flags journey also runs `check-budgets.mjs` on the build it tests, so the limit is checked against what beta ships and not only against the flags-off build.

On 10 Dec 2026 (late) the limit went from 1080 to 1100 KiB, with the owner's approval ("Yes, raise it"), for the beta audit fixes (#546). Built locally with beta's flags (`E2E_FLAGS=beta`): master (`3d31136`) measured 1062.7 KiB, and the audit branch 1081.5 KiB (CI: 1083.5 KiB). The 18.8 KiB is the fixes themselves:
- the studio route, 4.4 KiB: guest onboarding, the phone tool bar, and per-tool Retry boundaries;
- the Ranking and My Studio tiles, 3.2 KiB;
- the export, 2.5 KiB: allowance by edge, balance notches and cut labels;
- the entry, 2.0 KiB: the chunk-skew reload check, deferred PostHog and Sentry span scrubbing;
- the rest, under 2 KiB each: the garment loader, the editor store's guest draft, the pattern editor's typed lengths and the `/look` page, now its own lazy chunk.

The server-drawn share card's libraries (`@resvg/resvg-wasm`, `opentype.js`, `jpeg-js`) are server-only and add nothing here. The largest chunk stays the entry, at 159.5 KiB, and the editor's first load is unchanged. 1100 KiB leaves about 17 KiB, roughly 1.5%, over beta's build.

On 11 Dec 2026 the limit went from 1100 to 1300 KiB, with the owner's approval ("If the limit needs to be significantly increased, do it"), for the client feedback round (#548 to #554). Draw a garment (#548) and the flat-side clipping (#549) together passed 1100 KiB on beta's build; with the stored outlines moved to on-demand data it measured 1097.4 KiB, leaving about 3 KiB for five more pull requests of features (grouped panels, the phone layout, 3D resize handles and trims, the landing strip). This limit counts every chunk, lazy ones included, so it grows with the feature set. What a visitor downloads up front is guarded separately by the largest-chunk limit (310 KiB) and the editor first-load limit (2.0 MiB), and both are unchanged. Measured on the combined branch with all six of the round's pull requests merged (#549 to #554 on top of #548 and #555, 12 Dec, `scripts/check-budgets.mjs` locally): **1122.5 KiB with beta's flags** (`E2E_FLAGS=beta`'s set, as CI's Beta flags job builds), 964.0 KiB with every flag off (CI's check job); largest chunk 162.9 / 161.8 KiB. That leaves about 177 KiB, roughly 14%, under the 1300 KiB limit on beta's build.

On 22 Dec 2026 the limit went from 1300 to 1320 KiB, with the owner's approval ("Raise to 1320"), for this round's features: the Patterns step, the gradient base, colour blend areas, the dark theme and sign-up on save and exit. With them merged, master measured 1292.4 KiB with beta's flags on CI (`4b3e94f4`, after #613's dead-code removal), and colour blend areas (#615) add about 8.5 KiB: about 1300.9 KiB, measured as master's CI figure plus the branch's difference in a local build with beta's flags (a local build runs about 188 KiB under CI's, but the difference between two builds matches CI's). #615 was first 10 KiB; before raising, it was trimmed to 8.5 KiB without dropping anything users see (shared handle code, CSS instead of inline styles, the 3D handles in the studio's existing lazy chunk, a simpler trim search). The new limit leaves about 19 KiB, roughly 1.5%, of headroom on beta's build. The largest-chunk (310 KiB) and editor first-load (2.0 MiB) limits are unchanged.

The browser budgets run in the CI browser shards against the production build:
- **First load** reloads the editor of a new tee with the cache cleared and switched off. It then adds up every response's encoded size from the Chrome DevTools Protocol (`Network.loadingFinished`), headers included. That covers what the tee editor loads, including Supabase calls. It is lower than the 1.6 MiB above because the default gown is no longer preloaded on the editor.
- **Frame cost** times each `requestAnimationFrame` callback while the camera is dragged back and forth on Preview & Publish. That is the CPU work three.js and React Three Fiber do per frame (scene traversal, uniforms, draw calls). The GPU work runs after the callback, even with CI's software WebGL, so this is not a frame rate. The CI limit is about 7× the measured p95, enough to ignore runner noise but still catch a per-frame CPU regression such as rebuilding geometry or redrawing the atlas on every frame. The drag is four sweeps of ten pointer moves, about 130 frames. It ran at thirty moves a sweep until Dec 2026, but each move waits about three frames for CI's software GPU (200–420 ms a frame, by runner CPU), so the drag alone took 75–155 s. The laptop frame-time row stays a manual check.

Cheap wins, not done here: drop the default-gown `useGLTF.preload` on the editor (saves ~900 KiB when another garment is chosen), and split `@supabase/supabase-js` out of the first paint.

## Save and public-page timing (S04 #173, P04 #182)

Measured 31 October 2026 with `e2e/measure.spec.ts` (`MEASURE=1`). Production build served by `pnpm preview` (API through the same middleware), local Supabase, headless Chromium on an Apple M3 laptop. Run it against any environment:

```bash
pnpm build && pnpm preview --port 5399
MEASURE=1 E2E_BASE_URL=http://localhost:5399 pnpm exec playwright test measure
```

| Measure | Result | Target | Status |
| --- | --- | --- | --- |
| Save acknowledgement (save request sent → response), 25 autosaves | p50 134 ms, p95 255 ms, max 291 ms | p95 ≤ 2 s | Met |
| Edit → "Saved to cloud" as seen, 5 edits | p50 2.36 s, max 2.75 s | 2 s quiet period by design, plus the acknowledgement | As designed |
| ↳ of which edit → save request (the quiet period) | p50 1.86 s | 2 s debounce | As designed |
| First public image, Fast 3G (562 ms RTT, 1.44 Mbit/s), cold cache, 390×844 | 4.6 s → **2.14 s** | ≤ 3 s | **Met** (#182, 31 Oct) |
| First public image, Fast 3G, 1366×768 | 4.1 s → **2.13 s** | ≤ 3 s | **Met** |
| First public image with five views (#179), Fast 3G, 390×844 | **2.14 s** | ≤ 3 s | **Met** (1 Nov) |
| First public image with five views (#179), Fast 3G, 1366×768 | **2.13 s** | ≤ 3 s | **Met** (1 Nov) |
| On staging, functions in Virginia: save p95, first image at 390×844 and 1366×768 | 1.67 s, **3.09 s, 3.72 s** | ≤ 2 s, ≤ 3 s | **First image missed** (4 Nov) |
| On staging, functions in Dublin, two runs: save p95 | **0.88 s, 0.58 s** | ≤ 2 s | **Met** (4 Nov) |
| On staging, functions in Dublin, two runs: first image, 390×844 and 1366×768 | **1.70 to 1.78 s** | ≤ 3 s | **Met** (4 Nov) |
| ↳ after the sleeve views were re-aimed at their sleeves, 390×844 / 1366×768 | **2.15 s** / **2.12 s** | ≤ 3 s | **Met** (1 Nov) |
| 0.9.0-rc.2 (e67e6c3), five views, 390×844 / 1366×768 | **2.15 s** / **2.13 s** | ≤ 3 s | **Met** (1 Nov) |
| 0.9.0-rc.2 as tagged (1193fcc), five views, 390×844 / 1366×768 | **2.14 s** / **2.14 s** | ≤ 3 s | **Met** (2 Nov) |
| 0.9.0-rc.3 as tagged (bb20395), five views, 390×844 / 1366×768 | **2.15 s** / **2.14 s** | ≤ 3 s | **Met** (2 Nov) |
| 0.9.0-rc.4 as tagged (8da86bf), five views, 390×844 / 1366×768 | **2.14 s** / **2.16 s** | ≤ 3 s | **Met** (3 Nov) |
| 0.9.0-rc.5 as tagged (5edc90c), five views, 390×844 / 1366×768 | **2.66 s** / **2.67 s** | ≤ 3 s | **Met** (4 Nov) |
| 0.9.0-rc.6 as tagged (e3c8ece), five views, two runs, 390×844 / 1366×768 | **1.45 s** / **1.43 s**, **1.42 s** / **1.42 s** | ≤ 3 s | **Met** (9 Nov) |

For 0.9.0-rc.2 (e67e6c3, 1 Nov), the same setup gave save acknowledgement p50 80 ms, p95 157 ms, max 280 ms (25 saves), and edit → "Saved to cloud" p50 2.05 s. On-demand rendering (#264) and per-layer eraser compositing (#274) didn't move any number.

On the tagged commit (1193fcc, 2 Nov), the same setup gave save acknowledgement p50 101 ms, p95 192 ms, max 232 ms (25 saves), and edit → "Saved to cloud" p50 2.03 s. The tagged commit adds only the word box width (#276), docs and the hosted-readiness kit (#275), so we read the higher save p95 as run-to-run noise. It's well within the 2 s budget.

On 0.9.0-rc.3 as tagged (bb20395, 2 Nov), the same setup gave save acknowledgement p50 63 ms, p95 75 ms, max 93 ms (25 saves), and edit → "Saved to cloud" p50 1.98 s. The commit doesn't change the save path, so we read the lower numbers as a quieter run.

On 0.9.0-rc.4 as tagged (8da86bf, 3 Nov), the same setup gave save acknowledgement p50 95 ms, p95 128 ms, max 141 ms (25 saves), and edit → "Saved to cloud" p50 2.06 s. The commit doesn't change the save path, and this run came straight after the full browser suite, so we read the higher numbers as run-to-run noise.

On 0.9.0-rc.5 as tagged (5edc90c, 4 Nov), the same setup gave save acknowledgement p50 58 ms, p95 88 ms, max 90 ms, and edit → "Saved to cloud" p50 1.95 s. First image rose about 0.5 s from rc.4 and stays under the budget; we haven't traced the cause. `e2e/measure.spec.ts` now fails above the targets.

On 0.9.0-rc.6 as tagged (e3c8ece, 9 Nov), the same setup gave, over two runs, save acknowledgement p50 64 and 91 ms, p95 86 and 135 ms, max 89 and 139 ms (25 saves each), and edit → "Saved to cloud" p50 1.97 and 2.00 s. Before #320 the studio overhaul had pushed the first image to 3.18 s and 3.19 s, over the budget. Taking the script preloads off a published design's page let the image load first. First image on staging wasn't re-measured for this candidate.

Re-measured 1 November 2026 after the sleeve views (#179), same setup (production build, `pnpm preview`, local Supabase, Apple M3); save acknowledgement in that run was p50 59 ms, p95 73 ms. Adding two views didn't move the first image: the front is still the only preload, and the sleeve images are `loading="lazy"` below the main three, so they don't compete with it on a slow link. The run also checks that the page and the pre-rendered overlay (JavaScript off) have no sideways scroll at 390 and 1366 px.

The 390 px public page shows the three main views stacked, the two sleeve views side by side under them ("Wearer's right", "Wearer's left"), then the disclaimer and the privacy link, with nothing clipped. At 1366 px the sleeves sit centred under the main row at the same tile size. Versions published with three views show no sleeve row.

**How the public page got under 3 s (#182):** the first image used to wait on four round trips in a row: HTML, then the app JS, then `/api/flp/public/:slug`, then the image. Now `/s/:slug` is served by the share page for every visitor (`src/lib/flp-api/share-page.ts`, through the `vercel.json` rewrite and the dev/preview middleware). It returns the app shell with:
- the share card in the head;
- `<link rel="preload">` for the front view;
- the public payload as a JSON data block (CSP-safe; it doesn't execute);
- the views (three, plus the sleeves when the version has them) pre-rendered as plain HTML in an overlay outside `#root`.

The image therefore downloads in parallel with the app, shows before React mounts, and the page removes the overlay once it has rendered. A frame-by-frame check showed no blank gap and no duplicate images. Timing starts at navigation commit and ends when the first `main img` has decoded; until 31 Oct the spec waited for the `load` event, which also counted the full JS download.

On a normal connection the first image appears in well under a second. These measurements are local; they need repeating on staging (#186).

These are dev-server figures only if `E2E_BASE_URL` is unset. The dev server loads hundreds of unbundled modules, so its public-page time (≈47 s on Fast 3G) is meaningless; always measure a production build.

## Print atlas size (11 Nov)

Template-built garments print through a 2048² atlas, so 16 MiB of RGBA on the GPU, plus mipmaps. The procedural tee uses 512² (1 MiB). Only the garment being designed holds an atlas. Real models are pattern pieces at true scale, and each panel needs its own rectangle at about 12–21 px/cm, so a 512 atlas would blur a print. If memory on low-end devices shows up in the frame-time check, the first lever is lowering `atlas` in a template's pieces file and rebuilding it.
