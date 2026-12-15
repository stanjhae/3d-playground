# Sourced jackets (15 Dec): evidence

Taken on a local dev server with trims on (as beta). Figure stills in a portrait window, cropped to the figure.

## Bomber: baked against sourced

| What | Files |
| --- | --- |
| Baked (top row), sourced (middle) and the hoodie (bottom) on the tall female figure: front, three-quarter, side, back | `compare-bomber-female.jpg` |
| The same on the tall male figure | `compare-bomber-male.jpg` |
| Alone in the studio, baked / sourced / hoodie: front, three-quarter, back | `compare-bomber-alone.jpg` |
| The two models' cloth alone in one colour (baked above, sourced below): front, three-quarter, side, back | `compare-bomber-alone-model.jpg` |
| The sourced bomber alone: front, three-quarter, side, back | `bomber-sourced-alone-*.jpg` |
| On the tall female and male figures | `bomber-sourced-female-*.jpg`, `bomber-sourced-male-*.jpg` |
| A check print on every side | `bomber-sourced-check-*.jpg` |
| Each flat side in the Flat view, and the exported sheet's flat sides | `bomber-sourced-flat-*.jpg`, `bomber-sourced-sheet-flat-sides.jpg` |
| The picker tile, under Outerwear | `bomber-sourced-picker-tile.jpg` |

The baked bomber's pictures are in `../jackets-2026-12-15/` (`bomber-*`).

Looked at critically: the sourced bomber has the folds, the slash and sleeve pockets and the rib texture the baked one lacks, and stands nearer the hoodie. Left as they are: a few pixels open at the centre back just under the rib hem on both tall figures (the figure's own cover leaves skin out under a hem near the hips; the hem was lengthened at the back until only these remain); the hands show forward of the cuffs, the sleeves being cut a little short for the tall figures; the zip is a trim, its pull the model's own.

## Arm pose

`arm-pose-out-vs-down.jpg`: the bomber and the denim jacket as downloaded (arms out, rows 1 and 3) and as prepared (sleeves bent down, rows 2 and 4), one colour, maps dropped.

## Triage of the other 13 downloads

As loaded with their own maps (`triage/<file>.jpg`: front, three-quarter, side, back; some files face sideways or are in centimetres or millimetres, so the labels may not match the view) and their UV layout (`triage/<file>-uv.jpg`). Size is the GLB with textures dropped after Draco; a 1024² normal map adds roughly 0.3–1 MiB as PNG.

| File | Alone | Closed | Clean unwrap | Nothing that can't be stripped | Budget (tris, KiB) | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| `free_shirt.glb` (NIXO) | yes | yes (buttoned) | yes, pattern pieces | "N" chest logo is its own print material: drop it | 53k, 199 | **Accept with rework:** turn to face front, drop the logo material, bend sleeves down |
| `button_shirt_sleaveless_1.glb` (neutralize) | yes | yes | yes, pattern pieces | no maps at all | 31k, 135 | **Accept** (sleeveless blouse; mm units, scale only) |
| `t-shirt_polo_lengan_pendek.glb` (Ikal.Ichwan) | yes | yes | yes, pattern pieces (UVs in cm) | colours by material only | 49k, 198 | **Accept** (polo; short sleeves already near our pose) |
| `basic_sweatshirt.glb` (kurmanin) | yes | n/a (pullover) | yes, 8 islands | colour block in base colour only; odd round pieces in the normal map | 20k, 91 | **Accept with rework:** drop colour, bend sleeves down; check the normal map's stray islands |
| `male_basic_longsleeve.glb` (kurmanin) | yes | n/a | yes, 4 islands (front, back, sleeves) | yoke and back label in base colour only | 7k, 35 | **Accept with rework:** drop colour, bend sleeves; thin and plain, near our tee |
| `tank_top.glb` (Shift4cube) | yes | n/a | yes, 2 pieces | "Shyft cube" logo is in the base colour only; normal map is plain rib | 21k, 117 | **Accept with rework:** drop colour; we already have the vest |
| `male_cargo_pants.glb` (kurmanin) | yes | yes | yes, 17 islands | red patches in colour; a hanging flap at the hip is geometry in the one mesh | 10k, 52 | **Accept with rework:** cut the flap; or skip in favour of `pants.glb` |
| `pants.glb` (MalahovaVladislava) | yes | yes | mostly, 11 large islands | stitching and pockets in the normal map, fine on any colour | 76k, 388 | **Accept with rework:** halve the triangles; as a new cargo garment (below) |
| `puffer_jacket.glb` (oluwaphemi) | yes | yes (zipped) | each quilt tube is its own piece (78) | grey rib by material | 85k, 1875 (Draco did not shrink it) | **Accept with rework:** weld and simplify to ~40k, assemble panels from the tubes; most work of the accepted ones |
| `jacket.glb` (local.yany, blazer) | yes | open by design (lapels) | 8 large islands, 121 in all (buttons) | plain cloth; buttons textured | 52k (skinned), 254 | **Accept with rework:** bake the skin out, buttons as hardware, bend sleeves |
| `varsity_jacket.glb` (Francesco.Gucciardi) | yes | open, shows a quilted lining | yes | "DETROIT LIONS" and a helmet (NFL marks) in the colour **and** the normal map | 31k, 149 | **Reject:** trademark in the normal map; open front |
| `windbreaker.glb` (Egorova_art) | yes | yes (zipped, hood up) | yes, pattern pieces | colour block by material | 46k, 187 | **Accept with rework:** bend sleeves; drop the gloss |
| `pink_drawstring_hooded_sweatshirt.glb` (Style3D) | yes | n/a (cropped hoodie, pullover) | yes, pattern pieces | plain | 110k, 544 | **Accept with rework:** simplify to ~50k; close to our hoodie, so a cropped variant |

**`pants.glb` against the Trousers:** it would look better: pockets, flaps, top-stitching and folds against the Trousers' plain 13 cm-deep tube (`triage/pants-vs-trousers.jpg`: Trousers, `pants.glb` in one colour, `pants.glb` as downloaded). But it is a different garment (wide cargo, stacked hems that touch the floor), not a better plain trouser, so it should come in as its own "cargo trousers" beside the Trousers, not in their place. The Trousers template was not touched.

## Trucker: baked against sourced

`compare-trucker-female.jpg`, `compare-trucker-male.jpg`: baked trucker (top), sourced from `modern_denim_jacket.glb` (middle), hoodie (bottom); front, three-quarter, side, back. Single stills: `trucker-sourced-*.jpg`.

**Verdict: ship the baked trucker (PR #579), not this one.** The sourced denim jacket keeps real folds and pocket flaps, but as prepared it looks worse on the figure:
- The figure's shoulders show through at both shoulder seams.
- The collar's edge is ragged against the neck.
- It hangs to mid-thigh over the shorts, a shirt-jacket length rather than a trucker's.
- Its stitching, rivets and buttons were painted in the base colour, so they go with it. Buttons come back as start trims, the stitching does not.

Fixing the shoulders and length would mean seating it higher, shortening the body at import, and measuring again. The work stays on branch `claude/trucker-sourced`.
