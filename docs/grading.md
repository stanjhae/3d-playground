# Size grading (graded pattern download)

The studio draws every pattern at one size, the **sample size M**. The pattern download can also give every size, XS to XXL, graded from it: one DXF block per piece per size, or an SVG nest with every size's cut line over the others. The code is `apps/web/src/lib/pattern/grading.ts` (`gradePattern`, `seamCheck`), the export `exportGradedPieces` in `lib/export/pattern-pieces.ts`, and the files `patternDxf({ sizes })` and `patternNestSvg` in `lib/export/`.

**These are FLV's own draft grade rules, not a size standard.** They come from the studio's own size chart (`SIZE_CHART` in `lib/fit-estimate.ts`, the body each size is cut for, close to common unisex EU/UK charts) and from small length steps chosen for a first draft. No ASTM or ISO grade table is used or copied. A graded set is a starting point: a pattern maker should check it, and fit a sample in more than one size, before anything is cut. The download panel says so.

## Grade rules

Increments are cumulative from M. "n" is the number of size breaks from M: XS −2, S −1, L +1, XL +2, XXL +3. A width is per half-piece side: each side seam of a front or back moves by it, so a girth grows by four times as much (a front and a back, two sides each).

| Where | Rule | XS | S | L | XL | XXL |
| --- | --- | --- | --- | --- | --- | --- |
| Chest (armpit level) | Δchest / 4 | −35 | −20 | +20 | +40 | +60 |
| Waist level | Δwaist / 4 | −35 | −20 | +20 | +40 | +60 |
| Hip level, and a hem below a waist | Δhips / 4 | −30 | −15 | +15 | +30 | +45 |
| Hem of a body with no waist point | as the chest (a straight body stays straight) | −35 | −20 | +20 | +40 | +60 |
| Shoulder point, across | 6 mm × n | −12 | −6 | +6 | +12 | +18 |
| Neck point, across (neck width) | 3 mm × n | −6 | −3 | +3 | +6 | +9 |
| Body length, hem to armpit | 6 mm × n; pro rata on a body under 400 mm | −12 | −6 | +6 | +12 | +18 |
| Armhole depth | 5 mm × n | −10 | −5 | +5 | +10 | +15 |
| Sleeve length | 10 mm × n; pro rata under 550 mm (a tee's 245 mm sleeve: 4.5 mm) | −20 | −10 | +10 | +20 | +30 |
| Sleeve width | the cap widened until it grows exactly as much as its armhole (below) | ≈ −19 | ≈ −11 | ≈ +11 | ≈ +21 | ≈ +34 |
| Sleeve with no armhole seam | Δupper arm / 2 (the sleeve wraps the whole arm) | −20 | −10 | +10 | +20 | +30 |
| Skirt, hem to hip | 5 mm × n; pro rata under 500 mm | −10 | −5 | +5 | +10 | +15 |
| Skirt, hip to waist | 3 mm × n | −6 | −3 | +3 | +6 | +9 |
| Trousers, inseam | 5 mm × n; pro rata under 600 mm | −10 | −5 | +5 | +10 | +15 |
| Trousers, rise (crotch to waist) | 5 mm × n | −10 | −5 | +5 | +10 | +15 |
| Trousers, leg opening (hem, outer side) | 5 mm × n | −10 | −5 | +5 | +10 | +15 |
| Hood | neck edge stretched to the neckline's new length; height 5 mm × n | | | | | |
| Any other piece | in proportion: width × Δchest / chest (8.2 % per break), height 1.5 % × n | | | | | |

Millimetres. The size chart's M → L change is chest +8 cm, waist +8 cm, hips +6 cm, upper arm +2 cm; XS and S, and XL and XXL, follow the chart's own steps. The sleeve width row is what the tee's sleeve comes to; others are within a few millimetres of it, and close to the chart's upper arm (+10 mm a half per break).

## How a piece is moved

- **Recognised pieces** (a bodice, skirt, trousers or sleeve) are found by their template point ids (`hemR`, `waistR`, `armR`, `shR`, `neckR`, `hipR`, `crotch`, `capR`, `cuffR`, …) or, failing those, by the piece's roles (the right-most point a role names). A body piece drawn about its centre line that has lost both grades as the body piece it shares the most sew seams with (a front as its back), so the seams between them grow alike.
- **Width** is a smooth deformation, not point by point: between the piece's levels (hem, waist, armpit, shoulder, neck) the increment W(y) and the sample's half-width H(y) are interpolated by height, and a point moves across by W(y) · x / H(y). The centre line (x = 0) stays put, a point on the side moves by the whole increment, and an extra point a person added anywhere moves with the cloth around it.
- **Length** is a piecewise-linear lift by height, the hem fixed, so a neckline deepens a little as the armhole does.
- **Curves** keep their shape: each Bézier handle goes through the deformation's local linear part at its point, so a smooth point's handles stay in one line; after rounding to whole millimetres its shorter handle is laid back along the longer one's line, as the editor does.
- **Mirrors** (the left sleeve, the right hood) follow their source. Every coordinate stays a whole millimetre, halves rounded away from the centre so left and right stay mirror images.
- **Trims**: a pocket or button keeps its size and moves with the cloth under it.
- A bodice, skirt or trousers still hangs from its top: its placement drops as far as its shoulder or waist rose, so a graded pattern drapes too.

## Seams stay sewable

Front and back of a bodice (and of a skirt, and trousers) take the same rules, so side, shoulder and inseam lengths grow alike. A sleeve's cap is widened (a bisection on its width) until it grows exactly as much as its armhole did, so the cap keeps the sample's ease. A hood's neck edge (or any band's seam edge to a body or a sleeve) is stretched across until it is as long, along its curve, as its neckline's new length less the sample's own difference: exactly for a straight, level edge, by a bisection on the stretch for one that rises or curves. A dress's bodice ends at its waist seam, so it grades there by the waist rule, as the skirt's waist does.

`seamCheck({ pattern, base })` reports every seam's two lengths. The graded download (`gradedExport`) runs it on every size, and the studio's sewability check (`validateGeometry`) too: anything a graded size breaks that the sample didn't is still drawn, and named, with its sizes, in an `Annotation:` line of the DXF's style notes and under the SVG nest's key (`Seam check failed: …`, `Check before cutting: …`). The download panel names those seams by the pieces they join. A sew seam passes when its two sides differ by no more than they did at M plus 3 mm or 1 % of its length, whichever is more; an ease seam is reported and may differ. `grading.test.ts` grades every garment template (and the shorts preset and the test tee) XS to XXL and checks each against the pattern schema (`checkPattern`), the sewability check the studio uses (`validateGeometry`) and `seamCheck`. The worst sew-seam drift across them all is under 1 mm: whole-millimetre rounding.

## What the files hold

- **DXF** (`patternDxf({ sizes })`): R12, millimetres (`$INSUNITS 4`), ASCII text, AAMA/ASTM D6673 layers by number: 1 cut line, 2 turn points, 3 curve points, 4 notches (5 mm lines in from where the ray out from the seam's end meets the cut line), 7 grain, 8 internal lines, 11 cut-outs, 13 drill holes, 14 sew line, 15 free-form notes. Turn and curve points are vertices of the layer 1 cut line (a corner cut square gives two turn points). One block per piece per size, named `<piece>_<size>`, each with `Piece Name:`, `Size:`, `Quantity:` and `Material:` on layer 1, where AAMA readers look for them, and its seam lengths and other notes on 15; the style notes once outside the blocks: `Style Name:`, `Sample Size: M`, `Size List:`, `Units: METRIC` and an `Annotation:` that it is a graded draft. No separate grade rule (.RUL) file: CAD imports (CLO, Browzwear, Optitex, Valentina) read per-size blocks more reliably, and a .RUL file tends to get lost on the way. The M blocks are exactly the one-size export.
- **SVG** (`patternNestSvg`): 1:1 in millimetres, each piece once with every size's cut line nested from the hem's centre, each size in its own colour and labelled, the sample solid and every other size its own dash (none like the sew line's), a key, and M's sew line and grain.

The one-size download is unchanged apart from a `Size: M` note in each block, `Sample Size: M`, turn and curve points, and notches drawn as lines.

The PDF spec sheet measures every graded size the same way for its points of measure table, and reports `seamCheck` per seam: [sampling-draft.md](sampling-draft.md).

The files are checked by independent open-source validators in CI (ezdxf for the DXF, expat and xmllint for the SVG), and the imports still to try in CLO 3D, Browzwear and Valentina are listed: [format-validation.md](format-validation.md).

Analytics: `pattern_exported` (`format`: svg, dxf; `sizes`: one, all), [analytics.md](analytics.md).
