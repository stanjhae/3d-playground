# Product analytics (PostHog)

To learn which features people use and where they struggle, the site sends anonymous events to **PostHog EU cloud**. The internal admin (`apps/admin`) links to the PostHog dashboards. The anonymous totals in `/api/events` (KV `flv:assumptions`, [operations.md](operations.md)) keep working exactly as before.

## Privacy rules (what the code enforces)

| Rule | Where |
| --- | --- |
| Off unless `VITE_POSTHOG_KEY` is set: PostHog isn't even downloaded, and every call is a no-op | `analyticsConfig`, `startAnalytics` in `apps/web/src/lib/analytics.ts` |
| Off when the browser sends Do Not Track or Global Privacy Control | `prefersNoTracking`, and `respect_dnt: true` |
| Downloaded only once the first page has settled: its route loaded, the page idle, and a studio's 3D garment shown (or 10 s), so it never competes with the page. Events from before then queue (up to 100) and are sent when it starts | `startAnalytics` (`wait`), `whenPageSettles` in `apps/web/src/lib/page-settled.ts` |
| Cookieless: `persistence: 'memory'`. Each page load is a new visitor with a random ID held in memory only | `posthogOptions` |
| Anonymous: `person_profiles: 'never'`, `identify` is never called, `$set` / `$set_once` are stripped | `posthogOptions`, `scrubEvent` |
| Properties are an allowlist of names (`tool`, `step`, `garment`, `fabric`, …) with short id-like values only. An email, a title, a word, a colour or anything with a space or `@` is dropped. A `route` property is reduced to its route (`/s/:slug`), never the path itself | `cleanProperties` |
| URLs are reduced to their route: `/s/:slug`, `/look/:lookId`, `/u/:handle`; no query or hash. Referrers and IP are dropped | `routeOfPath`, `scrubEvent` (`before_send`) |
| Autocapture keeps the clicked element's path, with no text and no attributes (`mask_all_text`, `mask_all_element_attributes`) | `posthogOptions` |
| Replay masks every input and all text (`maskAllInputs`, `maskTextSelector: '*'`); canvas (the 3D view and drawing) isn't recorded; no network headers or bodies | `posthogOptions` |
| No external scripts: the recorder is bundled, `disable_external_dependency_loading` | `loadPosthog` |
| Only `https://eu.i.posthog.com` and `https://eu-assets.i.posthog.com` are allowed by the CSP | `POSTHOG_SOURCES` in `security-headers.ts` |

**Checking events locally.** Start the dev server with `VITE_ANALYTICS_DEBUG=true` (dev server only; a build ignores it). Nothing is sent and PostHog isn't loaded: each event is cleaned and scrubbed exactly as for PostHog, then kept in the page as `window.__flvAnalytics` and logged with `console.debug('[analytics]', …)`. That is how the tester funnel below was checked on 8 Dec. Web Vitals are production-only (`main.tsx`), so they don't show there.

**Checking what a production build sends.** `e2e/posthog-delivery.spec.ts` builds the app with a PostHog key, answers every `*.posthog.com` request in the browser (nothing reaches a real project) and decodes the outgoing batches: `landing_demo_used`, `landing_cta_clicked`, `draw_on_orbit` and `sketch_refused` must be in them with their properties, and the typed word must not. It runs only when asked: `VITE_POSTHOG_KEY=phc_e2e E2E_SERVER=preview pnpm exec playwright test posthog-delivery --project=chromium`. To read beta's own batches, do the same against `https://beta.fashionleadervote.com` with the requests passed on instead of answered.

**Automated browsers send nothing.** posthog-js drops every event from a browser it takes for a bot: `navigator.webdriver` true, or a user agent or `userAgentData` brand such as `HeadlessChrome`. Playwright and other test drivers are both, so a check that watches PostHog requests sees none unless the page is told otherwise (the spec above overrides both in an init script). Do Not Track and Global Privacy Control turn analytics off too.

**Missing events, 14 Dec.** PostHog had never received `landing_demo_used`, `landing_cta_clicked`, `sketch_refused` or `draw_on_orbit`. Reproduced on beta that day (signed out, desktop and phone sizes, batches decoded): the first three of these were sent from beta with their properties, PostHog answered 200, and `viewed_demo` went in the same batches. `sketch_refused` was checked on a production build instead (Draw a garment is behind sign-in and the terms gate) and was sent. No code drops them: the events shipped with #556 on 12 Dec 00:55 UTC, so the 30-day window held about two days of them, and their absence meant no visitor had done these things yet. A Start creating pressed before the prerendered landing hydrates is a plain link and sends no `landing_cta_clicked`; that full page load also starts a new anonymous session, so it doesn't appear as landing → `/create` within one session either.

Unit tests: `analytics.test.ts` (the no-key no-op, the `track()` fan-out, the PII filters and options) and `studio-analytics.test.ts`.

## How events are sent

Every event goes through `track({ name, properties })` in `apps/web/src/lib/assumption-events.ts`. It sends the event to PostHog and, when the name is one of the assumption counts (`ASSUMPTION_EVENTS`), also to `/api/events` by name only, as before. Timings and Web Vitals also go to PostHog as `timing_save_ack` / `timing_edit_render` (`bucket`) and `vital_lcp` / `vital_inp` / `vital_cls` (`rating`).

Studio events come from one wrapper over the editor store's actions (`installStudioAnalytics`, `STUDIO_ACTION_EVENTS` in `studio-analytics.ts`), so a new button that calls an existing action is tracked with no extra code. Busy actions (drags, sliders, strokes, colour pickers) are throttled to one event every 1–5 s.

## Events

| Area | Events (properties) |
| --- | --- |
| Pages | `$pageview`, `$pageleave` (`route`), `$autocapture` clicks |
| Landing demo (11 Dec) | `viewed_demo`, `landing_demo_used` (`action`: drew, graphic_added, logo_moved, logo_resized, logo_removed, word_typed; once per action per page load, read from the demo's design by `watchLandingDemo` in `landing-analytics.ts`, never the word, colour or place), `landing_cta_clicked` (`source`: hero, strip = under the demo's "This is a taste" pictures, final, header, footer). Names in `LANDING_EVENTS` (`analytics.ts`) |
| Create | `sign_in_prompted` (`source`: vote, publish, remix, comment: a signed-out person sent to sign in; save-exit, keep-prompt: a guest sent to sign up from Save & exit or the "Keep this design" card; keep-prompt-shown: that card shown), `design_created` (`garment`; `source`: new, example, copy, landing, sketch, guest = a signed-out sketch saved to the account at sign-in), `design_limit_reached` (`source`: a create refused at the 20-design cap), `signed_in`, `recovery_offered`, `recovery_used`. |
| Steps | `step_viewed` (`step`: select, color, design, share), `view_changed` (`view`), `camera_preset` (`preset`; not the turns publishing makes to photograph each angle), `mode_changed` |
| Garment | `garment_picked` (`garment`), `neck_picked` (`neck`), `shape_edited`, `avatar_picked`, `avatar_measured` |
| Colour and fabric | `fabric_applied` (`fabric`), `colour_applied`, `finish_picked` (`finish`), `surface_picked` (`surface`), `section_fill_added`, `section_fill_edited`, `fabric_imported` (`result`: `imported`, `rejected`, `upload_failed`, `refused`, `sign_in`, `failed`; never the file or fabric name) |
| Patterns (20 Dec) | `pattern_picked` (`pattern`: a pattern in the designer's colours, or solid for None), `ready_print_applied` (`pattern`: the ready-made print's id), `ready_print_cleared`, `ready_print_edited` (its size). Opening the step is `tool_opened` with `tool = patterns` |
| Design tools | `tool_opened` (`tool`: patterns, draw, text, graphics, upload), `paint_tool_picked` (`tool`), `paint_colour_changed`, `stroke_drawn`, `ink_cleared`, `text_added` (once a word, at its first letter), `text_repeated` (`action`: this, all), `text_face_picked` (`face`), `graphic_added`, `image_uploaded`, `print_added` |
| Guided first run (12 Dec) | `tool_next_pressed` (`source`: the tool Next was pressed in; `tool`: the tool it opened). Tool ids are the rail's: garment, cloth, patterns, draw, text, graphics, upload, trims, publish. Sent by `NextToolButton` (`StudioGuide.tsx`) through `trackNextPressed`. Names in `GUIDE_EVENTS` (`analytics.ts`) |
| Layers | `layer_edited`, `layer_transformed`, `layer_removed`, `layer_duplicated`, `layer_mirrored`, `layer_copied`, `layer_pasted`, `layer_reordered`, `layer_moved_panel` (`panel`), `layer_visibility` |
| History | `undo`, `redo`, `version_restored`, `template_upgraded` |
| Pattern | `pattern_beta_enabled`, `pattern_beta_disabled`, `pattern_edit` (`action`: point_added, point_moved, cutout_added, slit_opened, preset, reset, pattern_imported, quick_edit, …), `pattern_edit_refused` (`action`), `pattern_exported` (`format`: svg, dxf; `sizes`: one = the sample size, all = graded XS to XXL, a draft from the studio's own grade rules, docs/grading.md) |
| Draw a garment (`VITE_FLP_SKETCH`) | `sketch_refused` (`reason`: the refusal's code: too-few-points, crosses-itself, crosses-centre, one-sided, too-small, touches-centre, strapless, too-low, sleeve-unclear, side-unclear, too-narrow, sleeve-too-big, unsewable; never its message or the sketch). The outline is read again with every point, so a refusal is sent only once the drawing has stood still for 2.5 s with it showing (every edit starts the wait again), or it is still showing when the drawing closes, once per reason per opening (`createSketchRefusalReporter`). too-few-points, which every outline passes through as it is drawn, is sent only when the drawing closes on it. Events before the review fixes of 12 Dec counted slow outlines mid-stroke, too-few-points most |
| Background | `backdrop_picked` (`backdrop`: the backdrop's id). Sent by the studio's Background picker (`BackgroundChoice.tsx`, Phase 2 of the 11 Dec round) through `trackBackdropPicked({ backdrop })` when the person picks a different one, not when a design loads with one. Ids: black, white, grey, forest, beach |
| Start from a sketch (`VITE_AI_ASSIST`) | `ai_start_opened`, `ai_start_requested` (`sketch`, `words`), `ai_start_result` (`result`), `ai_start_closed` |
| Feedback | `feedback_opened` (`route`, `entry`: tab, menu), `feedback_sent` (`rating`, `route`, `garment`, `kind`: words, rating_only) |
| AI suggestion | `ai_assist_opened`, `ai_assist_requested` (`sketch`, `words`: booleans), `ai_assist_result` (`result`: suggested, no_changes, unsewable, failed, unreadable), `ai_assist_applied`, `ai_assist_discarded`, `ai_assist_closed` |
| Save | `design_saved` (once per design per load), `save_failed`, `save_retried` (the save chip pressed while offline or failed), `save_exit_pressed` (`plan`: leave, save-then-leave, create-then-leave, sign-up), `timing_save_ack` |
| Publish and share | `published`, `publish_succeeded` (`audience`: link, public; `licence`: all_rights_reserved, cc_by_4, cc_by_nc_4, always all_rights_reserved for link; both reach PostHog from the 9 Dec licence release: `audience` was missing from the allowlist before, so earlier events carry none), `publish_failed`, `publication_audience_changed` (`audience`: the new one), `artwork_rights_confirmed`, `share_link_copied` (`source`: studio, share_page, look), `image_downloaded` (`kind`) |
| Vote | `vote_cast`, `vote_retracted`, `compare_chosen`, `viewed_demo`, `compare_opened` (`source`: vote_header, promo), `compare_promo_dismissed` |
| Growth loop | `shared` (`source`, `via`: device, x, whatsapp, pinterest, facebook), `make_your_own_clicked` (`source`: share_page), `download_info_opened` (`kind`: png, glb, pdf, svg, dxf). Names in `GROWTH_EVENTS` (`analytics.ts`) |
| This or that (`VITE_FLP_MATCHUPS`) | `matchup_created` (`source`: compare, share_page), `matchup_viewed` (`result`: open, ended; `step`: signed_in, signed_out), `matchup_picked` (`via`: tap, button, after_sign_in), `matchup_shared` (`via`: device, copy, x, whatsapp, pinterest, facebook), `matchup_make_your_own` (`source`: matchup). The route is `/m/:slug`, never the slug. Names in `MATCHUP_EVENTS` (`analytics.ts`) |
| Virtual shoot (`VITE_FLP_SHOOT`, FLV2-09 pilot) | `shoot_taken` (`shots`: how many; `backdrop`: black, white, grey, forest, beach (the studio's backgrounds, 11 Dec); `figure`: a body preset id, or `none`), `shoot_rated` (`rating`: useful, needs_realism, not_useful). The pilot's measure: the share of shoots rated `useful`, and how often `needs_realism` comes up. Never the design or its title. Names in `SHOOT_EVENTS` (`analytics.ts`) |

### Friction signals

| Event | Meaning |
| --- | --- |
| `undo_burst` (`count`) | 3 or more undos within 4 s: something didn't do what the person expected |
| `tool_abandoned` (`tool`) | A design tool opened for at least 1.5 s and left with nothing changed (another tool picked, or a step other than design). Picking a tool from another step moves to the design step just after; that doesn't end the watch |
| `step_idle` (`step`, `seconds`) | 60 s with no input or change on a step, once per step visit |
| `error_shown` (`route`) | An error message (`role="alert"`) appeared; the message itself isn't sent |
| `$rageclick`, `$dead_click` | PostHog's own: repeated clicks on one spot, clicks that changed nothing |
| `pattern_edit_refused` | A pattern edit that couldn't be sewn |
| `design_limit_reached` (`source`) | A create refused because the account has 20 designs |
| `sketch_refused` (`reason`) | Draw a garment refused the outline and the person stopped to read why (above). By `reason`, the refusals people meet most |
| `draw_on_orbit` | With Draw on and the 3D view on Orbit, a mouse drag of 6 px or more that starts on the 3D garment's cloth, not the empty stage round it: it turns the garment instead of drawing (the client's clip 2, 11 Dec). At most one per 10 s. Touch draws on Orbit, so it's mouse only. Before the review fixes of 12 Dec, drags on the empty stage counted too |
| `text_place_abandoned` | Retired 19 Dec: words show on the garment as they are typed, so none is left waiting to be placed. Nothing sends it now; older events keep their meaning (a word typed with Tap to place on, then left unplaced) |

## Suggested funnels and insights

Build these in PostHog (the admin links to them). Each visitor is one page load, so funnels are best read **within a session** (conversion window: 1 hour).

1. **Tester funnel (9 Dec MVP test):** `$pageview` where `route = /` (or `viewed_demo`) → `$pageview` where `route = /create` → `garment_picked` → `colour_applied` or `fabric_applied` → `tool_opened` → `design_saved` → `publish_succeeded` → `share_link_copied` or `shared` → `vote_cast`. A signed-out tester designs first and signs in to save: `signed_in`, then `design_created` with `source = guest`, sit between `tool_opened` and `design_saved`. Someone who starts from My Studio picks the garment there instead: `design_created` carries it (`garment`, `source = new`), and `garment_picked` comes only if they change it in the studio. Votes usually come from someone else's page load, so read `vote_cast` as a count beside the rest, not as one visitor's last step.
2. **Core loop:** `design_created` → `design_saved` → `publish_succeeded` → `share_link_copied`.
3. **Growth loop (MVP validation):** `shared` or `share_link_copied` → `$pageview` where `route = /s/:slug` → `make_your_own_clicked` → `design_created`. Each visitor is a new anonymous page load, so read the steps as counts side by side rather than one person's funnel.
4. **Voting:** `$pageview` where `route = /s/:slug` → `vote_cast`.
5. **Studio steps:** `step_viewed` step = select → color → design → share. The drop-off between steps is where people get lost.
6. **Tool success:** `tool_opened` broken down by `tool`, against `tool_abandoned` by `tool`. A high abandon ratio is a confusing tool.
7. **Pattern:** `pattern_beta_enabled` (the name predates Pattern leaving beta) → `pattern_edit` → `design_saved`; plus `pattern_edit_refused` by `action`, and `pattern_exported` by `sizes` (how many want the graded draft) and `format`.
8. **AI suggestion:** `ai_assist_opened` → `ai_assist_requested` → `ai_assist_result` = suggested → `ai_assist_applied`.
9. **Friction board:** trends of `undo_burst`, `tool_abandoned` by `tool`, `step_idle` by `step`, `error_shown` by `route`, `$rageclick` by `route`, `save_failed`, `publish_failed`, `design_limit_reached`. Open the replays of sessions with these events.
10. **Guided first run:** `tool_next_pressed` broken down by `source`, as a funnel within a session: `source = garment` → `cloth` → `patterns` → `draw` → `text` → `graphics` → (`trims`) → `tool = publish`, then `publish_succeeded`. Where the walk stops is where people leave it; compare with sessions that open tools from the rail (`tool_opened` without `tool_next_pressed`).
11. **Web Vitals:** `vital_lcp`, `vital_inp`, `vital_cls` broken down by `rating`, and by `route`.

## Dashboards to build (11 Dec round)

To be built in PostHog by the owner; nothing in the PostHog project was changed from here. Every funnel is **within a session** (a page load), conversion window 1 hour, unless it says otherwise. "Route" is the `route` property (or `$pathname`, the same value).

**A. Tester funnel** (the client's first minute, phone and laptop). Insight type Funnel, ordered steps, breakdown by `$device_type`:

1. `$pageview` where `route = /`
2. `landing_demo_used` (any `action`), or `$pageview` where `route = /create` (a visitor who skips the demo counts here)
3. `landing_cta_clicked` (any `source`)
4. `$pageview` where `route = /create`
5. `tool_opened`
6. `stroke_drawn` or `text_added` or `graphic_added` or `image_uploaded` (something on the garment)
7. `design_saved`
8. `publish_succeeded`

Also as a second breakdown: step 3 by `source`, to see which Start creating people use (the strip's against the hero's).

**B. Landing demo.** Trends, daily: `viewed_demo` (total), `landing_demo_used` broken down by `action`, and `landing_cta_clicked` broken down by `source`. Formula: share of demo visitors who try something = unique sessions with `landing_demo_used` ÷ unique sessions with `viewed_demo`.

**C. First-minute friction** (the client's three phone blockers). Trends, daily, each also as unique sessions:

- `draw_on_orbit` (total), and as a ratio of unique sessions with `tool_opened` where `tool = draw`;
- `text_place_abandoned` (total), against `paint_tool_picked` where `tool = type`: until 19 Dec only, when both were retired;
- `tool_abandoned` broken down by `tool`, against `tool_opened` by `tool`;
- `undo_burst`, `step_idle` by `step`, `error_shown` by `route`, `$rageclick` by `route`.

Each with "View recordings" for sessions that have the event (replays are masked: layout and clicks only).

**D. Draw a garment.** Funnel: `$pageview` where `route = /create` → (the drawing opens; there is no event, so read from replays for now) → `sketch_refused` or `design_created` where `source = sketch`. Plus a bar chart of `sketch_refused` broken down by `reason`, unique sessions: which refusals people meet most.

**E. Background:** `backdrop_picked` broken down by `backdrop`.

**Before and after.** The 11 Dec fixes landed on beta in phases. To compare, put each trend on "Compare to previous period", or annotate the chart on the day each phase deployed.

## Setting it up

The owner creates the PostHog project (EU cloud) and sets the key in Vercel; see [deploy.md](deploy.md) section 3. In the PostHog project settings also turn on **Discard client IP data**, and turn on **Record user sessions** for replay. No other setting is needed.

**Beta, checked 8 Dec 2026:** `VITE_POSTHOG_KEY` is set for the Vercel Production environment (which is beta), and the live bundle at `beta.fashionleadervote.com` carries a `phc_` key and the Web Vitals wiring; its CSP allows `eu.i.posthog.com`. Whether the PostHog project's own settings (Discard client IP data, Record user sessions) are on can only be seen in PostHog.
