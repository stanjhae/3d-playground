# Spike: 3D trims as pattern pieces (for Tuesday)

Branch `spike/pattern-trims`. **Throwaway: never merged.** It exists to show on Tuesday that collars, pockets and buttons can be real 3D parts built on Pattern mode, and to estimate what shipping them would take.

## What's in the demo

Open the studio with `?trims` in the address (`/create?trims=1`), pick the Tee, and turn **Pattern** on. Without `?trims`, Pattern mode behaves exactly as on `master`.

| Trim | How it's built | Real cloth? |
|---|---|---|
| **Patch pocket** | An extra pattern piece drawn in the front panel's own flat frame (120 × 135 mm, rounded bottom corners). Its sides and bottom are **sewn onto the middle of the front panel** by a new solver constraint (`attach`: a particle pulled onto a point inside a triangle of another piece). The top is a free, hemmed edge. It drapes in the same solve as the tee. | Yes: simulated with the tee |
| **Topstitching** | Thread dashes 5 mm in from the sewn edges, plus a hem line across the top. Laid on the drape at flat-pattern positions. | Geometry on the drape |
| **Hem thickness** | A folded lip along the pocket's open top edge. | Geometry on the drape |
| **Button** | A small lathe-turned button with four holes and cross-stitched thread, placed at a **front-panel point** (mm). It's the reverse of `panel-point-at.ts`: a panel point goes to a triangle and barycentric weights, which give a position and normal on the drape. It lands on the pocket where the pocket covers the front. | Placed on the drape |
| **Rib collar** | A band swept round the **draped neckline** (the front and back neck edges, joined at the shoulder seams), 20 mm high, with a rib normal map. Not simulated: a rib stands up on its own, so following the sewn neckline is enough. | Follows the drape |

Trims take the garment's colour. The thread colour contrasts with it automatically (light thread on dark cloth, dark thread on light).

## Files (spike only)

- `apps/web/src/lib/cloth/solver.ts`: the `attach` constraint (sewn, or soft with a per-attach compliance). A pattern without trims sends no attaches, so every pinned drape is unchanged and all 280 cloth/pattern tests pass.
- `apps/web/src/lib/pattern/trims.ts`: the trim spec, the pocket piece and its attaches, the neckline loop, and `locate()` (panel point → drape).
- `apps/web/src/lib/cloth/drape-job.ts`, `cloth-client.ts`: carry the trim spec to the worker and back (in the cache key too).
- `apps/web/src/components/scene/PatternTrims.tsx`: dresses the trims (stitching, lip, button, collar).
- `apps/web/src/components/scene/PatternGarment.tsx`, `StudioStage.tsx`: the `?trims` switch, and a closer zoom limit for close-ups.
- `apps/web/src/lib/pattern/trims.test.ts`: drapes the tee with and without trims.
- `apps/web/scripts/spike-trims-capture.mjs`: makes the screenshots and the clip (Playwright with the installed Chrome).

## Evidence

- `trims-spike-demo.mp4`: 48 s at 1366×768. Tee → Pattern on → navy → close-up orbit → colour changes → zoom out.
- `00`–`05-*.png`: 2× screenshots at 1366×768. Before Pattern, Pattern on, navy full view, close-up front, three-quarter, and the collar from above.

## Numbers (headless, this laptop)

- **Particles:** tee 1,537 → 1,710 with the pocket (+173, +11%). Plus 190 attach constraints (38 sewn, the rest soft "rests on the tee").
- **Drape:** settles in 2.1 s of simulated time, the same as without the pocket. Wall-clock time was 0.4–2.9 s per run, depending on how busy the machine was (five other sessions were running). In paired runs, trims added between −15% and +15%, which is within noise. **Not measured on a phone.** The base drape is designed for about 2,200 particles to stay quick on phones (`spacingFor`), and the pocket keeps the tee well under that.
- **Rendering:** stitches are one instanced mesh (~150 dashes) and the collar is one mesh with about 1.6k vertices. Both are negligible.

## What shipping it would take

1. **Data model.** Trims become stored pattern pieces: `kind: 'trim'`, `attachTo: { piece, edges }`, plus a `buttons: [{ panel, x, y, size, style }]` list. That means a pattern v2 or an optional block, validation in `pattern-document.ts`, `validate-geometry.ts` checks (the pocket lies inside its host piece and away from seams), new `patternVersion`s for any template that ships with trims, and the stored-mesh format (`mesh-codec.ts`) carrying the trim layout. **About 1 week.**
2. **Constraint/seam UI in the Pattern editor.**
   - A "Trims" shelf with a pocket, a rib collar and a button.
   - Drop a pocket onto a piece in 2D, drag and resize it, and pick its sewn edges (default: sides and bottom).
   - Click a point to place a button.
   - Live 3D preview through the existing drape (debounced).
   - Today's seam model only joins outline to outline. Pockets need "sewn onto a piece", which the editor must draw as a dashed stitch line inside the host piece. **About 2 weeks**, including phone layout.
3. **Collar as real cloth (optional).** Today the collar is swept geometry. To be real, it becomes a band piece with a seam to the neck edges, needing a seam that spans two pieces (front neck + back neck), which the current one-to-one seam can't express. Either the seam model learns "one edge to a chain of edges", or the band is cut in two halves sewn at the shoulders. **About 1 week.** The swept rib may be good enough for MVP.
4. **Prints and downloads.** Today the pocket takes the base colour, not the print. Next: either match the front print (as a real matched pocket would, using the front panel origin) or print the pocket on its own. Add trims to the GLB bake, the spec-sheet PDF and the SVG/DXF pattern download (a pocket is a cut piece). **About 1 week.**
5. **Phones.** Measure on a mid-range Android with 4× throttle as a proxy. Budget: trims add at most 15% particles. Keep stitching geometry-only (no extra draw calls beyond one instanced mesh). Cap at 2 pockets, 1 collar and 8 buttons per garment.
6. **Which garments.**
   - Shirt-like tops (tee, crop top, hoodie, coat): pockets and buttons first, and the rib collar on crew necks.
   - Hoodie: a kangaroo pocket is the same attach with two free side openings.
   - Trousers and shorts: patch back pockets.
   - Dresses: buttons only at first.
   - Garments without Pattern mode keep today's flat "Details" graphics.

**Rough total for a first shippable version** (pocket + button + swept rib collar on tee, hoodie and coat, with the editor UI, data, downloads and phone checks): **4–5 weeks for one developer.**

## Known limits of the spike

- The pocket and its placement are fixed (`TRIM_DEMO`), and the 2D Pattern editor doesn't show the pocket piece yet.
- There's no cloth-to-cloth collision. The pocket is held just outside the tee by a body offset and soft attaches. With very loose fabrics a fold could poke through.
- The collar is swept, not simulated. Very deep or square necklines would need tuning.
- A saved design doesn't store trims, and stored drapes are skipped while `?trims` is on.
