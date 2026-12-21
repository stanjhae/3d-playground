# Product and delivery decisions (V03 #198)

Decisions that change scope or behaviour for the alpha (17 November until the entry of 9 Nov 2026, then 1 December until the entry of 11 Nov 2026), with the reason and who decided. Newest first. Each one links the issues it affects; an issue that a decision defers stays open, with a comment pointing here.

## 21 Dec 2026: T-shirt @8 is @7's model in a file of its own, its sleeves phased from the body

**Decided by:** the client's review (a pattern on the sleeves didn't match the body), by the zip jacket's method.

- **A new version, not a new table for `@7`:** saved and published designs on `@7` must draw exactly as they do, and the print space is kept per model file, so `@8` points at `tee-real-v8.glb`, a byte-for-byte copy of `tee-real-v7.glb` (188 KiB more in `public/models`, cached once per file).
- **Nothing else changes:** `@7` already printed all round, so `@8` keeps its print UVs, panels and frames; marks don't move on the upgrade.
- **Sleeve rows stay square to the arm,** as on the other garments: a stripe meets the body at the top of the shoulder and is up to 2.6 cm out by the underarm.

## 20 Dec 2026: Trouser suit @2 prints the outside of its cloth; its lining stays plain

**Decided by:** the client's review of 19 Dec ("some areas have not been fully colored"), by the zip jacket's method.

- **A new version:** `tailored@1` keeps its model, print space and pattern; `atlas-goldens.test.ts` and `e2e/tailored-print.spec.ts` pin how it draws.
- **Only the outside prints** (`outerSheet`): a print on the lining would show the outside's art mirrored through the openings. Plain, then: the linings at the neck, the cuffs, the hems and the jacket's front edge, and the buttons.
- **Each leg is lined up by its outer side seam** (`LEGS_SINCE`), so a check can break along the inner leg.
- **Pattern mode** has a recipe of its own: a hip-length jacket over trousers, without the waistcoat, shirt and tie. `@1`'s is one long coat; the switch says the pieces are simpler.

## 20 Dec 2026: Patterns is its own step, with two kinds told apart

**Decided by:** the client's review (19 Dec), built as the Patterns step the step bar had kept a place for.

- **The step is on** (`PATTERNS_STEP`), between Colour & fabric and Draw on phone and desktop, and Next walks through it. Pattern choices left Colour & fabric, which keeps colour, fabric and surface.
- **Two kinds, two tabs, each with its own None.** "Patterns in your colours" is the garment's base: one at a time, over the cloth colour, with a second colour of its own. "Ready-made prints" bring their own colours and go on one side or every side. Picking or clearing one never changes the other, or anything drawn, typed or placed.
- **The saved format did not change.** A pattern in your colours is the base pattern it always was, with more names allowed; a ready-made print is an image fill layer whose picture is a library asset. An app version from before 20 Dec refuses a design that uses one of the new pattern names, so a rollback past this release would leave those designs unopenable until it is rolled forward.
- **One size everywhere.** Sizes are told in centimetres. A print's size is kept as a share of the front, and on a garment whose sides are not measured to one scale a side's stored share is corrected, so sleeves match the body.
- **The catalogue is drawn in code** (`base-motifs.ts`, `scripts/prints/`), so it is ours and every tile meets itself; `docs/asset-rights.md` has a line per group.

## 20 Dec 2026: figures wear Pattern designs by default, ready garments keep their own size, and the fit is said in words

**Decided by:** owner (client review, 19 Dec: "the result remains identical regardless of the selected body size").

- **On by default (`VITE_FLP_FIGURE_DRAPE`, off with `false`).** Publishing, downloads, thumbnails and the virtual shoot now wait for the figure's own drape. If it doesn't settle in time, nothing is made and the studio says why; a half-draped picture is never published.
- **Each figure's drape is stored, with no migration.** It is kept in `flp_pattern_meshes` beside the standard one, under a hash of the pattern and the body together. The plain pattern's hash hasn't changed, so older builds, saved designs and the publish check read what they always read. Figure drapes stop being stored at 200 of an owner's 300, so they can't crowd out the ones publishing needs.
- **A ready garment is one size, whoever wears it (`true-size.ts`).** It used to be scaled with the figure, which is why every body wore the same fit. What it hangs from still follows the figure (the collar, shoulders and armholes, or the waistband); below that it keeps its own girth and length. This covers every ready model. Trousers and the fitted dress widen slowly down from the waist or bodice, because all at once they swelled at the belly.
- **Too small a size is drawn close but reported as it is.** Cloth isn't drawn in past 87% of its girth on the figure, since its layers would crumple; the room it lacks still counts, so the fit says tight.
- **The fit is measured from the cloth that is worn:** tight (touches the body), comfortable or loose, by chest, waist, hips and sleeves, in a sentence and as a three-colour map with a key. The old estimate from a size chart is gone. The strain map stays a pro tool behind `VITE_FLP_STRAIN_MAP`.
- **Pictures and the share page show size M,** the size the models are drawn in: the size picker is a studio view and isn't saved with the design.

## 20 Dec 2026: figures wear Pattern designs, draped on their own body on the device (prototype, off)

**Decided by:** owner (client review, 19 Dec: no avatar was displayed for a Pattern design, and the fit didn't change with the body).

- **The cloth collides with the figure that is drawn,** not with a capsule stand-in and not with an SMPL-derived body: the styled figure's mesh, posed and scaled as on the stage (`avatar-body-mesh.ts`). `three-mesh-bvh` (now 0.10.1) measures the distance from its skin once, on a 12 mm grid that is exact near the skin (`cloth/body-field.ts`), and the solver reads the grid. Asking the tree at every particle and substep would be about five million questions a drape.
- **The garment keeps its size.** Only where the pieces start moves to the figure's shoulders, hips and arms (`pattern/body-start.ts`); the pattern's lengths don't change. That is what makes one tee loose on Long line and close on Broad.
- **It runs on the device, in a worker, and is kept per figure; it is not precomputed.** Any change to the pattern changes every figure's drape, so there is nothing to compute ahead. Measured on the tee (1,506 particles), on a laptop busy with other work: 0.8 to 1.2 s a figure (grid 420 to 580 ms, solve 380 to 600 ms), and 3.3 to 4.6 s with the CPU slowed 4 times, as a phone. The main thread isn't held: frames stay at 17 ms once the figure is up. Trying a figure on again costs nothing (kept in memory). Storing each figure's drape with the design, so a reload doesn't repeat it, comes next.
- **Settled or not:** the drape status names the body the cloth on show was draped on (`usePatternDrape`, `body`), and each finished drape is a `pattern-drape` measure on the browser's timeline.
- **Off by default (`VITE_FLP_FIGURE_DRAPE`)** until publishing waits for a figure's drape, so no one publishes a half-draped picture. The standard drape, its stored meshes and the publish check are unchanged.
- **A worker of its own** (`figure-cloth.worker.ts`, 71 KB gzip): the ordinary drape's worker doesn't grow.

## 20 Dec 2026: Shirt and skirt @2 prints the outside of its cloth; its lining stays plain

**Decided by:** the client's review of 19 Dec ("some areas have not been fully colored"), by the zip jacket's method.

- **A new version:** `mixed@1` keeps its model, print space and pattern; `atlas-goldens.test.ts` and `e2e/mixed-print.spec.ts` pin how it draws.
- **Only the outside prints** (`outerSheet`): a print on the lining would show the outside's art mirrored through the openings. Plain, then: the inside of the collar, the cuffs, the open front and the skirt, and the buttons.
- **Pattern mode** keeps `@1`'s recipe (a shirt over a two-piece skirt), with frames cut to the new panels; the switch says it is simpler.

## 20 Dec 2026: Hoodie @2 prints the outside of its cloth; its lining stays plain

**Decided by:** the client's review of 19 Dec ("some areas have not been fully colored"), by the zip jacket's method.

- **A new version, as for the zip jacket:** `hoodie@1` keeps its model, print space and pattern; `atlas-goldens.test.ts` pins how it draws.
- **Only the outer sheet of the thick cloth prints** (`outerSheet`), not both faces as on `coat@2`: the hood, neck and cuffs are open, and a print on their inside would show the outside's art mirrored. The plain lining is what shows there.
- **The hood is measured from its centre-back seam**, not from the body: its two halves meet there, so a check runs on from one to the other.
- **Sleeve rows stay square to the arm.** The sleeves hang forward, so a stripe meets the body exactly at the top of the shoulder and is up to 4.2 cm out by the underarm, behind the arm. Slanting the rows to hide that would slant every print on the sleeve.

## 20 Dec 2026: Shorts suit @2 prints the outside of its cloth; its lining stays plain

**Decided by:** the client's review of 19 Dec ("some areas have not been fully colored"), by the zip jacket's method.

- **A new version:** `suit@1` keeps its model, print space and pattern; `atlas-goldens.test.ts` and `e2e/suit-print.spec.ts` pin how it draws.
- **Only the outside prints** (`outerSheet`): a print on the lining would show the outside's art mirrored through the openings. Plain, then: the jacket's lining, where it hangs open and at the neck, cuffs and hem, and the buttons.
- **The lapels** are the lining turned over, so they print as part of it (`faces: turned`); the belt loops print on both sides.
- **Each leg is lined up by its outer side seam** (`LEGS_SINCE`), so a check can break along the inner leg, and where the jacket, the top and the shorts lie over one another at three girths.
- **Pattern mode** has a recipe of its own: a jacket to mid-thigh over shorts to the knee, without the top under it. `@1`'s added full-length trousers, so its switch stays hidden; `@2`'s shows, and says it is simpler.

## 19 Dec 2026: every flat side is its garment's true shape, Pattern mode included

**Decided by:** the client's review of 19 Dec (a zip jacket whose flat sides were plain rectangles).

- **One source for a side's shape:** `apps/web/src/lib/side-shapes.ts`. The flat view, its thumbnails and tabs, the line on the 3D garment and the exported sheets all read it, so they can't disagree. A model garment shows the outline kept for it (`public/panel-outlines.json`) at once, then the one traced from the model when that has loaded; a Pattern-mode or sketched garment shows the pieces that print (`pattern-side-shapes.ts`), without waiting for the drape.
- **No rectangle stands in for a shape.** While a shape loads, the side is a plain neutral with no edge, and says so after half a second; it also says so when the shape can't load, or when nothing prints on that side.
- **The exception is true to the garment:** the first, code-built tee (`tee-crew-short@1`–`@3`, older saved designs only) is a tube whose cloth fills each side's rectangle edge to edge.
- **A new garment can't ship without its outlines:** `side-shapes.test.ts` walks every template version, pattern, starting pattern and starter sketch, and fails on a side with no outline or a bare rectangle.
- **The views point at each other:** pointing at a side, its thumbnail or its tab outlines it on the 3D garment; a tap on the 3D garment makes the tapped side the one being worked on. The camera doesn't move, and a drag, stroke or two-finger turn never counts as a tap.
- **Known limit:** a piece wider than its print area (the tee's and a boxy sketch's front and back) is cut off at the print area's edge, because no artwork reaches past it.

## 19 Dec 2026: Zip jacket @2; sleeves phased from the body on new versions only

**Decided by:** owner (client review, 17 Dec, item EH).

- **A new template version, not a rebuilt one:** the jacket's print UVs and print space change, so saved and published designs on `coat@1` would move. They keep `coat.glb`, its print-space table and its pattern; only new designs, and designs whose author takes the upgrade, get `@2`.
- **Phasing the sleeves from the body is a rule of the print space by template version** (`scripts/print-space-rules.mjs`, `SLEEVES_FROM_BODY_SINCE`), starting with `coat@2`. Tables already shipped are never re-phased; `print-space-sleeves.test.ts` pins every one. The hoodie, mixed, suit and tailored get it with their own `@2` (H2).
- **Both faces of the cloth print** on `coat@2` (`bothFaces`): the model's thick cloth has its outer normals pointing in on the band, cuffs and collar, and printing the unseen inner face costs only atlas.
- **The pattern's zip is sewn shut and its hem band is whole**, as the model is worn: an open front would hang apart in the drape, and a band cut at the zip can't be imported back unambiguously from our own DXF or SVG (its ends are all the same length).

## 19 Dec 2026: one Playwright run at a time, through the shared lock

**Decided by:** the owner (19 Dec): with eight sessions on one laptop, concurrent e2e runs froze it.

- Every Playwright command runs through the shared lock script, which waits until no other session is running e2e: `/Users/rollo/Desktop/Code/3d-playground/.claude/e2e-lock.sh <playwright command>`.
- At most two workers (`--workers=2`). While iterating, run only the specs you touched; run the full suite once, at the end.
- The wait can be long: start the command in the background and carry on with other work. If the lock can't be taken (a permission error), stop and report it rather than run e2e unlocked. Unit tests (`pnpm test`) are not affected.

## 19 Dec 2026: the step bar, advanced steps and lazy design creation (Foundation)

**Decided by:** the owner, from the client's review of 17 Dec (phone and laptop), as the shared model the round's sessions build on.

- **One step bar, the same on phone and desktop:** Garment · Colour & fabric · Patterns · Draw · Text · Graphics · Upload · Edit sketch\* · Sewing pattern & pockets\* · Publish. One ordered list, `STUDIO_ENTRIES` in `apps/web/src/lib/studio-entries.ts`, drives the desktop rail, the phone bar (`phoneBarEntries`), Next (`nextEntry`) and the guided first run; nothing else keeps an order of its own. Each entry names the panel it opens as the store keeps it: one of the four `createStep` values, unchanged (`select|color|design|share`, carried as `?step=` and in `step_viewed`), and on the design step a `designTool` (`tool_opened`). New entries are new ids, not new steps: `patterns` and `sketch` are tools of their own; `sewing` opens the old `trims` tool, so `tool_opened { tool: 'trims' }` keeps its meaning.
- **Flags hide entries:** Edit sketch needs `VITE_FLP_SKETCH`, Sewing pattern & pockets `VITE_FLP_TRIMS`; Patterns stays out of the bar behind `PATTERNS_STEP` (a constant, false) until its panel exists. (On since 20 Dec, above.)
- **Panel slots:** each new entry's panel is a component in its own file under `components/editor/steps/` (`PatternsStepPanel`, `SketchStepPanel`, `SewingStepPanel`), mounted by `StepSlot` in `routes/create.tsx`. A later session replaces its slot file, not the switch. Today: Patterns links to the pattern choice on Colour & fabric; Edit sketch holds today's sketch entry; Sewing pattern & pockets holds today's Pockets & buttons panel.
- **The advanced rule:** an entry marked `advanced` (Edit sketch, Sewing pattern & pockets) is for experienced designers. It is drawn in the soft orange (the flare's tone, its words in the darker flare ink for contrast) with an asterisk, and says "advanced" to a screen reader. Its panel opens with a written "Advanced" tag and one line, "For experienced designers. You can skip this step." (`AdvancedStepHeader`), in a section named "<entry>, advanced". Next walks the basic entries only: from Upload it goes to Publish and offers "Advanced steps" as a quieter link to the first advanced entry; from an advanced entry it goes on through the rest of them to Publish.
- **Only the current step is highlighted:** the orange flare and "new" dot on Graphics (`railEntryFlare`, 5 Dec, point 7) are gone; the orange now means advanced.
- **Lazy creation:** a tap on a garment starts the design without spending a design slot. `startDesignFromGarment` (`lib/design-start.ts`) sets the studio to a blank draft of that garment and opens `/create?garment=X&step=select&fresh=1`; nothing is written to the account, the 20-design cap is untouched, and the garment can still change. The first real change, by the rule a guest sketch is saved by (`canonicalSketchHasWork`: the cloth, a panel or the shape differs from the blank template), makes the cloud design from the document as it is then; the studio keeps its document, undo history and tool (`attachCloud`), edits made meanwhile are saved by autosave, and the address becomes `?cloud=`. Exactly once: the create is single-flight, and its request (one mutation key with its document) is kept in the tab's session storage until answered, so a reload in flight replays the same request, which the server answers with the same design. At the cap the draft stays and says why. My Studio's "Create a …" button still creates at once until the new-design page moves to the tiles (plan B5).
- **Flags taken away on beta:** `VITE_FLP_LANDING_DEMO` (the landing's Live Demo) and `VITE_FLP_STRAIN_MAP` (the strain map) are off on beta, listed in `/api/health` and `docs/deploy.md`. The e2e default profile (`all`) leaves them off as beta does (`HELD_BACK` in `playwright.config.ts`), so the suite proves what beta shows; their specs skip, saying so, and `E2E_FLAGS=every` runs them.
- **Shared files change only by a small PR:** `studio-entries.ts`, `design-start.ts`, `editor-store.ts`, `create-steps.ts`, `create-search.ts`, the rail model in `StudioRail.tsx`, the slot switch in `create.tsx`, `studio-flags.ts`, `health.ts`, `playwright.config.ts`, `e2e/helpers.ts`, `docs/deploy.md` and this file belong to the Foundation owner. A session that needs one changed sends a small PR of that change alone (an entry, a flag, a helper), not a change inside its own feature PR.

## 15 Dec 2026: Trousers @2, draped on a form with a seat and thighs

**Decided by:** rough-edges review of the 3D view (15 Dec), item 3.

- **Why they were flat:** `trousers@1` was baked on the bake form's hips capsule cut off at 0.86 m and the bare leg capsules, so the cloth hung from the waist as a sheet 13 cm deep at the seat and 12 cm at the thigh, and its waist was a ring a third as deep as wide, which stood off the figure at the back (`docs/evidence/avatars-2026-12-14/trousers-side-garment.jpg`, `back-in-trousers.jpg`).
- **The fix is the form, not the pattern** (`BAKE_SEAT`, `bakeColliders({ legs })`, `pattern-bake-finish.mjs`): for a garment with legs the hips capsule becomes a seat from 0.84 to 0.905 m, and each leg gets 19 short capsules from the crotch to the knee, each 1.2 mm thinner than the one above (a capsule has one radius, so a taper is a run of them; three showed as rings). The cloth is the same pattern, `trousers@2` being `@1`'s recipe, so its pieces, frames and print layout hash the same as `@1`'s (`templates.test.ts`), and marks keep their size and place on upgrade (`upgradeKeepsSize`).
- **The hem hangs 1.9 cm higher** (0.058 against 0.039 m): the seat and thighs take up that much of the leg's length. The trousers still reach the ankle on both figures.
- **The pattern stays as it is.** The figures' thighs are about 57 cm round and the trousers' about 45 per leg; a closer fit needs a fork in the pattern (a leg each), which would move every print frame. Not done here.
- **A new version, not a rebake of @1:** a saved design keeps `trousers@1` and its GLB, and `TemplateUpgradeBanner` offers @2. Its words now name the garment (`upgradeCopy`), so trousers aren't offered "the new 3D T-shirt".
- **Checked:** half-depths 115 mm at the seat and at least 98 at the thighs, the waist ring 0.72 as deep as wide against the figures' 0.63 (`avatars.test.ts`); the leg and seat checks pass on @2 as on @1; belt loops 8.5–9 mm under the waist edge on @1 and @2 (`garment-mesh.test.ts`). The Trouser suit (`tailored`, about 20 cm deep at the seat) and the Shorts suit (`suit`, about 28 cm) were measured on both figures and already have depth: unchanged.
- **Skin over cloth:** compared worn against Ghost shots on both figures, the only new skin-coloured pixels where the Ghost shows cloth are at the waist opening, where the Ghost sees the inside of the back panel that the body covers when worn (the opening is deeper now). No skin shows through the cloth.
- **Known:** a small fold stands out at each side seam just under the waistband on @2 (a fainter one on @1), from the waist gathering in to the seat. Widening the seat (1.02 to 1.08) and moving the thighs did not change it.

## 15 Dec 2026: patches, rivets, snaps and ribbed cuffs and hem band

**Decided by:** client feedback (15 Dec): the four trims the owner named as "next in line".

- **A patch is a kind of pocket, sewn all round** (`style: 'patch'`, `garment-trims.ts`), as the woven label is. It gets the pocket's placement, drag, keyboard, 3D corner handles, duplicate, mirror, save and undo without a second set, and its own size range (25–160 mm), shapes (`shape`: left out for a rectangle with rounded corners, `circle` as tall as wide, `shield`) and art: a few words (`text`, up to 24 characters) or a library graphic (`graphic`, a `GRAPHIC_IDS` id), never both, in a thread colour (`ink`). It stands off the cloth a little more than a label (1.7 mm, a slight dome), with a close-set stitch round its edge, whatever its shape. Pockets, labels and patches share the six-a-garment cap.
- **A patch's words are drawn on a canvas of their own,** in a heavy system sans, fitted inside a margin and split into two even lines on a squarish patch (`patch-art.ts`). They don't use the studio's text layers or fonts: a patch's lettering is embroidery, not print, and this keeps the text-rendering work (another session) untouched. A graphic is the library's SVG filled with the thread colour.
- **Rivets and snaps are kinds of button** (`style: 'rivet' | 'snap'`), so they place, drag, resize and save as buttons do, are counted apart ("Rivet 1", "Snap 1"), and share the 24-a-garment cap. Each has its own size range (rivet 6–14 mm, snap 9–22 mm, `buttonSizeLimits`) and six metal finishes (`METAL_FINISHES`: nickel, which is the eyelets' and zip's metal, brass, antique brass, gunmetal, copper, black). Their 3D shapes are lathed 15 mm across like the button's, so `buttonMatrix` sizes them alike: a rivet is a low dome on a flange, a snap a flat cap with a pressed ring. They're turned from the cloth up to the cap so their faces point out (`studShapes`); the four-hole button's lathe runs the other way and is inside out (normals in), which this pull request leaves as it is. A patch throws a 2.5 mm shadow at 30%, not a pocket's 9 mm at 50%: it stands barely off the cloth.
- **Ribbed cuffs and a ribbed hem band belong to the garment, like the collar** (`cuffs`, `hem`: a depth of 20–120 mm and an optional own colour). They're swept onto the garment's open edges: the sleeve ends are the two loops that don't go round the body, furthest out on each side (`findCuffs`), the hem the lowest loop that does (`findHem`), both found by the open-edge walk the neckline already used (`findOpenings`, `neckline.ts`). A cuff runs on along its sleeve, a hem band down, each drawn in a little at its edge as rib pulls in.
- **Only where there's an open edge.** Of the ready-made models, the tee takes cuffs and a hem band and the crop top takes cuffs; the hoodie, coat, suit, tailored jacket and two-piece are modelled with thickness all round (no open edges), so they say why and the switch is off. Cuffs are offered only on garments with sleeves (`garmentHasSleeves`), so a dress's or vest's armholes are never taken for sleeve ends; trousers' legs aren't a hem.
- **On a drawn garment, the bands are knitted onto the drape, not draped:** `cuffs` and `hem` are stored in the pattern's trims but left out of what the cloth worker drapes (`withoutBands`), so turning one on or changing it never drapes again; they're swept onto the drape's own open edges. A pattern takes cuffs when a piece has a cuff edge, and a hem band when one has a hem.
- **The spec sheet lists them as bought or knitted parts,** not pattern pieces: a patch by shape, size and art, a rivet as cap and burr, a snap as cap, socket, stud and post, each with its finish; the bands as 1×1 rib with their depth.

## 15 Dec 2026: the bomber is a sourced model, prepared at import; sleeves are bent down, not the figure's arms put out

**Decided by:** owner (sourced models look more finished than the baked ones; licensed CC BY files supplied), and this change for the pose.

- **Sourced, prepared, credited.** The bomber is "Bomber Jacket" by cahendricks (Sketchfab, CC BY 4.0), credited through `garmentCredit` like the Style3D garments. The baked bomber (our own pattern, PR #576's first version) stays on branch `claude/bomber-baked` as the baseline it was compared against (`docs/evidence/sourced-jackets-2026-12-15/`): the sourced one has real folds, pockets and rib detail and reads like the hoodie; the baked one reads smooth and plain. Its pattern recipe stays the bomber's sewing pattern.
- **Geometry apart from registration.** Picker entry, category, fit table, print spots and start trims are keyed by `bomber@1` and its garment id; the model comes in through `scripts/prepare-sourced-garment.mjs` (`templates/bomber.prepare.json`) and `scripts/build-template.mjs` (`templates/bomber.pieces.json`), so another file can replace it by those two specs and a regenerate.
- **Arms down, at import.** The download holds its arms out (about 40° below level); the figures stand with arms down. Bending the sleeves down at import (smoothly across the armhole, the body left as it is) keeps every garment in one pose, the natural look, and costs nothing at runtime. A second, arms-out figure pose was not built: the existing garments are fixed meshes whose sleeves hang down, so an arms-out figure would come out through every one of them; a toggle would need every garment re-posed or rigged. The figure's arm then follows the bent sleeve as for the other downloads (`MODEL_ARM_POSE`, measured).
- **Plain cloth.** The painted base colour, metal/roughness and occlusion maps are dropped; the normal map (folds, quilting, rib) is kept at 1024², which survives any colour. The zip pull is kept as hardware; the zip itself was painted, so it is a start trim.
- **What it does not do yet:** the print meets itself across the shoulder line less well than the baked one (82% of a check's cells against 97%: the shoulder runs along the rows, as on the tee); the figure's cover leaves a few pixels open at the centre back under the rib hem on both tall figures; no collar trim (the collar is the model's own, no neckline to sew to); no Shape sliders.

## 15 Dec 2026: new jackets are baked from our own patterns, and start with their trims

**Decided by:** owner (more ready-made jackets: bomber, trucker, field jacket; everything generated in-house).

- **Baked, not downloaded.** The zip jacket and hoodie are Style3D models; new garments may not use third-party models, so each jacket is a pattern recipe draped and baked like the D1 garments (`bake-pattern-glb.mjs`). Prints map from the pattern frames, so every side prints to its seams; the model hangs on the house arm, so no arm pose is needed.
- **Collars, zips, buttons and pockets are start trims,** not modelled cloth: a new design on the template starts with them (`garment-start-trims.ts`, through `createEmptyCanonicalDocument`). They stay editable (recolour, move, remove). The rib band and cuffs are cloth, since they change the drape (the blouson gathers into them).
- **No Shape sliders on the bomber yet.** The sleeved sliders sort sleeves from the body by separate mesh pieces; a baked jacket is one welded mesh. Telling them apart by print region needs the rig to read UVs, left for later rather than widened here.
- **Rib collar on a long-sleeved baked jacket:** the neckline finder took long sleeves hanging beside the body for openings below the middle, and found no neck. An opening that is long and beside the body (within 22 cm in x) is now taken as an arm whatever its height (`neckline.ts`); the other garments' necklines are unchanged (`garment-mesh.test.ts`).
- **The trucker's yoke and panels are cut pieces** (`cutPiece`, `families.ts`): a straight cut across or down a piece, its seams re-routed (a side seam over two pieces becomes a chain) and the two halves sewn along the cut. `layoutFrames`'s `assemble` lays the pieces cut from one front in that front's own frame, so they print as one panel. Pockets, tabs and buttons stay start trims; the waistband and cuffs are cloth (`banded`), the waistband eased onto the body by 6 mm a side.
- **Cut pieces through grading, the size chart and import.** Grading grades pieces cut from one (same panel and placement, none a body on its own) as the one body piece they make (`cutGroups`); the size chart measures their joined outline (`joinCutPieces`). The exporter labels every stretch of a chained seam, naming all its pieces from the whole side; the importer takes a label on three or more pieces only with the pieces named, skips an edge our export labelled for another seam, reads a front yoke as front cloth, not a band (`roles.ts`), and, when the file marks its mirrors (DXF "mirror of", SVG "(mirrored)"), takes only those as mirrors, so the trucker's two side panels stay two pieces.
- **Pattern import can read the bands back:** a band piece's top edge may gather onto a body or sleeve hem, and a collar-role piece may close on itself (`auto-sew.ts`), so the bomber's exported pattern sews back up.

## 15 Dec 2026: belt loops start under the cloth's edge; free resize and drawn-garment handles in 3D

**Decided by:** rough-edges review of the 3D view (15 Dec).

- **The waist a belt loop hangs from is where the cloth ends, not where the surface map snaps to** (`SurfaceMap.covers`, `surface-map.ts`; `topOfCloth`, `garment-trims.ts`). `locate` snaps a point in a seam's sliver onto the nearest cloth (`SNAP`, 0.012 of the panel), and that snap reached past a free edge as well: on the trousers it put the waist 15–20 mm above where the cloth stops, so loops placed 8 mm under it started above the waistband and their top rows were clamped onto the edge. `covers` answers without the snap, `topOfCloth` bisects to 0.1 mm, and the loop row hangs from the lowest edge under any loop (each loop's own column, not just the middle). Measured on the trousers in 3D, a loop's top is now 8.5–9 mm under the waist edge (it was 0.2–0.4 mm above). Trousers are the one garment that takes loops; both figures and the garment alone share this placement.
- **A 3D resize reads the drag along the item's own axes on screen** (`resize-3d.ts`). A side handle or a Shift corner splits the pointer's travel into across and up in the item's projected frame, then gives the flat side's own result (`stretchEdge`, `scaleCorner` free, `resizeTrimFromCorner`): the same rules, range limits and legibility floor, not a second set. Seen side-on, where the two axes are one line on screen, it falls back to proportional, so it never jumps. Buttons stay round and print patterns square, as on the flat side.
- **Side handles only where they fit:** each is a 44 px target, shown only when it is at least 44 px from the drawn corner handles beside it and from the item's middle on screen; the corners always come first. The flat side's keyboard and panel controls remain the way to resize without a pointer.
- **A drawn garment's trims are resized on the drape from the Pattern editor's pick** (`trim-resize-3d.ts`, `PatternResizeHandles.tsx`). Its pockets and buttons are cloth sewn into the drape, in millimetres on their piece, so the handles sit where the piece's point drapes, and the change is one `setPattern` on release: one re-drape and one undo, as an edit on the sheet. Re-draping on every move would be seconds per frame.
- **Ready-made Trousers' depth (item 3) goes in its own pull request,** as template version 2: it needs a new bake form, print space and outlines, and is much larger than these two (see below).

## 15 Dec 2026: bold, italic, underline and line alignment for text

**Decided by:** owner (the client's 11 Dec mockups show them; built before replying to the client).

- **Stored only when on.** A word carries optional `bold`, `italic`, `underline` (each `true` or left out) and `align` (`'left'` or `'right'`, left out when centred) in the canonical document. A design saved before these existed has none of them, so it validates, opens, draws and saves exactly as before; no migration of the stored shape. The validator refuses `false` and `'centre'` (one form per look, as `curve` and `tracking`). A regular word asks for the same font string and the same font-load key as before, and the atlas goldens pass unchanged, so `ATLAS_COMPILER_VERSION` stays 3.
- **Real faces where the font ships one; otherwise a drawn slant for italic, or the button is off with a reason.** Per face:

  | Face (family, drawn at) | Bold | Italic |
  | --- | --- | --- |
  | Serif (Cormorant Garamond 600) | real 700 | real italic (600, and 700 when bold) |
  | Sans (Outfit 600) | real 800, under its own name `Outfit Heavy` | slanted 12° |
  | Slab (Roboto Slab 700) | real 900 | slanted 12° |
  | Condensed (Oswald 600) | real 700 | slanted 12° |
  | Mono (Space Mono 700) | off: already the heaviest Space Mono | real italic (700) |
  | Script (Pacifico 400) | off: one weight | off: it already leans |
  | Marker (Sedgwick Ave 400) | off: one weight | off: hand-drawn slant |
  | Gothic (UnifrakturMaguntia 400) | off: one weight | off: blackletter stands upright |

  A slant is a 12° shear the atlas draws itself, so it is the same on the flat side, the 3D garment, the share page, Virtual shoot and the exported sheet (all draw through `rasterizeLayers`), on every browser; a browser's own synthesised bold or italic differs between Chrome and Safari, so it is never asked for. Emboldening a one-weight face by stroking its letters was rejected: it closes the counters of Script and Gothic and fights the Outline. Underline is drawn by the atlas for every face. A style a face can't draw stays stored, so switching back to a face that can brings it back; the button shows off and disabled, with the face's reason beneath it.
- **Outfit 800 under its own family name.** Adding a weight of 600 or more to the `Outfit` family would make the browser pick it for the 600 a regular Sans word asks for (only 300–500 are bundled), changing every Sans word already drawn. `Outfit Heavy` is registered from the same `@fontsource/outfit` files in `src/text-style-fonts.css`.
- **Font weight on the wire.** Six faces are added (Cormorant 700, 600 italic, 700 italic; Roboto Slab 900; Oswald 700; Space Mono 700 italic; Outfit 800). They sit behind `unicode-range`, so the browser fetches one only when a word draws in it: an editor with no bold or italic word loads nothing more, and the JS budgets are unchanged (`scripts/check-budgets.mjs`). Publishing waits for a styled word's face as it does for a regular one (`atlas-status.ts`).
- **Line breaks added, so alignment means something.** A word was one line (the box was an `<input>`; a phrase too long for the panel is split by the studio into two words in a group). Alignment on one line changes nothing, so leaving it out was the alternative; the mockups show it, so a word may now hold up to four lines of 32 letters (Shift + Enter in the Text box, the selected item's Text box and on the garment; on a phone, whose keyboard has no Shift + Enter, Return breaks a line and Add or leaving the box places it). Lines are 1.15 em apart, centred on the word's point, and line up inside the widest. One line is drawn exactly as before. A word the studio splits for you is still two words, as before.
- **Arc and letter spacing with each style.** Every style is drawn letter by letter on an arc or with spacing, as the plain word is. On an arc the lines run round one centre, each a line's height further in or out; the circle is sized so no line bends further than the arc asked for (an inner line of a tight arc otherwise curled into a ring), and a single line keeps the arc it always had. The underline follows the arc.
- **Shortcuts on desktop only:** ⌘B / ⌘I / ⌘U (Ctrl elsewhere) for the picked word, or for the next word with the Text tool out, also from the word's own text boxes; not in other fields or dialogs, and not listened for on a touch-first device. Alignment has no shortcut: the usual ⇧⌘L / ⇧⌘E / ⇧⌘R clash with Export (⇧⌘E here) and the browser's reload (⇧⌘R).
- **Analytics unchanged:** no new event, and no property carries typed text.

## 15 Dec 2026: the phone stage's chrome moves off the stage; Next walks Upload; pocket type before Add pocket

**Decided by:** the owner's pass over the known rough edges before replying to the client (feedback of 11 Dec, the client's mockups). Before and after: [evidence/panel-rough-edges/](evidence/panel-rough-edges/).

- **Nothing sits over a phone's stage on Design but the camera views under it.** The Flat view / 3D view switch heads the tool panel instead of the stage's top, and the Draw note is one line under it (`StageNote`, `CameraPresetBar.tsx`); the 13 Dec entry left both as the reason the garment was smaller on the design tools and the notes covered its hem. The camera views show on Garment and Colour & fabric too, so the stage is the same height on every tool. Measured with the stage's own hit test (`e2e/panel-rough-edges.spec.ts`): the tee fills 90% of the stage's height on every tool at 392 x 850 and at 360 x 640 (was 70% and 67% on the design tools). The cost is panel room: the switch and the note take about 70 px of the tool sheet on the design tools; on a 640 px screen the Draw panel's title still shows under them.
- **At lg the notes stay with the camera bar but in its flow,** so the bar's box (`data-stage-overlay`) includes them and the garment is framed above them. Text's Tap to place note is not repeated at the head of a phone's panel: the Text panel already says it under Tap to place.
- **Upload is on Next's walk** (reverses the 12 Dec choice to leave it off): Next follows the phone bar's order, every tool in it. Upload's empty state says how to go on without a picture ("No picture to hand? Press Next to go on.").
- **The pocket type is chosen first, by picture** (client mockup): Patch, Chest, Cargo with flap, Woven label, a radio group in the shared choice look (`PocketTypePicker`, `TrimPresets.tsx`). Choosing places nothing; Add pocket adds the chosen type, by a tap on the garment or straight onto the side being worked on from the keyboard. The type is kept while the panel is open and starts at Patch. The woven label is one of the four because the code makes it as a pocket; its button reads Add label.
- **Edit sketch and Pattern under the garment on the Garment step** (client mockup) surface the existing entry points rather than add new ones (`GarmentActions`, `garment-actions.ts`): each asks its entry point (`SketchRailEntry`, `PatternSwitch`) to do what its own control does, and a guest's folded "shape" section opens for it. Edit sketch shows only when this browser holds the design's sketch (the sketch is kept per browser, as before); Pattern only where Pattern is offered (`usePatternAvailable`).

## 15 Dec 2026: Vote's feed and top picture start from its HTML

**Decided by:** owner's target for the Vote page on a slow phone (LCP clearly under 2.5 s, aim 2.2 s), after #567 left the median at 2.51 s. Evidence: `docs/evidence/vote-lcp-2026-12-15.md`.

- **Why:** the LCP is the top tile's picture. Its request waited on two things in a row. First the feed (`/api/flp/public/feed`, no-store, 0.3–2.3 s of function time on beta), which itself waited on the 170 KiB entry script (about 1.5 s on the throttled profile), because only the app knew to ask for it. The picture itself is small (11–23 KiB) and is never lazy or late to render, so a format or size change would not have moved it.
- **What:** `vote.html` loads a 682-byte script ahead of the entry (`src/boot/vote-boot.ts`, `src/lib/vote-boot-feed.ts`), `async`. It is built separately by `scripts/prerender-landing.mjs` (no imports, refused otherwise) and lives in `/assets/` with a content hash. For a visitor it starts the feed. When the feed answers, it preloads the first design's picture with `fetchpriority=high`. The app takes that response once (`takeBootFeed`) rather than asking again, while it is fresh (`PREFETCH_MAX_AGE_MS`) and the session is signed out.
- **Not a server render.** Writing the first page of the feed into `vote.html` would have made the page itself no-store and function-rendered, adding the feed's 0.3–2.3 s to TTFB for everyone. The page stays a static file.
- **What it doesn't change:** it makes the same anonymous request the page already made signed out, with no cookie or token, and reads only whether a session is stored (`flp-auth` in localStorage, `storage-key.ts`), never its contents. The feed and the share page stay no-store, only listed pictures sit on the edge, and unpublishing still purges them (`edge-purge.ts` untouched). With a session stored, or in compare mode, the script does nothing and the page loads as before. Guest builds (`AUTH_REQUIRED` false) don't get the script.
- **CSP unchanged:** the script is a same-origin file (`script-src 'self'`), not inline.
- **Guard:** `e2e/voting.spec.ts` checks, on a production build, that `vote.html` loads the boot script, that the top picture is preloaded with high priority, and that the feed's first page is read once. Unit tests cover the script (`vote-boot-feed.test.ts`), the hand-over (`vote-feed-prefetch.test.ts`) and where the tag goes (`route-heads.test.ts`).
- **Beta's real number** can only be measured after deploy: `node apps/web/scripts/vote-lcp.mjs https://beta.fashionleadervote.com 5`. What the feed costs on the day still decides it: with a feed under about 1 s LCP is the first paint (about 1.7–1.9 s), and with a 2 s feed it is about 2.6–2.9 s.

## 15 Dec 2026: sketched hems hang level at the seams; the round body's torso seams bend

**Decided by:** review of the round drape's side views (14 Dec evidence).

- **Hems are trued to their seams** (`trueHems`, `interpret.ts`). A flared panel hangs with its seams near upright, so it turns, and a hem drawn level across it slopes down to the seam: front and back sewn there dropped to a V, 13–38 mm below the hem beside it on the flared skirt, A-line dress, shorts and trousers, on either body. A pattern cutter curves such a hem: on a flare towards an arc about the point its seams meet carried up, on a splayed leg square to the leg's axis. The sketch reader now does 0.6 of that turn (`HEM_TRUE_SHARE`): the full arc overshot, because the seams keep part of their flare on the body (the drop went by 0.4–0.7 of it). Hem ends only ever move up their seams, both sides alike; lengthening a shorts inseam twisted the leg. Now within 10 mm of level at every seam on every starter, either body. A hem within 3° of square (the boxy tee's) is left as drawn, and so are sleeve cuffs. It changes the pattern a sketch makes, not the drape engine: a design keeps the pattern it was saved with. A hem whose truing would leave an outline that crosses itself (one traced from a photo can zigzag) is left as drawn, so the drawing's own fault is the one reported; reading a pattern back into a sketch undoes the truing first (`untrueHems`), so drawing it again trues it once, not twice.
- **Seams bend like the cloth either side, on the round body: drape engine 4.** Bending links ran only within a piece, so every seam was a free hinge. The boxy tee's front and back each hung flat and met at the side about 110° apart, a hard light-and-dark line down the seam below the sleeve (the scallop's fix on 14 Dec only smoothed its shading); a shorts leg hung as a flat slab, pointed at its outseam, which from the side shot's slightly raised camera read as a V even with the hem level. Links across each plain seam (`seamBendLinks`, `build-cloth.ts`), as long as the far vertices are apart with the pieces laid flat, bring the tee's to about 20°. A seam bends four times as stiffly as the cloth (`SEAM_BEND_STIFFNESS`), its two allowances stitched under it: at the cloth's own stiffness it was still the sharpest bend on the tee's side, its shading 11° off its faces against 7° beside it; at four, 9°. They come in only once the seams are sewn (`ClothInput.late`, `solver.ts`): a skirt's and trousers' pieces start flat in front of and behind the hips, folded right over at each seam, and bending there from the start twisted a shorts leg. The engine-2 flat body is unchanged. Engine 3 only ever draped on development builds, so nothing stored on beta is left behind.
- **The tee's diagonal line from the underarm towards the front hem is the sleeve's shadow**, from the studio's key light, not a fold: no edge of the front panel there bends more than 23° on either body. It is left as it is.

## 14 Dec 2026: the styled figures' joints and depth (item 6.4)

**Decided by:** owner (not waiting for the client to name joints: audit every one).

- **Full depth (`STYLED_FIGURE_DEPTH` 0.86 → 1).** The shallow figure was there so pattern-draped garments sat over it; the skin cover (`coverSkin`) already sinks or leaves out any skin a garment doesn't reach, and on all 13 garments, both figures, four views, nothing new showed through. The procedural body and the per-garment tables in `avatar-geometry.ts` (`MODEL_SHOULDER_LIFT`, `MODEL_ARM_POSE`, `MODEL_LEG_POSE`) are measured against the procedural body, not the styled figure, so their numbers don't change and `avatars.test.ts` passes unchanged.
- **Shoulders by weights, not by the collarbone.** Turning the collarbone with the arm was tried (14% and 30% of the arm's drop): with the arm's joint held where the sleeves hang, it pulled a ridge over the shoulder. Instead the skin's hand-over from collarbone to upper arm is spread over the shoulder cap at load (`easeShoulders`, the figure's own copy of the weights, once per model).
- **Slight bends, kept small.** Elbow 0.06 rad (0.1 brought the tall female figure's hand forward over the tee's hem from 3/4, 1.05% skin on cloth against `fit-evidence`'s 1%, 0.84% at 0.06; 0.17 put the hand's shadow on the thigh and pulled hands out of long cuffs; long sleeves stay straight, `ArmPose.longSleeve`), knee 0.09 rad, toes out 0.1 rad. Feet are set flat as at rest; that dropped the toes into the gown's hem, so feet are now measured like hands (`FOOT_HIDDEN_SHARE` 0.2, between the trousers' 5–7% and the gown's 31–36%).
- **Plumb from the side (15 Dec).** The ankle was aimed at the procedural body's ankle, under the procedural hip, which stands about 2.4 cm forward of the figure's: the feet stood ahead of the hips and the figure read as leaning back. Each ankle is now under its hip (`ANKLE_UNDER_HIP` 0), measured from the bones: ear, shoulder, hip and ankle on one line, the knee 2.1 cm forward of it.
- **Armpits and ankles shaped at load (15 Dec), as the shoulders are.** The front of the armpit hands over from torso to arm in a centimetre or two across four bones; its whole weighting is averaged with its neighbours' four times (`easeArmpits`). Twelve passes over a wider region made a notch, and easing the shoulder cap further down sharpened the crease. Above each heel the lower leg is taken in behind by up to 30% of its half-depth and 10% at the sides (`shapeAnkles`), for an Achilles hollow; the ankle bones themselves would be one or two vertices of an 8–16-vertex ring, so they are left. All three run on the figure's own copy of the skin, once per loaded model.
- **A top's hem and the trousers' waistband (15 Dec).** Low-poly hip and thigh triangles crossing a hem, a corner poking through the cloth and one bare below it, were dropped whole, opening the white notches below the vest's and tee's hems (83 such triangles on the female in the vest); likewise 66 crossing the trousers' waistband upward, the jagged edge above it. They are now kept, as a sleeve's were (`hemTriangle`), but only where what pokes lies under the cloth: a thigh 2–3.5 cm out through the suit's shorts (or the dress, on the female) still goes, or it shows on the cloth (it did, on the first try). Capping how far bare skin above the waistband sinks was tried and reverted: it left teeth. A narrow dark band stays between the belly and the waistband: the trousers' waist stands off the figure (below).
- **Left, with the reason.** The male upper arm from the side is the model's: 12.5 cm deep a quarter of the way down, 10.6 cm halfway, the same with or without the shoulder easing (10.9 cm), against a 26.3 cm torso. The faint line low on a bare back in the lab is the arm's cast shadow where the key light only grazes (gone with shadows off; no split vertex or hard normal in either mesh). The trousers are a flat tube from the side in Ghost view too: the garment's model, not the figure, to be handled separately; the figure's hips poke up to 6.7 cm through it, which is also what dents the bare back above their waistband.
- **No new model files.** All of it is at runtime; the GLBs and their bytes are unchanged.

## 14 Dec 2026: the round drape body is on by default

**Decided by:** the round drape's checks against the flat body (14 Dec), on the client's 11 Dec feedback (clip 11).

- **On unless `VITE_FLP_ROUND_DRAPE=false`.** Garments made from a pattern drape on the round dress form, drape engine 4 (engine 3 until 15 Dec, see that entry). `false` gives the flat body, drape engine 2, as before. Beta never set the flag, so beta drapes round from its next build.
- **Existing designs keep their drape.** A design with a stored engine-2 drape opens with it and is not simulated (`findReady`). It moves to the round engine when it is draped again: after an edit, or when it is opened with no stored drape (a draft closed within 30 s of its drape and never published). Publish, the share page, the GLB, spec sheet and pattern downloads work on the round engine.
- **Seams share a normal only where the cloth runs on over them.** Averaging across every seam lit the boxy tee's side seam as a scalloped line: front and back meet there at about 100°, a real fold, and the shared normal sat 52° off the faces either side. Seams whose sides are more than 60° apart keep their own normals, under 30° share one, and between the two are eased (`SEAM_FOLD_DEGREES`, `drape-job.ts`).
- **The round hips end where the legs part.** Deepened to 22 cm, the hips capsule's lower end hung to 0.69 m, below the crotch Draw a garment cuts (0.76 m at most), so sketched shorts and trousers were held out round it, the legs splayed like a skirt. The seat now spans 0.86 to 0.905 m, squashed to 0.6 upright, and ends at 0.77 m (`ROUND_SEAT`, `colliders.ts`). It is fuller just below the waist (88 cm round at 0.92 m, against 82), which keeps a skirt's and the coat's waist where they hung; a seat that kept the old girth there let the D1 dress's skirt slide and the coat's rib collar twist. The trousers and shorts starters are 2 mm wider each side at the hip to go round it. The GLB bake keeps its own form.
- **The 40 cm front slit is not changed.** On the neutral build, the one the app drapes on, the slit's two edges don't part round the body on either body: at the hem they are 5 mm apart round the body on the flat one and 2 mm on the round. The flat body's larger gap (22 mm) is one edge lapping 2 cm out over the other, not an opening. Opening the round wrap's free edges was tried and was not stable from one garment to the next.
- **Sleeve prints were already right.** Measured round the sleeve's axis, its top, front and back carry the print where the model shows it on both bodies. The old check took the front-most point, which on the round body's flatter-hanging sleeve can be anywhere on a 6 cm flat face. `pattern-print-fit.test.ts` now measures round the axis, on both bodies.
- **Known differences, left as they are.** The tee's front print sits about 6% of the panel from the model's place on the round body against 3% on the flat (the deeper chest takes up length, so the hem rides 2 cm higher); the tee shows a soft fold across the hips. The trousers' hems knot as on the flat body. Tests that pin engine 2's numbers keep running with the flag off.

## 13 Dec 2026: listed designs' pictures are cached at Vercel's edge, purged on unpublish

**Decided by:** owner ("cache them at the edge and purge on unpublish"), for the client's Vote page on an Android phone (LCP target 2.5 s). **Supersedes, for pictures only,** "public media are never cached" (31 Oct, #183).

- **Why:** on beta the Vote page's LCP is its first tile picture, `/api/flp/public/:slug/image?seq=`, which was `no-store` and so ran the function every time: 0.56–1.98 s to the first byte, `x-vercel-cache: MISS`, measured 13 Dec from a throttled phone profile (412×823, 150 ms, 1.6 Mbit/s, 4× CPU).
- **What is cached:** only a listed (`published`) design's pictures. Vercel's edge keeps one for at most **5 minutes** (`Vercel-CDN-Cache-Control: max-age=300`, `PUBLIC_IMAGE_EDGE_SECONDS` in `edge-cache.ts`), with no stale-while-revalidate, so an expired copy is never served. The browser gets `Cache-Control: public, max-age=0, must-revalidate`: a viewer's device keeps no copy it may reuse without asking again. Each picture is tagged `flp-public-image-<slug>` (`Vercel-Cache-Tag`).
- **Not cached, as before:** link-only and private designs' pictures, every 404, the public JSON, the share page and the scene stay `no-store`. Row-level security and the image route's checks (live publication, pinned `seq`, the upload's hash) are unchanged; a cached copy is only ever one the route served.
- **Purge:** the web API deletes the tag at once (`dangerouslyDeleteByTag`, no grace period, `edge-purge.ts`) after an unpublish, any publish (a republish, or a switch to link-only), deleting the design and deleting the account. It runs inside the Vercel Function and needs no token or setting.
- **Worst case after a design stops being public: 5 minutes.** That is what remains when nothing purges: an operator takedown or unpublish from the admin app or the moderation scripts (a different project, so it can't purge this one's edge), a purge Vercel refuses (it is logged as `flp edge purge failed` and the unpublish still succeeds), or a picture fetched while the unpublish was committing, which the edge may store just after the purge. When the purge runs, Vercel gives no propagation figure; `pnpm hosted:check` (`unpublish-404`) puts a front view on the edge, unpublishes and fails if it is still served 30 s later, recording how long it took.
- **A picture replaced or corrupted in storage is refused once the edge copy expires, at most 5 minutes later (`PUBLIC_IMAGE_EDGE_SECONDS`), not at once;** its bytes are never served. The hash check (P02 #180) runs in the function, so a copy the edge already holds is the one the function served after checking it, and the edge keeps answering with it until it expires; any request the edge can't answer from that copy reaches the function, which refuses the file. Nothing in storage tells the edge to purge, so an operator who replaces a file and needs it gone sooner unpublishes or republishes the design. `pnpm hosted:check` (`render-hash`) checks both halves on beta: after replacing `view_back`, a request with a cache key the edge has not seen is a `MISS` and 404, and the URL already on the edge is 404 or the original bytes (14 Dec: the original, `HIT`). Measured 14 Dec, the route ignores query parameters other than `view` and `seq`, and the edge keys on the whole query, so each extra parameter is a separate edge entry for the same picture under the same tag, which a purge removes with the rest.
- **The edge is per region,** so the first visitor in a region within 5 minutes still waits for the function; the gain is for everyone after. Raising the TTL helps more visitors and lengthens the worst case one for one.
- **Images already downloaded** still can't be recalled; `/privacy` says so, as before.

## 13 Dec 2026: the garment fills a short phone's stage

**Decided by:** the client feedback plan, for the client's "the editor must be clear on a phone" (a 392 px Android, Chrome's address bar showing). Before and after: [evidence/phone-stage-2026-12-13/before-after.jpg](evidence/phone-stage-2026-12-13/before-after.jpg).

- **A phone's stage frames the garment by what is drawn** (`presentedOutline`, `stageView`'s `outline`), not by its bounding box, whose corners reach well past the cloth from the 3/4 view. It fills 90% of the stage left below the Flat / 3D switch (`PHONE_STAGE_FILL`), centred both ways, and at most 92% of its width. Measured at 392 px on Draw: the tee went from 21% to 35% of the stage's width at 740 px tall, and from 13% to 29% at 640. Wider stages (laptop, the wide layout from 768 px) keep the box and the product-page margins.
- **The tool panel rests lower on a short screen** (`restingSheetHeight`): 42% as before, but no more than leaves the stage 300 px (`PHONE_STAGE_FLOOR`), and never under 30% of the screen. Screens 834 px tall or more are unchanged. It is the same on every tool, so the garment still keeps its size from Draw to Pockets & buttons.
- **Not changed:** the garment is still larger on Garment and Colour & fabric than on the design tools, because the camera views under the stage and the Flat / 3D switch over it show only on the design tools. Closing that gap means showing them on Garment and Colour too, or moving them off the stage: a layout change, not a framing one. The Draw and Tap to place notes still sit over the stage's foot without being framed round, so the garment stays the same size on Draw as on the other tools.

## 12 Dec 2026: a guided first run in the studio (Phase 3, guidance)

**Decided by:** the client feedback plan, Phase 3 (the part the layout work left), for the client's "it takes me a while to figure out what I can do".

- **Every panel ends with Next,** which walks the tools in the order a design is made: Garment, Colour & fabric, Draw, Text, Graphics, Pockets & buttons (where trims are on), Publish (`designOrder`, `nextStudioTool` in `studio-hints.ts`). It opens the next panel exactly as the rail does (`openRailEntry`, `StudioRail.tsx`), so the phone's bar scrolls to it and the side rail marks it; it says the new panel aloud through the studio announcer and starts it at its title. Publish has none; the header's Publish stays. It is one mounted button below the panel, so keyboard focus stays on it from panel to panel. On a phone the Layers and History rows now follow it, so Next is not below them.
- **Upload is off the walk:** it needs a picture of your own to hand, so Next goes from Graphics to Pockets & buttons; from Upload, Next goes on as from Graphics. Upload stays one tap away on the bar and the rail.
- **Each panel says in one line what its tool does** under its title (`STUDIO_TOOL_INTROS`), and the tools that add things (Draw, Text, Graphics, Upload, Pockets & buttons) name the first thing to do until something of their kind is on the garment (`toolEmptyState`, `toolIsEmpty`). Graphics gets a panel title like the others; its "how to place" line shows once one is on. Pockets & buttons keeps its existing line, which already says what it does.
- **Hints are one short tip per tool,** shown with that tool's panel, after its content and above Next, in full on a phone (no More / Less), never naming a key or the mouse on touch. The six old hints (Pick a side, Draw, Add words and graphics, It saves itself, Find any action, Private until you publish) became eight tips, one per rail entry; "It saves itself" and "Find any action" are gone (the header's Save and save state, and Search, say both). Dismissed tips are kept by tool id, so a browser that dismissed the old ones sees the new tips once.
- **New event `tool_next_pressed`** (`source`: the tool it was pressed in, `tool`: the one it opened), inside the existing allowlist.

## 12 Dec 2026: drawstrings, zips and belt loops

**Decided by:** the client asked which further trims work in 3D; these three were promised next.

- **One new list, `trims.fittings`**, beside pockets and buttons, each entry with a `kind` (`drawstring`, `zip`, `belt-loops`), a panel point and sizes in millimetres (`w`: the eyelets' gap, the zip's length or the loops' span; `h`: the cords' drop or a loop's height). It is optional, so every saved design still validates and hashes as before; no migration, the document is JSON.
- **A drawstring's point is its eyelets**, with its cords hanging below, so a fitting's reach from its point needn't be even (`fittingReach`); its box, corners and the corner resize all use that.
- **A drawstring or belt loops snap to the top of the cloth** down the side's centre line wherever the side or garment is tapped (`fittingSpot`): placing a waistband trim exactly by finger is fiddly, and there is one right place. A zip goes where it is tapped. Each is then dragged freely.
- **Belt loops are a set on one side** (the front by default), not one loop at a time and not round both sides: a side is the unit every trim lives on. Duplicate or Mirror puts a set on the back.
- **Where each is offered:** drawstrings on the hoodie and trousers; belt loops on the trousers; a zip on any garment. Elsewhere the group says why. The shorts suit is left out for now: its shorts share the front side with the jacket, so the top of that side's cloth is the jacket's, not the waist; shorts in Pattern mode take their trims in the Pattern editor.
- **Drawn in-house, kept light:** a few hundred triangles each, with eyelets, teeth, cord tips and stitches instanced; no new model or texture.
- **The pattern download marks a drawstring's eyelets** as punch points; a zip and belt loops are bought in or sewn on, so the spec sheet lists them, as it does a woven label.

## 11 Dec 2026: clarity and less at once (Phase 2)

**Decided by:** the client feedback plan, Phase 2, from the client's mockups and photos of 11 Dec.

- **One `OptionGroup` for every panel:** a real button with `aria-expanded` that shows the current choice when closed; its options are not in the page while it is closed. One group per tool is open at first; a group opened or closed by hand stays that way (`flv.studio.optionGroups` in local storage, a view setting, not saved with a design).
- **One choice style (`choiceClass`)** for every choice you can click: bordered and lightly filled; the chosen one is solid accent, or an accent ring on a picture tile so the picture still reads.
- **One colour control (`ColourChoice`)** replaces the swatch rows and `ProColour` everywhere. Each swatch is a 44 px button round a 28 px dot.
- **A new design always opens on Garment with no tool picked.** The tool was kept from the last design in the same tab; the store now resets it when a different design loads. The guest first run from the landing still opens on Graphics, as before.
- **The background is part of the design.** `CanonicalDocument.background` (`{ id }`, left out for White) is saved, undone and published like the figure; no migration, as the document is stored as JSON. An id this build doesn't know reads as White and is kept. White is the old studio sweep, so older designs look the same. The old Studio / Outdoor choice is gone; the landing and thumbnails keep their fixed studio look.
- **Forest and Beach are drawn, not photographed:** shapes and gradients on a canvas, blurred (`scripts/build-backgrounds.mjs`), 21 KiB together, so there is no third-party picture to clear.
- **The Virtual shoot uses the same five backdrops**, starting on the design's own. Its `shoot_taken` event now reports those ids (`black`, `white`, `grey`, `forest`, `beach`) in place of `studio-white`, `warm-grey`, `soft-gradient` and `sky`.
- **Publish follows the options at lg,** in the column's flow, not pinned, so it still never covers them.
- **Out of Phase 2, for the client notes:** bold, italic and alignment for text; Ranking's Following tab (built, behind `VITE_FLP_COMMUNITY`; turning it on is the client's call; This week / This month / All time are already there); new garments; the spec sheet; a pocket-type choice before Add pocket (Phase 6 adds pocket presets); "Edit sketch" and "Pattern" as two buttons under the garment and compact dropdowns for its details; a "Photos" group joining background and shots (Phase 3 rearranges the Publish column).

## 11 Dec 2026: the studio layout follows design order, and tablets get the wide layout (Phase 3, layout)

**Decided by:** the client feedback plan, Phase 3, from the client's phone clips and mockups of 11 Dec.

- **A portrait phone's bar holds every tool,** in design order: Garment, Colour, Draw, Text, Graphics, Upload, Pockets, Publish (`phoneBarEntries`, `StudioRail.tsx`). It scrolls sideways; an edge with more past it fades and shows an arrow. Pockets follows Upload on the bar so the four everyday tools stay together; the side rail keeps its order. More keeps only Search and Feedback (and the mood board, where that is on).
- **The phone's tool panel rests at 42% of the screen** (`restingSheetHeight`) and the stage above it is pinned (`pinnedStageHeight`), so the garment is the same size in every tool. The grip still resizes it; dragged all the way, the garment keeps about 200 px. On Publish, publishing takes at most 55% of the panel and the choices above it the rest.
- **The selection's actions head the phone's tool panel,** no longer floating over the garment.
- **The wide layout starts at 768 px** (`studioWideQuery`, `useStudioWide`), not 1024: a tablet and a phone on its side get the rail, the panel and the garment beside them. The studio sets `data-studio-wide` on `<html>`, and `styles.css` redefines `lg:` to apply there too, so the studio's classes did not need renaming; elsewhere `lg:` is still 1024 px. A wide studio shorter than 30rem fits the screen instead of scrolling it.
- **Flat sides start folded away below 1280 px** until someone chooses (`readFlatSides`, `flatSidesRoomy`); Show flat sides is over the stage, and the choice is kept per device.
- **Phones get the avatar and fit choices** on Publish, and the figure shows on the phone's stage there.
- **Flag:** `VITE_FLP_STUDIO_LAYOUT`, on unless `false`. Off restores the old bar (Colour, four tools, More), the 32% panel and the single split at 1024 px. It is left out of the e2e flag profiles, so every profile tests the new layout.
- **Not done here:** the guided "Next" buttons, per-tool lines and hint rewrites (they follow Phase 2). The client's mockup pictures were not to hand, so the rail restyle follows the plan's words (icon with label, current row tinted).

## 11 Dec 2026: corner handles in 3D and made-looking trims (Phase 6)

**Decided by:** the client feedback plan, Phase 6 (items 6.1 to 6.3), from the client's clips of 11 Dec. 6.4 (avatar body and joints) waits for the client to say which spots.

- **One resize rule in 2D and 3D.** The 3D corner handles use the flat panel's corner maths (`scaleLayerByRatio`, `resizeTrimFromCorner`), so both keep proportions by default. On a flat side Shift frees them; the 3D handles have no free mode.
- **Handles are page elements over the canvas**, 44 px, the same size at any zoom. They hide when the cloth faces away or something stands in front. A drag never starts an orbit and is one undo step.
- **Handles only on ready-made garments' 3D view**, not on a pattern drape.
- **The landing tee gets the handle only.** A drag scales the logo as Smaller / Larger do; the landing has no undo, as before.
- **Pocket and button shadows are screen shading only.** They stay out of the model download (GLB) and the tech pack.
- **Presets are pockets with a look**, not new trim kinds: a woven label is a pocket sewn all round with `style: 'label'`, so it moves, mirrors, duplicates and exports like one. A label is left out of the pattern pieces (it is bought in, not cut) and listed in the tech pack.
- **A cargo pocket's pleat** is drawn and listed in the tech pack, but the pattern piece doesn't add the pleat's cloth yet.
- **Drawstrings, zips and belt loops are later tasks**, each its own trim kind: a drawstring needs a channel along an edge and eyelets (a path trim); a zip needs a line trim with a puller and tape and a pattern opening; belt loops need repeated small tabs placed along the waistband.

## 11 Dec 2026: the landing demo stays and shows more; new usage events (Phase 7)

**Decided by:** the client feedback plan, Phase 7. The client asked whether to keep the live demo, replace it with a 2D-to-3D video, or use screenshots.

- **Keep the live demo, and add to it** rather than replace it: a "Type a word" field (the hero already promised typing), a strip "This is a taste. In the studio:" of real editor captures with its own Start creating, and a short recorded clip in How it works. Visitors keep the hands-on try; the strip and clip say the tee is a taste, not the whole editor.
- **The strip only names what the build has on.** Pockets and buttons need `VITE_FLP_TRIMS`, Draw your own garment `VITE_FLP_SKETCH` (marked In development). Both are on for beta.
- **The clip is silent and never moves for someone who asked for less motion.** MP4 only (VP9 came out larger), about 61 KiB; it loads when scrolled near and plays only in view. New budgets: 40 KiB per landing picture, 400 KiB per clip (`scripts/budgets.json`).
- **A calmer starting design:** a small crown on the chest and FLV at the back, in place of the cross and flames across the front, so a visitor's own line or word stands out.
- **The Features Graphics card loses its Concept preview badge:** the feature works (R1, landing).
- **New events, ids only:** `landing_demo_used`, `landing_cta_clicked`, `sketch_refused` (`reason`, a new allowlisted property: the refusal's code), `draw_on_orbit`, `text_place_abandoned`, `backdrop_picked` (defined now; the background picker of Phase 2 calls `trackBackdropPicked`). No typed text in any of them. The PostHog dashboards are described in `docs/analytics.md`, to be built by the owner.

## 11 Dec 2026: what the client's phone clips changed (Phase 1)

**Decided by:** the client feedback plan, Phase 1, from the client's clips of 11 Dec.

- **One placement rule on touch: tap to add, drag to move.** A phone or tablet with no hardware keyboard seen is "touch first" (`useTouchFirst()`, `lib/viewport.ts`). It gets touch wording, no key badges and no Keyboard shortcuts entry.
- **Draw on the 3D garment picks a fixed view.** Choosing Draw on Orbit turns to the nearest of Front, 3/4 and Back. By touch, one finger draws and two fingers turn.
- **Text places on a tap, not a press.** With Tap to place armed, a word goes down on pointer-up after a short, still press. A swipe that starts on the garment no longer places it. Add text is the main button.
- **Words get their own size floor: 1.5%,** below the 5% kept for graphics. There is an Extra small preset at 3%, and a note when letters would print under 1 cm. The slider stops where letters would print under 0.5 cm (`MIN_LETTER_HEIGHT_CM`).
- **Your own designs show on Vote under Yours,** marked and not votable. Each says whether it is in Vote, waiting for Ranking or link-only. This needs the `flp_own_feed` migration (`20261211120000_flp_vote_yours.sql`), pushed to beta by hand. Until it is pushed, the row is simply absent.
- **Ranking lists unranked designs at the foot** as "Waiting for its first vote". It no longer just counts them.
- **Unchanged:** a first publish is still link-only (`FIRST_PUBLISH_AUDIENCE`). That is the client's decision to make.

## 11 Dec 2026: Draw a garment drapes on a rounder body, behind a flag

**Decided by:** client feedback, 11 Dec (clip 11: "the 3D looks flat from the side").

- **A dress form, not a board.** With `VITE_FLP_ROUND_DRAPE=true` the drape body is the GLB bake's dress form (`BAKE_WAIST`, `scripts/pattern-bake-finish.mjs`): a chest 20 cm and hips 22 cm deep, against 12 and 13 cm before, with a 71 cm waist between. Deepening the capsules alone made an 86 cm waist that held the dress's 70 cm waist seam stretched (beta, 7 Dec), so the chest tapers to a waist capsule and the hips flare below it (`bodyColliders({ shape })`, `colliders.ts`). Front and back torso pieces start wrapped round it rather than flat in front of it (`place.ts`), and normals are averaged across seams so a seam isn't a crease of light (`drape-job.ts`).
- **Drape engine 3.** The round body is a new engine (`DRAPE_ENGINE_VERSION`), so its meshes are stored apart. Meshes stored by engine 2 keep loading (`findReady` reads any engine up to the current one), so existing designs keep their flat drape until they are draped again. The publish check accepts up to `DRAPE_ENGINE_LATEST`, because the API never sees a `VITE_` flag.
- **Girth follows the body.** Draw a garment's fit check (`minHalfWidthAt`) reads the drape body, so on the round body a drawing has to go round an 87 cm chest and 90 cm hips. The starter sketches were widened a little to fit both bodies without a warning.
- **Off by default** (on since 14 Dec, see that entry). The GLB bake keeps its own dress form built from the flat body. Tests that pin engine 2's numbers (hashes, plane slide, print fit, the slit's gap) run only with the flag off; `round-drape.test.ts` and `sketch-drape.test.ts` cover the round body. With the flag on, a 40 cm front slit hangs about 9 mm open at the hem rather than 15 mm or more, and the tee's sleeve print is not yet checked against the model.

## 11 Dec 2026: wrapped front and back for garments other than the tee (Phase 4)

**Decided by:** the client's feedback (overall dress photo), plan Phase 4.2.

- **A new template version per garment.** Wrapping changes every print UV, so each wrapped garment is a new version (`overall@2` first); designs on the old version keep their look until their author takes the upgrade, which keeps each mark's size and place on the cloth.
- **Only where it unwraps cleanly.** `torsoFrame` was tuned on the tee. Each garment is checked by eye from the side with a stroke across the side seam, and one that distorts is left on its flat version with the reason recorded in `docs/template-manifest.md`.
- **Shared pieces split at the seam.** Where a model's nodes mix front and back cloth (the overall), each triangle goes to the side whose centre line it is nearer round the body (`"torsoSplit"`).
- **Wrapped: overall, slip, gown. Not wrapped: dress, vest, trousers.** The three wrapped garments were planar prints whose sides fell away (54–79% of the side cloth printed). The dress, vest and trousers are baked from flat pattern pieces, so every piece's whole surface already prints, sides included (100%): a torso wrap would replace a true pattern unwrap with an approximation.
- **Gathered skirts get a smoother outline** (`"torsoSmooth": 12`), not a new method. The arc-length unwrap followed every fold of the skirt and printed the sides at about twice the cloth's width. Averaging the outline over ±24° brings the sides back near true shape, as on the tee, with no new code path.

## 11 Dec 2026: flat sides show colour only inside the garment (Phase 4)

**Decided by:** the client's feedback (red dress photos), plan Phase 4.1.

- **Clip, don't veil.** Cloth colour, pattern and prints on a flat side are clipped to the side's traced shape (`panelShapeMask`), with a plain neutral (`OFF_GARMENT`) outside in the studio and the sheet's own background on an exported sheet. The 18% veil over a filled rectangle is gone: it still read as colour outside the garment.
- **Strokes off the edge.** While a brush stroke is drawn, its part off the garment shows as a faint grey shadow, whatever the brush colour, and goes when the stroke ends. It shows where the brush went without looking printed.
- **Stored outlines.** `scripts/build-front-outlines.mjs` now also writes every side of every model-based template (tee included) to `public/panel-outlines.json` (fetched only when a sheet needs it, so it stays out of the JS bundle), so a sheet, the tech pack and the virtual shoot clip even when the studio's model has not loaded. A procedural tee (no GLB) still falls back to the rectangle.

## 10 Dec 2026: link previews are drawn on the server from the front view

**Decided by:** the beta audit's fixes (benchmark P1-2, P1-3 and P2; beginner P1-9, P1-10 and P2-6).

- **One card, drawn by the server.** A listed design's link preview is a 1200×630 JPEG drawn on request from its published front view (`/s/:slug/card.jpg`, `api/og-card.ts`, `src/lib/og-card-image.ts`): the front view large, the title, the maker, the "Vote on Fashion Leader Vote" pill and the garment's CC BY credit. No figure and no colourway dots. Every listed design gets it, including those published before share cards, so `twitter:card` is always `summary_large_image`. The card the studio stores at publish stays in the API but is no longer the preview: it could show the figure's loading placeholder.
- **Under `/s/`, not `/api/`,** because robots.txt keeps crawlers out of `/api/` and X's card crawler obeys it for images.
- **Cache:** a card URL pinned to the live version and words (`?seq=&c=`) is `public, max-age=300`, with no `s-maxage`, so only the fetcher's own cache holds it and Vercel's CDN keeps no copy. Any other card URL is `no-store`, and an unpublished, link-only or unknown design is a 404 at once. This is the only exception to "public media are never cached" (31 Oct): the stills stay `no-store` and keep their URLs across an unpublish, so immutable caching would break the takedown check (`public-no-store`).
- **Words.** A listed design's description is "Vote for “{title}” by {name} — designed in 3D on Fashion Leader Vote."; a link-only one is "“{title}” by {name}, designed in 3D on Fashion Leader Vote." The licence credit and the disclaimer stay on the page, not in the preview. The share buttons say "Vote for “{title}” on Fashion Leader Vote". The site's fallback line is "Design garments in 3D and put them to the vote."
- **Other heads.** `/u/:handle` gets a server head (`api/og-profile.ts`) with the top design's card and a real 404 for an unknown handle. `/vote` and `/ranking` get prerendered heads with canonicals and join the sitemap. Every card has `og:site_name`.
- **The share page leads with the garment.** Its first picture (the 3D view's poster) is the front view; the on-figure pictures follow the garment views and the sleeve close-ups come last, smaller. The 3D view itself still shows the design on the figure it was saved with (#435).

## 10 Dec 2026: drawing on paper, Pattern build and pattern import on for beta

**Decided by:** owner ("Yes, turn them on"), after the 2D-to-3D phases A–D merged (#539–#542).

- `VITE_FLP_PAPER_CAPTURE`, `VITE_FLP_PATTERN_BUILD` and `VITE_FLP_PATTERN_IMPORT` are `true` in Vercel Production (beta.fashionleadervote.com) from 10 Dec. "Use a photo" and the printable sketch sheet appear in Draw a garment. **Build** (pen tool, sewing, placement) and **Import pattern** (DXF-AAMA/ASTM and SVG) appear in the pattern editor.
- None needs a server value or an AI key, and none costs anything per use. Patterns and sketches made with them are ordinary ones, so turning any of them off again changes no saved design.
- All JS with beta's flags goes from 992.5 to 1064.3 KiB. The limit went from 1015 to 1080 KiB with the owner's approval, and the Beta flags journey now checks it against beta's own build (`docs/baseline.md`, 10 Dec).
- The Beta flags journey in CI builds with them and runs `sketch-photo.spec.ts`, `pattern-build.spec.ts` and `pattern-import.spec.ts`.
- The beta test profile (`BETA_FLAGS_ON` in `playwright.config.ts`) now includes `VITE_FLP_TRIMS`, on for beta since 8 Dec but missing from the profile, and the journey runs `pattern-trims.spec.ts`.
- Still off on beta: the AI suggestion (needs a key, spending caps and a claims-audit entry), the mood board, the concept features and buy intent.

## 9 Dec 2026: Pattern mode reads its own drape (Phase D: strain map, linked 2D and 3D, fold shading)

**Decided by:** owner, approving the 2D-to-3D plan's Phase D (`docs/research/2d-to-3d.md`, "Against industry, and the next phases").

- **The strain map replaces the fit estimate for a design with a pattern.** It is measured, not estimated: the stored drape and the flat pieces share their mesh, so each triangle's deformation gradient (draped against flat) gives its principal stretch, shown as a percentage and averaged to the vertices by flat area (`src/lib/pattern/strain.ts`). Nothing is simulated again. The fit map's switch turns it on, in the pattern editor and on the Size & fit panel, which then shows the strain map's controls instead of the size chart and the estimate. Designs without a pattern keep the estimate.
- **Two scales, as CLO has.**
  - *Global* is one fixed scale, 0 to 10% and over. A tee's drape reads about 2% at the median and 8% at the 90th percentile, so 10% puts its stretched parts in the warm colours.
  - *Fabric* reads each piece against its own fabric's stretch limit, taken from its drape parameters: stretch compliance × mass scale, at 10% per 1e-6. That gives jersey 20%, woven 10%, denim 6% and canvas 5%. A pocket or flap takes its host piece's fabric.
- **The legend is the ramp.** Colours are defined in sRGB, converted to linear for the cloth, and drawn without tone mapping, as #539 does for the fit map. A test checks the legend's stops against the colours the cloth gets.
- **Linked 2D and 3D, as view state only.** Hovering or selecting a piece, seam or open edge in the pattern editor lights it on the draped cloth: a piece's whole island, or a band fading out about 30 mm from a seam (both of its sides) or edge. Tapping the cloth in the Garment step picks that piece in the editor, using the BVH picking from #539. Nothing is saved, and the highlight is never in a still or a publish.
- **Fold shading is baked once, not stored.** The cloth worker bakes per-vertex ambient occlusion when a drape settles: 24 fixed hemisphere rays per vertex within 6 cm, no three.js, about 40 ms for a tee (`src/lib/cloth/occlusion.ts`). The cloth shader reads it as a vertex attribute, so it costs nothing per frame. It shades the ambient and environment light, and half of the direct light, which the shadow map is too coarse to resolve in a fold. A stored drape is baked again on load, in a worker of its own, because the bake is deterministic. The stored mesh format (FLPM v1), its hash and the 16 Nov rules 2 and 3 are unchanged.
- **Not in this:** weave detail normal maps in millimetres (the optional part of Phase D) wait for a later change.

## 9 Dec 2026: drawing on paper, traced without AI

**Decided by:** developer, as the paper step of the 2D → 3D work ([research/2d-to-3d.md](research/2d-to-3d.md)): a sketch drawn on paper becomes the same sewable garment as one drawn on screen. The owner approved the larger JS budget.

- **What:** "Use a photo" in Draw a garment, behind `VITE_FLP_PAPER_CAPTURE`. It is off unless `true`, and it needs `VITE_FLP_SKETCH` (`docs/deploy.md`).
  - A designer prints the sketch sheet (A4 or US Letter, a download beside the button), draws a flat inside its frame and photographs it.
  - The sheet's four ArUco markers place the page. Without them (plain paper, or a marker out of view), the designer drags the four corners onto the page and says which paper it is.
  - The traced outline lands on the figure as editable points over the photo. Two handles, at the neck (or the waist, for a skirt or trousers) and at the hem, place it and set its length.
  - "Make it 3D" then runs the same `interpretSketch` → drape as a drawn sketch.
- **No AI, no upload.** Everything runs in the browser, in a worker (`src/workers/trace.worker.ts`, `src/lib/capture/`). The photo is never sent or saved; only the traced sketch is saved, as a drawn one is. The steps:
  - marker detection (`js-aruco2`, about 6 KiB gzip);
  - a homography to a flat picture at 4 px/mm;
  - an adaptive threshold;
  - the drawn line's centre from a distance transform, then marching squares, Douglas–Peucker and a Schneider Bézier fit.

  OpenCV.js was ruled out at about 3 MB. Unit tests trace each starter sketch from a synthetic, angled photo to within 2 mm.
- **The interpreter reads more:**
  - **Trousers and shorts.** Two legs below a crotch, on the existing `trousers@1` template. A leg is widened to π/2 of its drawn width, at least enough for the leg, and a crotch drawn too low is raised, each with a note.
  - **Unmirrored outlines.** A traced drawing is whole, not a right half, so asymmetric hems and necklines are kept.
  - The saved sketch format is unchanged (`v: 1`, at most 60 points), so no new reader is needed.
- **Not in it:** a back-view outline, more than one outline per page, and inner lines (darts, pockets, seams). The tracer keeps the largest closed outline.
- **Known limits:**
  - A sharp notch drawn with a thick pen (2 mm or more) loses about a pen's width at its tip.
  - Undo after moving a handle reverts the sketch but not the handle's position.
  - The JS budget went from 900 to 940 KiB (`docs/baseline.md`). The capture code is about 23.6 KiB of lazy chunks, built only with the flag on.

## 9 Dec 2026: remixing is off until the designer turns it on

**Decided by:** owner ("Yes, untick it").

- "Let others remix this design" starts unticked on a public publish, and the server's default for a first publication with no choice sent is no remixes (`20261209150000_flp_remix_off_by_default.sql`). Publishing grants nothing by default, as the Phase 2 report asks and the "Reuse" hint says ("Remixing only if you allow it").
- Unchanged: a CC licence still allows remixing, link-only still forbids it, a republish with no choice keeps the current one, and existing publications keep what they have.

## 9 Dec 2026: import a sewing pattern (2D-to-3D Phase C), behind a flag

**Decided by:** developer, from the 2D-to-3D plan (Phase C). For the founder to confirm before the flag goes on.

- **What:** "Import pattern" in Pattern build reads a DXF in the AAMA/ASTM layout (R10/R12, as CLO, Gerber, Lectra, Optitex and Seamly2D/Valentina write it) or an SVG (Seamly2D/Valentina layouts, FreeSewing drafts, our own downloads). Each piece gets a suggested role (front, back, sleeve, skirt or trousers front/back, hood, collar or band, other, or left out), which the designer confirms; then suggested seams, each kept or unticked; then the pattern replaces the design's as one undo step and drapes. Sew edges and Place on body adjust it afterwards. Behind `VITE_FLP_PATTERN_IMPORT` (off unless `true`; `docs/deploy.md`), and it needs `VITE_FLP_PATTERN_BUILD` too.
- **Reading:** a DXF's layers are read as our exporter writes them: layer 1 the cut line and keyword text (`Piece Name:`, `Quantity:`, `Material:`, `Size:`), 2 and 3 turn and curve points, 4 notches, 11 cut-outs, 14 the sew line, 15 notes. The outline is the sew line when there is one. Units come from `$INSUNITS`, a `Units:` note or `$MEASUREMENT`; a graded file gives its sample size. Points are whole millimetres and curves are refitted as Béziers: exactly where a file's polyline samples a Bézier (ours do), else to within half a millimetre, at most 64 points a piece. Our own DXF and SVG downloads of every template come back as equal pieces (`round-trip.test.ts`).
- **Roles and seams are suggestions, never applied unseen.** Roles come from the piece's name (English, German, French or Spanish), else its size and shape. Seams pair edges whose lengths match within what a plain seam allows (5 mm or 2%) or a sleeve cap's ease (6%), between edges the roles let meet (never a hem or an open neckline, a front's armhole never to a back's); notches, our own files' seam labels and which ends start nearest on the body break ties. On our own exports of every template the suggestions are the template's seams (`auto-sew.test.ts`).
- **Edges are named as the families name theirs** (waist, hem, neck, side, armhole, cuff, hood), so a skirt's or trousers' waist holds it up as it drapes, and grading and the cloth collar work on imported pieces. A lower piece whose waist isn't one edge is said to slip before it's used.
- **Not in it:** a photo of a paper pattern piece; half pieces cut on the fold (they come in as drawn, unfolded); internal lines (darts, pleats, placement marks), grain lines and drill holes are not kept; the old pattern's trims are taken off (said in the import).
- **Meshing changed with it (drape engine 2).** Pieces are now meshed by a constrained Delaunay triangulation (Delaunator and Constrainautor) that keeps every outline edge, which imported outlines need. Stored drapes are keyed by engine as well as solver version (`20261210090000_flp_pattern_mesh_engine.sql`), so designs saved under engine 1 keep loading their stored meshes and new drapes are stored under engine 2 (decision rule 2). Every template drapes settled and repeatably under engine 2, in 8.5 s for all thirteen against 8.9 s before. **The migration has to be pushed to beta by hand before this deploys** (merging doesn't apply it).
- **Budget:** all JS went from 915 to 970 KiB with the owner's approval (`docs/baseline.md`, 9 Dec). The import is a lazy chunk (26 KiB gzip) built only with the flag on.
- **Licence-safe fixtures:** the Seamly2D- and FreeSewing-style test files are drawn by scripts in the repo (`src/lib/pattern-import/fixtures/`), so they carry no one else's pattern.
- Measured by `pattern_edit` with `action: pattern_imported` (`docs/analytics.md`).

## 9 Dec 2026: a licence on each publication, and credit in every download

**Decided by:** developer, from the founder's Phase 2 report (FLV2-05, FLV2-11). For the founder to confirm.

- **Three licences, nothing granted by default.** A public publish asks "Reuse": **All rights reserved** (preselected: "People can look, not copy. Remixing only if you allow it."), **CC BY 4.0** ("Anyone may reuse and adapt it, with credit to you.") or **CC BY-NC 4.0** ("Reuse and adapt with credit, not for commercial use."), each CC option linking to Creative Commons' own deed. Why: the report asks for component permissions and says publishing must not grant reuse rights by default.
- **Rules, enforced in the database** (`20261209130000_flp_publication_licence.sql`, `publications.licence`): link-only is always all rights reserved and never remixable, so switching a CC design to link-only resets it, and switching back to public does not restore the CC licence. A CC licence grants adaptation (BY-NC too, for non-commercial use), so a public CC publication always allows remixing; the remix checkbox decides only under all rights reserved, and under CC reads "included with the licence". A publish that sends no licence keeps the current one; every publication from before this is all rights reserved.
- **A remix is capped by its source.** It can't be published under a freer licence than the design it came from has now: CC BY allows all three, CC BY-NC allows CC BY-NC or all rights reserved, all rights reserved allows only that; an unpublished or deleted source caps it at all rights reserved. A freer request is refused with a reason (FL422), not quietly lowered, and the review greys out what the source doesn't allow, saying "A remix can’t be shared more freely than the design it came from."
- **Changing the licence later** applies from then on. Someone who copied or remixed under a CC licence keeps what it granted: CC licences can't be withdrawn for copies already made. The review doesn't say this yet; worth a line if designers ask.
- **Credit on the share page:** under the design, "By <public name> · All rights reserved" or "By <public name> · CC BY 4.0", the licence linked to its deed. A remix is already credited in the header ("Remix of <title> by <name>"), so that is not repeated.
- **Credit in downloads:** the GLB's `asset.copyright` ("© 2026 <name>, CC BY 4.0") and `asset.extras` (`creator`, `licence`, `licenceUrl`, `source`: the share link, only for a public design; a link-only link is never written into a file), a DXF style `Annotation: (c) …` (ASCII), SVG `<metadata>` and the end of its `<desc>`, and a "Designer: <name>" line in the spec sheet's header. Only a live publication names anyone, by the public name chosen when publishing; an unpublished design is "© <year> the designer, all rights reserved" and its spec sheet names nobody.
- **Remixes and credit (checked, not changed).** A remix records its source (`designs.remixed_from_slug`, `remixed_from_seq`) but reads the original's title and name live, by design (`docs/data-model.md`, Remixing): a name the designer clears is not shown, and the slug link is cleared if the original's account is deleted. So a remix holds no frozen copy of its creator. Storing one would keep a name its designer removed; if attribution must survive that, it needs the founder's call, and probably the licence the copy was taken under beside it.
- Measured by `publish_succeeded` with `licence` (`docs/analytics.md`). `audience` was missing from the analytics allowlist and is now sent too.

## 9 Dec 2026: a virtual model shoot, as a pilot

**Decided by:** developer, from the founder's Phase 2 report (FLV2-09 pilot). For the founder to confirm.

- **What:** a "Virtual shoot" panel on Preview, behind `VITE_FLP_SHOOT` (off unless `true`; `docs/deploy.md`). The shots use the design's own figure, as set in the Avatar panel (the shoot has no figure picker: "Go to Avatar" sends the designer there). The designer picks one of four drawn backdrops (studio white, warm grey, soft gradient, sky), each with its own light, and the angles: front, three-quarter, side, back and a close detail on the front print. "Take shots" renders each at 1280 × 1600 from the studio's own scene and shows a contact sheet beside the design's flat sides, so fidelity can be judged side by side. Each shot downloads as a PNG; "Download all" saves one tall PNG with the flats under the shots. Every shot and the sheet carry a caption bar in the picture: "Virtual shoot. A render of the design, not a photo of a made garment". The panel wears the Concept preview badge.
- **Why:** designers asked for photoshoot-style output (D Q10). The report's acceptance test is "Designer compares garment fidelity and usefulness of sample output", and it asks for a mock shoot to test value before automating it. So this is the smallest thing that can be judged, not a product.
- **Measured by `shoot_rated`:** one question under the contact sheet, one tap: "Useful for my work" / "Needs more realism" / "Not useful". `shoot_taken` counts shoots (`shots`, `backdrop`, `figure`). Both in `docs/analytics.md`. The pilot passes if designers mostly answer "Useful for my work"; a lot of "Needs more realism" says the renderer, not the idea, is the gap.
- **How, cheaply:** the shots are drawn from the live 3D scene, as the published stills are (`lib/shoot/render-shot.ts`): the renderer's own lights are re-aimed and re-coloured for each shot (new lights would recompile every material), its drawing buffer is set to the shot's size for one task and put back, and the backdrop is drawn in 2D under the see-through render. No new image assets, no new dependency, nothing stored on the server; nothing renders until "Take shots". The shots live only while the panel is open.
- **Not in it:** fit, sizes or measurements, any claim of realism, phones (desktop width only, like Download image), poses, and garments the figure can't wear (they're shot on their own). Any change to the design: the shoot reads the figure and the artwork and writes nothing, so it adds no undo step and no save.

## 9 Dec 2026: the virtual shoot on for beta

**Decided by:** owner ("Switch on whatever doesn't need AI API key for now"); the shoot needs no AI and is a pilot, so it measures nothing unless testers can use it.

- `VITE_FLP_SHOOT=true` in Vercel Production (beta.fashionleadervote.com) from 9 Dec. It writes nothing to a design, so turning it off again is safe. Measured by `shoot_taken` and `shoot_rated` (`docs/analytics.md`).
- The beta flags journey in CI builds with it and runs `virtual-shoot.spec.ts`.

## 9 Dec 2026: Draw a garment and This or that on for beta

**Decided by:** owner ("Switch on whatever doesn't need AI API key for now").

- `VITE_FLP_SKETCH=true`: "Draw a garment (beta)" (FLV2-07 without the AI). The AI sketch reading stays off (`VITE_AI_ASSIST`) until there is an Anthropic API key.
- `VITE_FLP_MATCHUPS=true`: This or that, the head-to-head "challenge" of FLV2-10. Picks already count toward Ranking.
- Set in Vercel Production (beta.fashionleadervote.com) and redeployed on 9 Dec; `/api/health` reports both. The beta flags journey in CI now builds with them (`BETA_FLAGS_ON`).

## 9 Dec 2026: no 24 h reader-first wait

**Decided by:** owner ("I don't want this 24hr wait rule anymore").

- A new document field's reader and writer may ship together, and a writer's flag may go on for beta as soon as its reader is deployed. Until now the writer waited until the reader had been live for 24 h (`docs/release.md`).
- Accepted cost: a rollback below the reader shows designs using the new field as unreadable, never lost, until beta rolls forward. The rollback floor in `docs/release.md` moves as soon as a writer is on.
- First applied to fabric import (`VITE_FABRIC_IMPORT=true` on beta, 9 Dec).

## 9 Dec 2026: link-only sharing, and what publishing grants

**Decided by:** developer, from the founder's Phase 2 validation report (8 Dec). For the founder to confirm.

- **Link-only by default.** Publishing now asks who can find a design. "Only people with the link" is preselected for a first publish; "Everyone" lists it in Vote, Ranking and the profile as before. A republish keeps the current choice, and the live panel switches between them without new pictures. Why: 6 of 12 general respondents would share privately only, and 6 of 11 designers would share selected designs only (FLV2-05).
- **How:** a third publication status, `unlisted` (`20261209090000_flp_unlisted_links.sql`), rather than a flag beside `published`. Every feed, vote, ranking, profile, comment, matchup and remix query reads only `published`, so a link-only design stays out of all of them without changing them. The share page, its pictures, share card and colourway picks accept both. A link-only design takes no votes, comments, remixes or matchups (and so no voter feedback), and can't allow remixing. Admin and ops counts of "published" still count listed designs only. Its link preview doesn't ask for votes: the description reads "“…” by …, designed in 3D on Fashion Leader Vote." (10 Dec) and the image is the front view, not the 1200×630 card with its call to vote. The studio header says "Shared by link only". A publish request with no audience (an older client, or the API) keeps the current one, and a first one is public as before.
- **Publishing grants pictures, not files.** The publish review says: "People see pictures of it, never your design files. Nobody can open, edit or reuse it unless you allow remixing." (Twinz studio: publishing must not authorise reuse.)
- **Artwork rights, asked once.** The first upload in a browser for an account asks the person to confirm the artwork is theirs to use. The answer is kept in that browser only (`flv:artwork-rights:v1:<account>`), cleared when the account is deleted, and counted as `artwork_rights_confirmed`. No server record yet: if a takedown ever needs proof of the confirmation, add a column on `assets` then.

## 9 Dec 2026: fabric import (U3M) for beta

**Decided by:** developer, overnight, from the founder's Phase 2 validation report (FLV2-11: bring fabrics in from other tools). For the founder to confirm.

- The Fabric tab offers "Import fabric (U3M)…" for a `.u3ma`, or a `.u3m` with its maps, from CLO, Browzwear, Vizoo or Swatchbook. The look (colour, normal and roughness maps at the file's real size) replaces the preset's; the drape is the closest preset's, from the file's open fields: weight, thickness and construction (`src/lib/fabric-import/drape-map.ts`). Vendor `custom` sections, such as Browzwear's stretch and bend, are not read: U3M 1.1 allows reading another company's section only with its agreement, and none has agreed with FLV. The copy says it plainly: a look and an approximate drape; check the real cloth before sampling.
- It needs a saved (cloud) design, because the maps are uploads. Guests are asked to sign in.
- Behind `VITE_FABRIC_IMPORT`, off unless set to `true` (`docs/deploy.md`), and listed in `/api/health`. The owner turned it on for beta the same day (`VITE_FABRIC_IMPORT=true`), with no reader-first wait (below); the rollback floor is in `docs/release.md`.
- Measured by `fabric_imported` with `result` (`docs/analytics.md`).

## 9 Dec 2026: Exports are sampling drafts; production approval is a physical sign-off we record, not claim

**Decided by:** developer, overnight, from the founder's validation report (FLV2-12): no export may be called ready for production without an independent construction expert's sign-off. For the founder to confirm.

- The PDF spec sheet is a **sampling draft**, said in every page's footer: "Sampling draft. Not approved for production. Needs a fit sample and an independent construction review before bulk."
- With a pattern it carries what a factory samples from: points of measure graded across all six sizes with draft tolerances, suggested seams and stitches (ISO 4916 and 4915, each "Suggested, confirm with the factory"), the graded seam check, a bill of materials with label placeholders, and colourways. Care symbols (ISO 3758) are the designer's to choose; the sheet never picks them.
- Approval is a physical sign-off on a sample (proto, fit, size set, pre-production, top of production). The sheet has those five rows with empty "Approved by" and "Date" fields; FLV records a sign-off, never claims one.
- Details and tables: [sampling-draft.md](sampling-draft.md).

## 4 Dec 2026: Pattern is a regular feature, no longer a beta

**Decided by:** owner ("Pattern is no longer a beta only").

- The `VITE_PATTERN_BETA` build flag is gone: every build shows the Pattern switch on the Garment step for each garment with a pattern template (`src/lib/pattern-fit.ts`), as beta has since 18 Nov. The switch and the privacy page say "Pattern", not "Pattern (beta)".
- Turning Pattern on stays a choice per design, off by default.
- `/api/health` and the admin's flag panel no longer list the flag, and the e2e profiles no longer set it. The variable left in Vercel does nothing now and can be deleted.
- Analytics events keep their names (`pattern_beta_enabled`, `pattern_beta_disabled`), so counts stay comparable over time.
- Rollback: a build from before this change needs `VITE_PATTERN_BETA=true` to show Pattern; leave the Vercel variable in place until this has been live for a release cycle.

## 19 Nov 2026: shape sliders on every garment, on for beta

**Decided by:** owner, who waived the 24 h wait after the reader shipped. `VITE_SHAPE_ALL_GARMENTS=true` in Vercel Production (beta.fashionleadervote.com), redeployed the same day. #416 (merged 18 Nov, `60f8cbe`) carries both the reader and the writer, so every build since reads a shape on the hoodie, vest, crop top, dress and trousers. From the first such design saved, beta's rollback floor is `60f8cbe` (`docs/release.md`). Proof: beta's bundle compiles the writer's default as on (`allGarments:t=!0`; a flag-off build has `!1`). The CI "beta" profile now includes the flag (`playwright.config.ts`, `BETA_FLAGS_ON`).

## 18 Nov 2026: Pattern (beta) is on for beta

**Decided by:** owner. `VITE_PATTERN_BETA=true` in Vercel Production (beta.fashionleadervote.com), redeployed the same day. Both preconditions in `docs/deploy.md` held: the pattern reader has been live since 13 Nov (#378), and migration `20261120090000_flp_pattern_meshes` was already on the database. Proof: `/privacy` on beta lists the Pattern (beta) drape, a line only a flag-on build has. The AI suggestion stays off (`VITE_AI_ASSIST`/`FLP_AI_ASSIST` unset, no key), so `docs/claims-audit.md` still says no live AI.
## 17 Nov 2026: four garments baked from our own patterns

**Decided by:** roadmap D1 (the plan's step D1, after reader R).

- The vest, crop top, dress and trousers ship as our own models, baked from their pattern recipes (`pnpm bake:pattern`), with no third-party credit. Shorts are a length preset of the trousers' pattern (Pattern mode, "Start from: Shorts"), not a separate model: a saved design records its template, not a variant, so a shorts model would need another template id and a reader change first. Shape sliders stay tee-only.

## 17 Nov 2026: comments and follows are on

**Decided by:** owner ("Enable all that can be enabled").

- `VITE_COMMUNITY` and `FLP_COMMUNITY` are `true` in Vercel Production, so beta has comments on share pages, Follow on public profiles and the Following tab on `/vote`. This replaces the 16 Nov line that kept them off until someone could moderate; moderation is the owner's from now on (`docs/abuse.md`: comment reports, `moderation.mjs hide-comment`).
- The AI suggestion stays off: there is no Anthropic API key yet.
- In Pattern mode, fabric drives the drape (B3). Picking a fabric also cuts the pattern from it: every piece except the hood and any trims or bands, in one undo step, and the garment drapes again. Outside Pattern mode, a fabric still changes only the colour. This merges only once pattern-reader R (#392) has been deployed for 24 h (`docs/release.md`).
- **Cut-outs (C2)** are written: a pattern piece may take up to four holes (circle, oval, teardrop or keyhole, then reshaped by hand), from the editor or the AI assist's `cutout` edit. In the editor a cut-out on a mirrored sleeve lands on its source, so the pair keeps matching; the AI's edit names one piece and parts it from its mirror, as a one-sided sleeve edit does. The writer merges 24 h after pattern-reader R (#392) is deployed (`docs/release.md`).

## 16 Nov 2026: rankings by period and garment, opt-in profiles, vote rules and reports

**Decided by:** owner, approving the roadmap after the founder's call briefing.

- **Rankings** on `/vote` count votes cast this week, this month or ever, and can be ranked within one garment.
- **Vote rules:** no votes on your own design; voting takes the current terms of use; a new account's vote is kept but counts once the account is a day old. Nobody is refused for being new (`docs/abuse.md`).
- **Public profiles are opt-in.** Each account may choose a handle (3–24 letters, digits or single hyphens) and turn on a page at `/u/:handle` listing its published designs. While off, the page doesn't exist and the board shows no link.
- **Reports are stored**, signed in, with a reason and an optional note, for operators to work through (`scripts/moderation.mjs reports`). Signed out, reporting stays an email, so people without accounts can still report.
- **Comments and follows** are built behind `VITE_COMMUNITY` and `FLP_COMMUNITY`, off until there are enough designers to need them and someone to moderate them.
- The terms gain a line that votes are your own (no extra accounts, no buying or trading votes). It spells out the existing "one person per account" rule, so the terms version is unchanged and nobody is asked to accept again.

## 16 Nov 2026: build Workflow 1 in full (pattern editing, cloth drape, AI assist)

**Decided by:** owner. This reverses the 12 Nov line that pattern editing and AI sketch → 3D are "not built now".

- **Tier 2 is built.** Garments become 2D sewing-pattern pieces that are sewn and draped by a cloth simulation. The plan and measurements are in `docs/research/2d-to-3d.md`.
  - **The simulation runs in the browser**, in a Web Worker.
  - **All nine garments** get pattern templates. A garment that can't be draped convincingly shows Pattern mode as "Coming soon" rather than holding up the others.
  - **Pattern mode is an opt-in beta** on the Garment step. Workflow 2 and the shape sliders stay the default, and only designs that use Pattern mode store a pattern.
- **Tier 3, the AI assist, is built behind flags and stays off** until the owner turns it on. It runs server-side, and it returns bounded edits, never raw outlines. "No live AI anywhere" (`docs/claims-audit.md`) holds while it's off.
- **Design rules:**
  1. **Prints never move.** Each panel has a fixed frame in millimetres from its pattern template. Reshaping a piece only changes which part of the frame the cloth covers.
  2. **The stored mesh is the source of truth.** The solver repeats on one engine, but share pages, publishing, thumbnails and reloads load the stored mesh rather than re-simulating.
  3. **Meshes are stored by pattern hash** in their own table, so autosave pruning is unaffected and an edit that leaves the pattern alone reuses its mesh.
  4. **A design has a shape or a pattern, never both.** Entering Pattern mode folds the shape into the pieces.
  5. **The reader ships before the writer.** The pattern block is readable a release before any studio writes it (`docs/release.md`).

## 12 Nov 2026: acting on the founder's MVP review

**Decided by:** owner, on the founder's feedback (reply and status per point: `docs/tester-feedback-reply.md`).

- **All feedback is in scope**, in phases:
  1. Editor blockers: mobile layout, the real 3D tee everywhere, painting only with the Draw tool, drag to place, visible delete, undo and redo, the landing demo.
  2. Navigation: active tabs, scroll-spy, Create split from My Studio, Vote and Rankings in the main nav.
  3. Save privately vs publish publicly, publish later, a visible Edit.
  4. Editor clarity: real piece outlines, Pro Tools explained, Coming soon labels, distinct preview figures.
  5. Graphics library.
  6. Shape editing v1.
- **Shape editing (the founder's "Workflow 1") starts as parametric shape v1** on the tee v4 template: each sleeve's length, body length, width and neckline depth, stored in the canonical document. Pattern editing with cloth simulation and AI sketch → 3D are **not built now**. They are written up as later tiers in `docs/research/2d-to-3d.md`, and "no live AI anywhere" (`docs/claims-audit.md`) is unchanged.
- **The graphics library becomes curated and searchable**: in-house or clearly licensed vector graphics, with categories and tags, each source recorded. It won't use a third-party icon API, which would bring licensing, CSP and quality problems.
- **The Fashion Leader / FLV logo item is set aside** for a separate decision. The current mark stays untouched for now.
- **Rankings** come back in scope as a tab on `/vote`, built only from real account votes. This supersedes the hidden "Top designs" sample, which stays hidden.

## 11 Nov 2026: no fixed date; the alpha ships when it meets the quality bars

**Decided by:** owner.

The 1 December target, the 20 November stored-data cutoff and the 24 November freeze no longer apply. The alpha ships when a candidate meets every bar in `docs/release.md` ("The alpha ships on quality, not a date"). The freeze starts when the planned feature list is done. Work moved past 1 December in earlier entries is back in scope, in order of value and risk. That covers multi-select, 2D zoom, paste and drop, the sharper atlas, groups, the gesture model, 3D handles, the leaderboard, and closing the signed-out token window. The rollback rule and review of stored-data changes are unchanged.

## 9 Nov 2026: the alpha moves to 1 December, and the freeze to 24 November

**Decided by:** owner.

The 17 November demo is replaced by a 1 December target, to use the time on quality. The feature freeze moves from 12 to 24 November, followed by a week of hardening only. Changes to stored data land by 20 November (`docs/release.md`). This brings back into scope work deferred past the 17 November demo, including #164 and the template and compiler revision on stored renders (#179), and account-based voting. The entries below keep the dates they were decided against.

## 4 Nov 2026: the preview says when it isn't the whole design (#164)

**Decided by:** owner, reversing the 31 Oct deferral of #164 and decision 4 of 2 Nov.

The preview now shows when artwork is loading or couldn't load, and publishing waits for it. An image that can't load blocks publishing; a font that misses its load shows a note, and the word publishes in a stand-in, as it did before. This is a targeted change, not the pipeline rewrite that was deferred: atlas builds were already synchronous and pure. The template and compiler revision on stored renders (the #179 part) stays deferred, because it needs a migration.

## 4 Nov 2026: images keep their shape, on a new template version

**Decided by:** owner, on the requirements audit.

A placed image now keeps its shape on the 2D panel and on the tee, in both places. The panels changed shape to match the cloth: front and back about 3:5, sleeves about 3:1. This ships as template `@3`, so existing designs keep the look and panels they were made with (`docs/template-manifest.md`). Brush dots and base patterns stay in atlas proportions.

## 3 Nov 2026: staging is hosted, without SMTP for now

**Decided by:** owner (#186).

Staging runs on the current Vercel deployment (its Production environment) with its own Supabase project, kept separate from any future production project rather than using branches. This replaces "local Supabase until a hosted project exists" for staging. The 17 Nov demo still runs locally. The guest studio is gone from that deployment. Custom SMTP is left out for now, so `email-code-config` fails and sign-in on staging, the browser suite and the real-inbox sign-in stay unproven.

## 3 Nov 2026: a signed-out access token expires rather than stopping at once

**Decided by:** owner (#284).

Sign-out refuses the refresh token, and the API refuses the old access token straight away. Direct Supabase REST checks only the JWT, so until that token expires (at most an hour) it can still read its owner's rows, and can't write. Its owner's files follow the same read policy. This stays as a known limit for the alpha. Closing it would need a migration to check the session on every read, which isn't worth the risk this close to the freeze.

## 2 Nov 2026: the requirements audit's ten decisions

**Decided by:** owner, on the rc.2 audit (`docs/evidence/requirements-rc.md`). PRD section 13 asks for a recorded decision to change Must scope; these are those records.

| # | Requirement | Statement | Decision |
| --- | --- | --- | --- |
| 1 | Section 9, R04 | 50 layers, 32 characters, 2,000 stroke points, 512 KB JSON | **Keep the current numbers:** 40 layers per panel (160 in total), 280 characters, 4,096 points per stroke, 2 MB JSON. Tightening could make existing designs read as over the limit. |
| 2 | R03 | Left, right and reset camera controls | **Left and right added** to the preview's camera bar. **No separate reset:** picking a preset is the nearest thing. |
| 3 | R05 | Warning for a fully off-panel object | ~~Deferred.~~ **Built on 4 Nov.** A layer's centre always stays on its panel, so none is ever fully off. The warning shows when under 30% of it is on the panel, and the layer stays in the list. |
| 4 | R07 | Reports loading or stale until the latest revision renders | ~~Waived with #164.~~ **Built on 4 Nov**, see above. |
| 5 | R09 | Content never silently evicted | **Pruning stays, and History says so.** The 100 latest autosaves are kept, plus every checkpoint, restore and published version. |
| 6 | R10 | Private when a legacy field is absent | **Out of scope for the owned flow.** Cloud designs always have a visibility. The legacy look store is the closed guest surface (see 1 Nov). |
| 7 | Section 10 | Operator takedown | **The manual step is accepted** for a controlled alpha (`docs/deploy.md`). An owner may be able to republish afterwards. |
| 8 | R17 | Select two pattern colours | **Ground plus brush colour is accepted.** There's no second picker. |
| 9 | R13 | Destructive actions name the design | **Unpublish has no confirmation,** because republishing restores the same link. |
| 10 | R16 | Readable from the side | **The thin side-on view is the accepted limit,** from the owner review on #166. |

Also on 2 Nov: render manifest versions stay deferred under the 31 Oct entry for #179.

The owner also chose to fix the cleared public name with a migration rather than change what the studio says: clearing the name now takes it off every live publication. A new name still waits for the next publish, as the pinned title does (#150).

## 1 Nov 2026: the legacy no-auth and no-Postgres rules are superseded for the alpha

**Decided by:** owner, in PRD v1.1 (F09 #144); recorded here so the tracking issues no longer read as current.

The legacy tracking epics #96 and #108 list "Guest author" and "No auth, Postgres" among their constraints, and the guest board they built (#19, #20, #90, #91) took anonymous looks and votes. For the alpha these rules are **superseded**: accounts are required (Supabase Auth), alpha work lives in Postgres behind row-level security, and creating, saving and publishing happen only through the signed-in FLP API. The guest board stays only as a closed, read-only legacy surface: wherever Supabase is configured and sign-in is not switched off, `/api/designs` refuses anonymous looks and votes with 403 on the server and lists no alpha work (`guestBoardClosed` in `src/lib/designs-handlers.ts`; `designs-handlers.integration.test.ts`). The guest-only studio without Supabase is unchanged. The hosted check is on #186.

## 1 Nov 2026: demo polish pulled forward before the freeze

**Decided by:** owner ("demo polish" for the time left before 12 Nov).

Three items deferred on 31 Oct were delivered for the alpha instead, each through its own PR and the rc.2 combine check:

- **#179 sleeve views:** publishing captures five views, and three-view publications stay public (#263).
- **#156 numeric transforms:** X, Y, size and turn fields with drag/number/keyboard parity (#262).
- **#141 legacy import:** a before/after preview, plus uploads of the landing design's images (#261).

The 3D views also render on demand (`frameloop="demand"`, #264). An idle studio draws nothing. This removed the two-tab CI flake and shortens the e2e suite.

**Still deferred:** #164 (the revision-tagged atlas rewrite) and the template/compiler revision on renders (part of #179).

## 31 Oct 2026: defer three large renderer and editor items past the freeze

**Decided by:** owner, when planning the pre-freeze wave.
**Freeze:** 12 Nov 2026.

| Issue | What | Why it waits | Alpha behaviour instead |
| --- | --- | --- | --- |
| #164 R01 | Revision-tagged deterministic atlas composition | A rewrite of the render pipeline. The current v1 projection (`render-projection.ts`) is covered by parity tests and the e2e journey, and replacing it this close to the freeze risks the primary journey. | The projection stays. Known parity gaps are fixed one at a time (#158 opacity, #161 stripe period, #165 collar). |
| #179 P01 (part) | Template/compiler revision on renders | A render pipeline change (see #164). | Sleeve views shipped on 1 Nov: publishing captures five views (front, three-quarter, back, wearer's right, wearer's left). Versions published with three views stay public. The public page says it's a creator-supplied preview. |
| #156 E05 (part) | Numeric transform inputs (x, y, scale, rotation) | A new editing surface plus parity tests. | Delivered on 1 Nov instead (#262); see above. |

## 31 Oct 2026: public media are never cached

**Decided by:** owner (#183). **Superseded for listed designs' pictures** on 13 Dec (edge-cached for at most 5 minutes, purged on unpublish; above).

Public images, the public payload and the share/OG page are sent with `Cache-Control: no-store`, so unpublishing or deleting a design takes effect immediately for every viewer and CDN. The cost is a little more load per view, which is acceptable for the alpha. Images someone already saved can't be recalled; `/privacy` says so.

## 30 Oct 2026: tracker reconciliation and hosted verification

**Decided by:** owner.

Issues whose acceptance criteria are met on local Supabase are closed with evidence comments. Their remaining "passes against the deployed backend" check moves to one checklist on #186, to be worked through when staging exists (`docs/deploy.md`, `pnpm e2e` with `E2E_BASE_URL`).

## Earlier decisions (recorded during delivery)

- **Local Supabase until a hosted project exists.** Replaced for staging on 3 Nov, above (#186).
- **Sign-in is required** for `/create` and `/studio` wherever Supabase is configured. The legacy guest board is closed on the server too (#144, #249).
- **Non-tee concept features** (gown, slip, coat, suit, fabrics, pattern stamps, art) sit behind `VITE_FLP_CONCEPT`, off by default.
- **Published title is pinned** to the publication. A rename shows publicly only after publishing again (#150).
- **Quotas:** 20 designs, 100 named checkpoints and the 100 most recent autosaves per design, 100 MB of uploads; per-account rate limits (#178, #187). See `docs/data-model.md`.
