# Internal admin (`apps/admin`)

The admin is its own app: its own Vercel project and domain, its own sign-in, and its own server functions. Nothing of it ships in the public site's bundle, and the public API has no admin routes.

## Access

- **Sign-in:** the same Supabase accounts as the site, by email code. The admin never creates an account (`shouldCreateUser: false`), and its session is stored apart from the site's (`flv-admin-auth`).
- **Who is an admin:** an account with a row in `public.admins` (migration `20261128130000_flp_admins.sql`). The admin's server functions check that row with the service role on every request. Anyone else gets 401 (not signed in) or 403 (not an admin), and no data. If the check itself fails, the answer is 503, never access.
- **Granting access:** in the Supabase SQL editor for the project:

  ```sql
  insert into public.admins (user_id, note)
  select id, 'founder' from auth.users where email = '<their email>';
  ```

  To remove someone: `delete from public.admins where user_id = '<id>';`. The account must exist first, so sign in to the site once.

## Panels and routes

Every route is admin-only and `Cache-Control: no-store` (`apps/admin/src/server/handlers.ts`; the reads and actions are in `panels.ts`). Writes are POST with a JSON body, and a cross-origin `Origin` is refused. A route not listed is 404; a method not listed is 405, before any sign-in check.

| Panel | Route | Answers or does |
| --- | --- | --- |
| (access check) | `GET /api/me` | The admin's email, and the site and PostHog URLs the panels link to. |
| (every page) | `GET /api/search?q=` | The search box above the tabs, at `#search/<text>` (`flp_admin_search`): accounts by email, name, @handle or id; designs by title or id; publications by link or title; comments by text or id; matchups by link; reports by id. Up to 8 of each, an exact match first. At most 200 characters, as for every search. |
| Overview | `GET /api/overview` | Accounts, designs, published designs, open reports, and a link to PostHog (`FLV_POSTHOG_URL`). A count that can't be read shows `—` and the others still show. |
| | `GET /api/storage` | What storage holds (`flp_admin_storage`): Supabase's own count of files and bytes per bucket (against the free plan's 1 GB), uploads by state, design history, renders, thumbnails, pattern meshes, and the ten accounts holding the most uploads. |
| Activity | `GET /api/feed?before=&kinds=` | Everything the database records, newest first, 100 at a time (`flp_admin_feed`): sign-ups, designs started, publishes and withdrawals (by the owner, an operator or a takedown), votes, comments, reports, matchups and picks, follows, feedback, uploads, AI calls, deletions and admin actions. Tick kinds to keep only those; **Older** pages back by time (`before`, an ISO time). Each source is read through its own newest-first index, so a page costs the same however big the tables grow. |
| | `GET /api/trends` | The last 30 UTC days (`flp_admin_daily`): sign-ups (admins left out), designs started, saves, publishes, votes, This or that picks, comments, upload bytes, AI cost, refused requests and deletions. Each tile compares yesterday with the 7 days before it and draws the 30 days, today so far included. |
| Users | `GET /api/users?q=&page=` | Accounts newest first, matching email, name, handle or id: sign-up date, last sign-in, design count. Searched and paged in SQL (`flp_admin_users`), 50 a page. |
| (one account) | `GET /api/user?id=` | One account in full (`flp_admin_user_detail`), at `#user/<id>`: designs against the cap of 20, uploads against 100 MB, votes cast and received, comments, AI cost, its designs, reports filed and received, vote flags, and what admins did to its content. Linked from every email in the admin. |
| | `GET /api/user-activity?id=` | The rest of that account's activity, read apart so either half shows if the other fails (`flp_admin_user_activity`): its comments (hide or show from here), votes cast, uploads (with rejections), follows both ways, pattern meshes, matchups and picks, would-wear answers, feedback it sent, refusals of the last 30 days, its latest AI calls and the designs it deleted. |
| Designs | `GET /api/designs?q=&published=1&page=` | Designs last changed first, by title or design id: owner, state, publication and any moderation hold, with a link to the share page. 50 a page. |
| | `POST /api/designs` `{ action: "unpublish", designId }` | Unpublishes now, as the owner could, and names the admin on the publication (`flp_revoke_publication_operator`, `publications.revoked_by`). The owner can publish again; use **Take down and hold** to stop that. |
| | `POST /api/designs` `{ action: "hold", designId, reason }` | **Take down and hold**, without a report: unpublishes and holds the link so the owner can't publish again until an admin clears it (`flp_take_down_publication`). `reason` (1 to 500 characters) is kept on the hold and in the log. A design never published is 409. |
| (one design) | `GET /api/design?id=` or `?slug=` | One design in full (`flp_admin_design_detail`), at `#design/<id or link>`, linked from every title in the admin: owner, publication (state, live version, licence, remix, who withdrew it), hold and its history, counts (versions, votes, would-wear, comments, colourway and This or that picks, head-to-head wins, remixes, open reports), latest versions and votes, every comment (hidden too, hide or show from here), every report in any state, the matchups and remixes it is in, and what admins did to it, its comments and its reports. Unpublish, take down and hold, and clear hold from here. |
| Reports | `GET /api/reports` | The open queue, oldest first (`packages/moderation`, shared with `apps/web/scripts/moderation.mjs`). |
| | `POST /api/reports` `{ id, action }` | `dismiss`: nothing wrong. `action` (Resolve): handled another way. `hide`: hides the reported comment, or takes the design down and holds its link, then closes the report as actioned. The records name the operator as `admin: <email>`. |
| Comments | `GET /api/comments?state=&q=&page=` | Every comment, newest first (`flp_admin_comments`): all, showing, hidden, or with an open report; by text or id. 50 a page. |
| | `POST /api/comments` `{ id, action }` | `hide`: hides it for everyone, as `operator: admin: <email>`. `unhide`: shows one an operator hid again (`flp_unhide_comment_operator`); one its author or the design's owner took down stays down (409). |
| This or that | `GET /api/matchups?page=` | Matchups newest first, each side's title and picks, and who set it up (`flp_admin_matchups`). 50 a page. |
| Holds and votes | `GET /api/holds` | Takedowns still in force, newest first, with the design's title and owner. |
| | `POST /api/holds` `{ action: "clear", slug }` | Lifts a hold: the owner may publish again; nothing is republished. |
| | `GET /api/votes` | The latest 100 vote-integrity signs (`vote_audit`: shared device, vote burst) with the voter's email. Signs, not proof. |
| AI spend | `GET /api/ai?from=&to=` | AI assist calls over UTC days (`flp_admin_ai_usage`): cost, refusals and failures, cost by day and model, the ten costliest accounts, and this month's spend against `FLP_AI_MONTHLY_BUDGET_USD` if that is set on the admin too. |
| Activity log | `GET /api/audit?page=` | Every admin write (unpublish, hold, clear hold, report actions, comment hide and show) and CSV download, newest first (`public.admin_actions`, append-only: the service role can add and read rows, nobody can change or delete them). A write that succeeds stays done if its record fails (the failure is logged); a CSV download with no record is refused. |
| Abuse and limits | `GET /api/limits?from=&to=` | What the site turned away and what was deleted (`flp_admin_refusals`, migration `20261208100000_flp_ops_records.sql`): refusals by day and by limit (rate limits, the limiter being down, full accounts, the AI budget and pauses), the accounts and the signed-out callers refused most (callers only as the limiter's keyed hash), accounts at a quota now, and deletions. Refusals are counted per UTC day per caller in `public.ops_refusals` (kept 90 days); quota refusals are counted by route, not by account. Account deletions are recorded in `public.deletions` without naming anyone. |
| Health | `GET /api/health` | The site's own `/api/health` (read from the server at `FLV_SITE_URL`) and the latest committed hosted-check record. |
| | `GET /api/signals` | Outside signals, each shown only when its settings are on the admin: the last scheduled site check and nightly backup (GitHub Actions), unresolved Sentry issues of the last 24 hours, the KV usage counts against [operations.md](operations.md)'s alert thresholds, the waitlist's size and join weeks (never its addresses), and PostHog's top events of the week. The counts only grow, so the first read of each UTC day is kept in `public.ops_counter_snapshots` and the checks run on the change since the last earlier day. |
| Flags | `GET /api/flags` | Every flag the site's `/api/health` reports (`HEALTH_FLAG_RULES` in `apps/web/src/lib/health.ts`, each read the way the code that uses it reads it), server and browser apart, on or off only, read-only. |
| Validation | `GET /api/validation?section=&from=&to=[&format=csv]` | One section of the Validation view, for UTC days `from` to `to` (both included, either may be left out): `funnel`, `cohorts`, `wear`, `wear-tags`, `wear-notes` or `feedback`. Computed by the `flp_admin_*` SQL functions (migration `20261206120000_flp_validation.sql`, service role only). `format=csv` answers the same table as a CSV download; text that a spreadsheet would run as a formula gets a leading apostrophe. |
| Testing kit | (no route) | The usability script, screener, SUS questionnaire and how to read the Validation numbers, rendered from `docs/testing-kit/*.md` into the admin's bundle. Edit the files and redeploy the admin. |

New panels add a route there, behind the same `requireAdmin` gate, a file in `apps/admin/api/` (Vercel serves one function per file), and a line in `EVERY_ROUTE` in `handlers.test.ts`, which checks that a non-admin gets 403 on every route with nothing read or changed. Tests fail if a route or method in `ROUTES` is missing from `EVERY_ROUTE` or has no file in `api/`.

The 360° reads (search, one design, comments, the feed, matchups, storage, one account's activity) and the hold and comment actions are in migration `20261210130000_flp_admin_360.sql`, with the indexes they read through. Apply it before deploying an admin that uses them: until then those panels say they couldn't read, and the rest work.

**Hosted-check record.** `pnpm --filter @flv/admin summary` (run by the admin's `dev` and `build`) bakes the newest `docs/evidence/hosted-<date>.md` into `apps/admin/src/server/hosted-summary.gen.json`, without the Supabase URL. So the panel shows the latest record committed when the admin was deployed; redeploy the admin after committing a new one.

## Deploy (one-time, in Vercel)

**Status (30 Nov 2026):** the Vercel project `flv-admin` exists with Root Directory `apps/admin`, linked to the repo, with `SUPABASE_URL`, `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` set. Still to do by the owner: add `SUPABASE_SECRET_KEY` (until then every admin route answers 503), optionally a custom domain, and grant the first admin.

1. Create a second Vercel project from this repository, with **Root Directory** `apps/admin`. Framework preset: Vite.
2. Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (browser), `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (server only, never `VITE_`). Optional, server only: `FLV_SITE_URL` (the site's origin, e.g. `https://fashionleadervote.com`, for Health, Flags and the share-page links), `FLV_POSTHOG_URL` (a PostHog dashboard to link to) and `FLP_AI_MONTHLY_BUDGET_USD` (the same value as the site's, for AI spend). For the outside signals on Health, each optional: `FLV_GITHUB_TOKEN` (a fine-grained token with read-only Actions access to this repository) and `FLV_GITHUB_REPO` (`owner/name`); `SENTRY_API_TOKEN` (scope `event:read`), `SENTRY_ORG`, `SENTRY_PROJECT` and, outside the US region, `SENTRY_API_URL` (e.g. `https://de.sentry.io`); `KV_REST_API_URL` and `KV_REST_API_READ_ONLY_TOKEN` (the site's KV, read-only token); `FLV_POSTHOG_API_KEY` (a personal API key with `query:read`), `FLV_POSTHOG_PROJECT_ID` and, if not EU cloud, `FLV_POSTHOG_HOST`.
3. A domain, for example `admin.fashionleadervote.com`. The app sends `X-Robots-Tag: noindex` and a strict content policy (`apps/admin/vercel.json`).
4. Apply migration `20261128130000_flp_admins.sql` to the project's database, then grant access as above.

Only `master` deploys, as for the site.

**Node version.** `apps/admin/package.json` pins `engines.node` to `24.x`, as the site runs. On Node 26 (the project's default when it was made) every admin function crashed on load with `ERR_MODULE_NOT_FOUND` for `src/server/handlers.ts`, so the panels showed only errors (seen 8 Dec 2026).

## Develop

```bash
pnpm dev:admin
```

It runs on port 5180 against the Supabase in the root `.env.local`; `api/*` is served by the dev server the way Vercel serves it.
