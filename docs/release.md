# Releases and the feature freeze (Q07 #192)

How the alpha is versioned, what may change after the freeze, and the checks every release candidate passes before it is tagged.

## Versions

- `0.9.0-rc.N`: release candidates for the alpha. The version is in `package.json`, and each candidate gets a git tag `v0.9.0-rc.N`.
- `0.9.0`: the alpha. It is the last green candidate that meets every quality bar below, retagged with no code changes.
- `CHANGELOG.md` gets one entry per candidate, grouped by area, with the PRs that delivered each change.

## The alpha ships on quality, not a date

There is no fixed date (`docs/decisions.md`, 11 Nov). The alpha is `0.9.0` once a candidate meets every bar here, each proven with a record in `docs/evidence/`.

| Area | Bar | How it's proven |
| --- | --- | --- |
| Paint feel | Stroke frame p95 ≤ 16.7 ms on a laptop and on a real iPad | The `docs/baseline.md` method, plus an iPad pass |
| Interaction | INP ≤ 200 ms on the studio and the share page | Web Vitals on beta |
| Public page | First image ≤ 3 s on Fast 3G, on staging | The `measure` spec against beta |
| Beginners | At least 80% complete all 8 tasks unaided; SUS ≥ 80 | The usability sessions (#196, #197, `docs/usability-test.md`) |
| Accessibility | WCAG 2.2 AA; every studio action reachable without a pointer | The axe e2e checks and a manual pass |
| Reliability | No lost work in the fault tests; the staging journey passes with real sign-in | e2e, and the hosted check with no skips |
| Devices | Real iPhone Safari, iPad with Pencil, and one Android phone | A manual pass, recorded |

## Freeze

The freeze starts when the planned feature list is done, not on a date. It is announced in `docs/decisions.md` and tagged as a candidate. Changes to stored data (migrations, a new document format, or a change to the pixels the atlas draws) land before it, so they have the longest time in use.

From the freeze until the alpha:
- **Only fixes for critical or high defects**, meaning anything that loses or leaks data, shows the wrong version publicly, or breaks the demo journey. No new features, no refactors, no dependency upgrades.
- Each fix is its own PR, links its issue, and adds a test that would have caught it. CI must be green, browser tests included.
- After any merge, cut a new candidate (`rc.N+1`) and rerun the checklist below.
- Anything else goes in an issue labelled for after the alpha. The decisions log (`docs/decisions.md`) records anything deferred.

## Release checklist

Run it on the exact commit to be tagged, in the main checkout.

**Build and tests**
- [ ] `pnpm install --frozen-lockfile`
- [ ] `pnpm lint` and `pnpm audit --audit-level high` are clean
  - Exceptions live in `pnpm-workspace.yaml` (`auditConfig.ignoreGhsas`), each with its reason. Only one so far: **GHSA-fc5q-39xc-vjpf** (picomatch ReDoS, 17 Nov 2026), which has no patched release. It reaches only the build tools (Vite, Tailwind, tinyglobby); nothing in production depends on it and it only ever matches the build's own fixed patterns. Remove the exception when a fixed picomatch ships (Dependabot will propose it).
- [ ] `pnpm build` (route generation, typecheck, Vite) is clean, and `node scripts/check-budgets.mjs` passes (JS and GLB budgets, also in the CI `check` job)
- [ ] `pnpm test`
- [ ] `supabase test db`: **Result: PASS**
- [ ] `pnpm test:integration`
- [ ] `E2E_PORT=5299 pnpm e2e`: everything passes (keep the machine otherwise idle; a load above about 30 makes browser runs meaningless)
- [ ] CI is green on the commit (all jobs)

**Data and migrations**
- [ ] `supabase migration list --local` matches `supabase/migrations/`, and the list is recorded in the release notes
- [ ] No migration rewrites an applied file; fixes are new forward migrations (`docs/deploy.md`)

**Measured evidence** (`docs/baseline.md`, production build via `pnpm preview`)
- [ ] `MEASURE=1 E2E_BASE_URL=http://localhost:5399 pnpm exec playwright test measure`: save acknowledgement p95 ≤ 2 s, first public image ≤ 3 s on Fast 3G at 390 and 1366 px
- [ ] The numbers are recorded in `docs/baseline.md` if they changed

**Security and privacy**
- [ ] The CSP and security headers are present on `/`, `/s/<slug>` and `/api/flp/public/<slug>` (e2e `security.spec.ts`)
- [ ] `scripts/cleanup-orphans.mjs` dry run: no unexpected leftovers
- [ ] `/privacy` is accurate for this release; `VITE_FLP_CONTACT_EMAIL` is set on the deployed environment

**Demo**
- [ ] `node scripts/demo-reset.mjs` twice gives the same state
- [ ] Walk `docs/demo.md` once by hand against `pnpm preview`
- [ ] Record the fallback video (`RECORD=1`, `e2e/demo-recording.spec.ts`) and check it plays end to end

**Tag and notes** (only once everything above is ticked)
- [ ] Bump `package.json` and `CHANGELOG.md`, merge through a PR
- [ ] `git tag -a v0.9.0-rc.N -m "…" <commit>` and `git push origin v0.9.0-rc.N`
- [ ] `node scripts/release-record.mjs --suite "pnpm test=…" --suite "pnpm e2e=…" [--hosted docs/evidence/hosted-<date>.md]` writes `docs/evidence/release-<version>.md`, covering the version, tag, commit, migration checksums, template and schema versions, CI run, suites and known limits. Commit it with the release.
- [ ] Create a GitHub release from the tag (marked pre-release), with the CHANGELOG entry, the migrations list and the measured numbers
- [ ] Update the tracker (#125) with the candidate and anything still open

## Rollback floor

Builds below the floor can't open designs that newer builds save, so never promote a deployment below it.

- **Floor: `v0.9.0-rc.7`.** It contains the reader for flips, locks and pen pressure (#326, master `cb4d4c9`) and their writers (#338, #341, #352). Designs saved from W1 on can store `flipX`, `flipY`, `pressures` and `locked`, which `v0.9.0-rc.6` and earlier refuse. **rc.6 is no longer a fallback.**
- Roll back by promoting a Vercel deployment built from rc.7 or later, or by `git revert`.
- `src/lib/optional-fields.test.ts` loads a design using every optional field; it must keep passing at the floor.
- **Pending: shape v1.** Designs shaped with the shape sliders store an optional top-level `shape` block (left out while the shape is neutral, so unshaped designs are byte-for-byte and hash-for-hash unchanged). Builds without the reader refuse a shaped design predictably: their strict validator reports `$.shape: unknown field`, cloud load shows the design as unreadable, and recovery treats it as `unsupported`. Nothing is silently dropped or overwritten. Unshaped designs still open on those builds. The reader and writer land together, so once a shaped design is saved, the floor moves to the release that carries shape v1. `src/lib/optional-fields.test.ts` loads a shaped v4 tee.
- **Pending: pattern v1.** This release reads an optional top-level `pattern` block (`docs/canonical-document.md`), and no release writes one yet. Builds without the reader refuse a design with a pattern predictably (`$.pattern: unknown field`), as they refuse a shaped one. The Pattern (beta) writer merges only after a release carrying this reader has been deployed for at least one release cycle. From the first saved pattern on, the floor is the first release that carries both the reader and the `validate-geometry` check. `src/lib/pattern/pattern-document.test.ts` loads a tee with a pattern.
- **Pattern v1 is written now.** The Pattern (beta) writer is live, so beta can't roll back below the first release containing the pattern reader (#378, master `2a97b86`). No release tag contains it yet: the next candidate cut from master becomes the floor, and `v0.9.0-rc.7` stops being a fallback once a pattern is saved.
- **Pending: pattern-reader R.** This release reads cut-outs (`holes` on a pattern piece), four more simulation fabrics (`linen`, `chiffon`, `canvas`, `wool`) and four upcoming garment templates (`vest`, `crop`, `dress`, `trousers`); nothing writes them yet (`docs/canonical-document.md`). Builds without it refuse such a design predictably (`unknown field`, or an unknown fabric or template id). The cut-out writer, the fabric-drape writer and the new-garment writers merge only after a release carrying this reader has been deployed for at least one release cycle; from the first such design saved, the floor is that release. `src/lib/optional-fields.test.ts` and `src/lib/pattern/pattern-document.test.ts` load these designs.
- **Cut-outs are written (C2).** The cut-out writer saves `holes`, which builds before pattern-reader R (#392, master `922ad18`) refuse (`unknown field`). It merges only once a deployment carrying #392 has been live for 24 h; from the first design saved with a cut-out, beta can't roll back below the first release containing #392. Designs without cut-outs are unchanged, byte for byte and hash for hash.
- **The new-garment writer (D1) is ready.** The vest, crop top, dress and trousers now have templates (`vest@1`, `crop@1`, `dress@1`, `trousers@1`), so this release saves designs on them. A build without pattern-reader R (#392, master `922ad18`) refuses such a design (`$.template.id: expected one of …`). The writer merges only once #392 has been deployed for 24 h. From the first design saved on one of them, the floor is the first release carrying #392, which the next candidate cut from master after it becomes. Builds that carry R but not D1 still open such a design's data, but they say it needs a newer version, because they have no manifest for the template.
- **Pending: pattern meshes.** Migration `20261120090000_flp_pattern_meshes` is additive: a new table, plus one more allowed type on the uploads bucket. Builds before it ignore both, so it doesn't move the floor. Push it to the database before the deployment that uses it.
- **17 Nov: the 24 h wait was waived for pattern-reader R.** The owner chose to merge the fabric-drape (#394), cut-out (#395) and new-garment (#396) writers the day #392 deployed, accepting that a rollback below #392 would show designs using them as unreadable (never lost) until beta rolls forward. The floor is now the first deployment carrying #392 (master `922ad18`).
- **Pending: reader R2.** This release reads `base.fabric`, `scaleY` on image and text layers, whole-panel `fill` layers and the tee's `@6` (`docs/canonical-document.md`); nothing writes them yet. Builds without it refuse such a design predictably (`unknown field`, an unknown layer kind, or the template version reported as unsupported), never silently dropping anything. Designs without them are unchanged, byte for byte and hash for hash. From the first design saved with any of them, the floor is the first release carrying R2. `src/lib/optional-fields.test.ts` loads a design using every one.
- **17 Nov: the 24 h wait is waived for reader R2.** The owner waived it on 17 Nov, so the fabric, stretch, section-fill and tee `@6` writers may merge right after R2 is deployed, accepting that a rollback below R2 would show designs using them as unreadable (never lost) until beta rolls forward.
- **The tee's `@7` (18 Nov): reader and writer in one release.** New tee designs pin `tee-crew-short@7` (both sleeves print all round). Builds before it read such a design and validate it on the tee's panels, but cloud load reports the version as unsupported ("this app cannot open"), and recovery treats it as `unsupported`; nothing is dropped or overwritten, and designs on `@6` and earlier still open there. So from the first design saved on `@7`, beta can't roll back below the first release carrying it without those designs showing as unreadable (never lost) until beta rolls forward. Unlike `@6`, it skipped the separate reader release: the template adds no field, only a version, and its reader is the manifest itself. `src/lib/optional-fields.test.ts` loads a design on it.
- **The tee's `@8` (21 Dec): reader and writer in one release.** New tee designs pin `tee-crew-short@8` (sleeves phased from the body). As with `@7`, builds before it read such a design on the tee's panels but say they cannot open it, so from the first design saved on it the floor is the release carrying it.
- **Done: shape sliders beyond the tee (19 Nov).** The owner waived the 24 h wait and turned `VITE_SHAPE_ALL_GARMENTS` on for beta on 19 Nov (`docs/decisions.md`). **Rollback floor: `60f8cbe` (#416).** Never promote a deployment below it once a shaped hoodie, vest, crop top, dress or trousers has been saved. This release reads and renders a `shape` block on `hoodie@1`, `vest@1`, `crop@1`, `dress@1` and `trousers@1`, each with its own fields (`hemFlare`, `leftLegLength`, `rightLegLength` and `waistWidth` are new; `docs/canonical-document.md`). The writer ships in the same release but is off: the studio offers these sliders only when the build sets `VITE_SHAPE_ALL_GARMENTS=true`. Builds without the reader refuse such a design predictably (`$.shape: this template has no shape`, or `unknown field`), so cloud load shows it as unreadable and recovery treats it as `unsupported`; nothing is dropped or overwritten. Tee shapes are unchanged, byte for byte and hash for hash. The flag may go on as soon as this release is deployed; from the first such design saved, the floor is the first release carrying this reader. `garment-shape-maps.test.ts` loads, validates and renders a shaped design on each garment.
- **Shape sliders on the remaining garments (30 Nov): reader and writer in one release.** This release reads and renders a `shape` block on `slip@1`, `overall@1`, `gown@1`, `coat@1`, `suit@1`, `tailored@1` and `mixed@1`, with fields the earlier garments already use (`docs/canonical-document.md`). The writer is behind the existing `VITE_SHAPE_ALL_GARMENTS`, which is on for beta, so beta writes them as soon as this release deploys. Builds without this reader refuse such a design predictably (`$.shape: this template has no shape`), so cloud load shows it as unreadable and recovery treats it as `unsupported`; nothing is dropped or overwritten. Shapes on the tee, hoodie, vest, crop top, dress and trousers are unchanged, byte for byte and hash for hash. **Rollback floor:** from the first such design saved, never promote a deployment below the release carrying this PR's merge. `garment-shape-maps.test.ts` loads, validates and renders a shaped design on each garment.
- **Pending: fabric-reader M6.** This release reads six more cloths in `base.fabric` (`velvet`, `corduroy`, `tweed`, `organza`, `crepe`, `vinyl`) and five more pattern-piece fabrics (`velvet`, `corduroy`, `tweed`, `organza`, `crepe`; `docs/canonical-document.md`). The writer ships in the same release but is off: the pickers offer them only when the build sets `VITE_MORE_FABRICS=true`. Builds without the reader refuse such a design predictably (`$.base.fabric: expected one of …`), so cloud load shows it as unreadable and recovery treats it as `unsupported`; nothing is dropped or overwritten. Designs in the first ten cloths are unchanged, byte for byte and hash for hash. Turn the flag on only after this release has been deployed for 24 h; from the first such design saved, the floor is the first release carrying this reader. `fabric-fill-writers.test.ts` and `pattern-document.test.ts` load these designs.
- **Mood boards (4 Dec).** No document change: the board is stored in its own table, so designs are unchanged byte for byte and older builds are unaffected. The migration `20261204120000_flp_mood_boards.sql` is additive (one table, one write function) and replaces `flp_orphan_assets` so uploads pinned only to a board aren't listed as orphans; apply it before deploying the build that calls `/mood-board`. Rolling the app back just hides the board; the rows stay.
- **Colourways (2 Dec): reader and writer in one release.** This release reads and writes an optional `colourways` array on the canonical document (`docs/canonical-document.md`). Builds without the reader refuse such a design predictably (`$.colourways: unknown field`), so cloud load shows it as unreadable and recovery treats it as `unsupported`; nothing is dropped or overwritten. Designs without colourways are unchanged, byte for byte and hash for hash. **Rollback floor:** from the first design saved with colourways, never promote a deployment below the release carrying this PR's merge. The migration `20261203090000_flp_colourway_picks.sql` is additive (one table, one trigger, one function).
- **Done: imported fabric (9 Dec), reader and writer together.** This release reads, validates and draws an optional `base.customFabric` (a U3M import's maps, repeat and drape preset; `docs/canonical-document.md`), unconditionally, and the owner turned the writer on for beta the same day (`VITE_FABRIC_IMPORT=true` in Vercel Production, redeployed; `/api/health` reports it). Builds without the reader refuse such a design predictably (`$.base.customFabric: unknown field`), so cloud load shows it as unreadable and recovery treats it as `unsupported`; nothing is dropped or overwritten. Designs without an import are unchanged, byte for byte and hash for hash. **Rollback floor: `659e817` (#529).** Never promote a deployment below it. No migration: the maps are ordinary uploads. `custom-fabric.test.ts` loads, validates and draws such a design.
- **Publication licences (9 Dec).** Migration `20261209130000_flp_publication_licence.sql` is additive: `publications.licence` with a default, and `flp_publish_version` recreated with a trailing `p_licence text default null`. The build deployed before it calls the function by name without `p_licence`, which the default covers, so old code works against the migrated database, as it did for #527's `p_audience`. **Push the migration before merging; the new app needs the column.** Without it, every read of `publications.licence` fails: share pages and the public payload error, the studio shows published designs as private, and publishing fails. Confirm with `migration list` before merging. No document change, so the rollback floor doesn't move; rolling the app back leaves the column, which older builds ignore.
- **Remix off by default (9 Dec).** Migration `20261209150000_flp_remix_off_by_default.sql` recreates `flp_publish_version` with the same signature and grants; only a first publication's default for `allow_remix` changes, from on to off. Older builds keep working against it (the studio always sends the box's value), so it can be pushed before or after the merge; push it first so API clients get the new default at once. No document change, so the rollback floor doesn't move.
- **No reader-first wait (owner, 9 Dec).** A new document field's reader and writer may ship in the same release, and a writer's flag may be turned on as soon as its reader is deployed. The cost, accepted: a rollback below the reader shows designs that use the new field as unreadable (never lost) until beta rolls forward. So move the floor to the release carrying the reader as soon as the writer is on, and never promote a deployment below it.

## Rollback

- **Code:** redeploy the previous tag at or above the floor (Vercel → Deployments → promote), or `git revert` the offending merge and cut a new candidate.
- **Database:** forward fixes only; restore from backup if a migration damaged data (`docs/backup-restore.md`, Q09 #194).
- **Local demo:** check out the previous tag, `pnpm install --frozen-lockfile`, `pnpm build && pnpm preview`, then `node scripts/demo-reset.mjs`.
