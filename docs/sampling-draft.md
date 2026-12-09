# The spec sheet as a sampling draft

The PDF spec sheet is a **sampling draft**: enough for a factory to make a first sample from, and nothing more. The founder's validation report (FLV2-12) says no export may be called ready for production without an independent construction expert's sign-off. So the sheet never claims it. Every page's footer says:

> Sampling draft. Not approved for production. Needs a fit sample and an independent construction review before bulk.

The code is `apps/web/src/lib/export/sampling-draft.ts` (the measures, tolerances, seams and stitches, the seam check and the approval stages), `tech-pack-spec.ts` (the sections) and `tech-pack.ts` (the PDF and its tables). Tests: `sampling-draft.test.ts`.

## What the sheet holds

| Section | With a pattern | Without one |
| --- | --- | --- |
| Garment, colours, prints, fonts, images, shape | Yes | Yes |
| Pattern pieces (rows, and drawn to scale) | Yes | No |
| Bill of materials | Yes | Yes |
| Colourways | Yes | Yes |
| Points of measure, graded across all six sizes | Yes | Left out, with a note |
| Seams and stitches | Yes | Left out |
| Graded seam check | Yes | Left out |
| Approvals (empty) | Yes | Yes |

"With a pattern" means the design is in Pattern mode (`document.pattern`). A design without one keeps the sheet it had, plus the materials and approvals, and a note says what's missing and how to add it. The measurements come from the pattern, not the 3D model, so a design without a pattern gets none rather than an estimate.

## Points of measure

Measured flat on the pattern's **sew lines** (the outline, before the 10 mm allowance), in millimetres. Where a garment measurement spans front and back, the front's width and the back's are added and halved: a ½ measure, as the sewn garment measures laid flat. Points are found by the ids the pattern families draw (`lib/pattern/families.ts`) and the side each piece hangs on (`place.anchor`). If an edit removed a point a measure needs, that measure is left out, never guessed.

Codes (P1, P2, …; the letters belong to seams) follow this order, counting only the measures a garment has.

| Point of measure | How to measure | Points used | Kind |
| --- | --- | --- | --- |
| Body length (Bodice length on a dress) | HPS straight down to the hem (or waist seam), on the front | front `neckR`, sew line below it | length |
| ½ chest | Side to side 25 mm below the armhole, front and back added, halved | front and back `armR`/`armL` | girth |
| ½ waist | At the waist point (`waistR`), or along a dress's waist seam | front and back | girth |
| ½ hem | Along the hem, `hemL` to `hemR`, front and back added, halved | front and back | girth |
| Shoulder width | Along the shoulder seam, HPS to shoulder point | front `shR` to `neckR` | length |
| Across shoulder | Shoulder point to shoulder point, straight, on the back | back `shR`, `shL` | length |
| Neck width | HPS to HPS, straight | front `neckR`, `neckL` | neck |
| Front and back neck drop | From the line between the HPS points down to the neck seam at centre front (back) | each piece's neck run | neck |
| Armhole | Along the curve, shoulder point to underarm, front and back added | front `armR`→`shR`, back `shL`→`armL` | girth |
| Sleeve length | Top of the cap straight down the middle to the cuff | sleeve `capMid`, `cuffR`/`cuffL` | length |
| ½ bicep | Across the sleeve 25 mm below the underarm, laid flat | sleeve `capR`/`capL` | girth |
| ½ sleeve opening | Across the cuff, laid flat | sleeve `cuffR`, `cuffL` | girth |
| Hood height | Neck seam at the HPS straight up to the top of the hood | hood `hSide`, top of its sew line | length |
| Hood width | Face edge to the back of the hood at its widest (the crown point's height) | hood `hCrown` | length |
| Skirt ½ waist, ½ hip, ½ hem, length | Waist edge; at the hip point; along the hem; waist to hem down centre front | skirt front and back | girth / length |
| ½ waist, ½ hip (trousers) | Waist edge; at the hip point | trousers front and back | girth |
| Front and back rise | Waist straight down the centre to the crotch point | each piece's `crotch` | length |
| Inseam | Crotch point to hem, along the seam | front `crotch`→`cuffRi` | length |
| Outseam | Waist to hem, along the side seam | front `cuffRo`→`waistR` | length |
| ½ leg opening | Across one leg's hem, front and back added, halved | front `cuffRi`–`cuffRo`, back `cuffLo`–`cuffLi` | girth |
| Pocket width and height, collar height | The finished trim | `pattern.trims` | small part |

A dress's skirt is sewn to its bodice, so the skirt's own ½ waist is left out (the bodice's waist seam measures it).

### Per garment

| Garment (template) | Points of measure |
| --- | --- |
| T-shirt, crop top | Body length, ½ chest, ½ hem, shoulder width, across shoulder, neck width, front and back neck drop, armhole, sleeve length, ½ bicep, ½ sleeve opening |
| Hoodie | The T-shirt's, plus hood height and hood width |
| Coat | The T-shirt's |
| Tailored coat, slip, overall, gown | Body length, ½ chest, ½ waist, ½ hem, shoulder width, across shoulder, neck width, neck drops, armhole; the tailored coat also the sleeve's three |
| Vest | Body length, ½ chest, ½ hem, shoulder width, across shoulder, neck width, neck drops, armhole |
| Dress | Bodice length, ½ chest, ½ waist (at the waist seam), shoulder width, across shoulder, neck width, neck drops, armhole, skirt ½ hip, skirt ½ hem, skirt length |
| Shirt and skirt | The T-shirt's, plus skirt ½ waist, ½ hip, ½ hem and length |
| Suit | The T-shirt's, plus the trousers' |
| Trousers, shorts | ½ waist, ½ hip, front rise, back rise, inseam, outseam, ½ leg opening |

### Graded

Each measure is taken the same way on every size's pattern from `gradePattern` (`docs/grading.md`): XS, S, M (the sample), L, XL and XXL. So the table shows what the graded pattern really measures, not a rule applied a second time. For the tee, ½ chest grows by half the size chart's chest change (front and back each widen by a quarter of it at both sides), and body length by 11 mm a size (6 mm body plus 5 mm armhole).

## Tolerances

**Draft tolerances, to agree with the factory.** FLV's defaults from common practice for a first sample, not a standard. One tolerance per row, chosen by the row's kind and its sample-size value:

| Kind | Value at M | Tolerance (±) |
| --- | --- | --- |
| Girth (a ½ measure, the armhole) | over 300 mm | 6 mm |
| Girth of 300 mm or less, or a length | 500 mm or more | 5 mm |
| | 150 to 499 mm | 4 mm |
| | under 150 mm | 3 mm |
| Neck (width and drops) | any | 3 mm |
| Small part (a pocket, a collar) | any | 2 mm |

## Seams and stitches

Every seam in the pattern (its letter matches the pattern pieces), then each finished edge. Seam classes are ISO 4916, stitch types ISO 4915, written seam first, then stitches. **Every row says "Suggested, confirm with the factory"**: a factory has its own machines and preferences, and a first sample settles them.

A row is **knit** when every piece on it is cut from a knit (jersey or fleece); otherwise **woven**. A knit sewn to a woven is held by the woven, so it takes the woven's lockstitch. A piece with no cloth of its own takes the design's fabric (`fabric-drape.ts` maps the studio fabric to a cloth).

| What | Knit | Woven |
| --- | --- | --- |
| Join seams: side, shoulder, sleeve into armhole (eased), underarm, hood centre, hood to neckline, waist seam, inside and outside leg | 1.01 superimposed; 514 four-thread overlock | 1.01 superimposed; 301 lockstitch, edges neatened with 504 three-thread overlock |
| Hems: body, sleeve, leg, skirt, hood face edge | 6.02 turned edge; 406 two-needle coverstitch | 6.02 turned edge; 504 on the raw edge, then 301 |
| Neckline or armhole with no collar, hood or sleeve | Class 3 bound edge; 406 (self binding or a facing, to choose) | Class 3 bound edge; 301 (bias binding or a facing, to choose) |
| Rib collar to neckline | 1.01 superimposed, rib folded double; 514 | 1.01; 301 with 504 |
| Patch pocket | Class to agree; 301 topstitch, edges turned in | the same |
| Waist edge of a skirt or trousers | To specify: the pattern has no waistband | the same |

Notes on the rows: a knit shoulder seam is taped so it keeps its length; an eased seam (a sleeve cap) eases the longer side in. Seam classes are given to the class and first subclass only (1.01, 6.02, class 3): the full code depends on how the factory folds and stacks the plies, so a deeper code would be a guess. Class 8 (single-ply strips such as belt loops and ties) is not used: no FLV pattern has one. Stitch types not used yet (401 chainstitch, 407 three-needle coverstitch, 605 flatlock) are left out rather than suggested without a seam that needs them.

## Graded seam check

From `seamCheck` (`docs/grading.md`): each seam's two sides are measured in every size, and the table shows the difference at M, the worst difference in any size and which size, and whether it holds in every size (within the difference at M plus 3 mm or 1 % of its length). A sleeve cap is eased on purpose, so it reads "Eased on purpose". Across every template the sew seams' worst difference is under 1 mm.

## Bill of materials

- **Main fabric:** the studio's fabric name, with "Composition and weight: to fill in" (a design doesn't hold them), and each cloth the pieces are cut in, with the pieces.
- **Trims:** Pattern mode's pockets, buttons and rib collar; or trims added anywhere, each with its size and where it sits.
- **Thread:** matched to the design's main colour; type and ticket to agree with the factory.
- **Main label:** "Brand and size: to be designed", placed centre back in the neck seam (the waist seam for trousers or a skirt), suggested.
- **Care label:** "Care symbols: to be chosen (ISO 3758)". The designer chooses them; the sheet never picks or implies any. Fibre composition to fill in. Placed in the wearer's left side seam, suggested.

**Colourways:** the design as drawn is colourway 1 (its colours, thread matched, trim colours); further colourways are for the designer to add.

## Approvals

Five physical sign-offs, each with an empty "Approved by" and "Date": Proto, Fit, Size set, PP sample (pre-production) and TOP (top of production). FLV records an approval only when a person signs a sample; the export never fills one in. Above them, the status line.

## Wording

The studio and the PDF may say "spec sheet" and "sampling draft". Neither says the garment is ready for production or for manufacture, and the sheet's only sign-off wording is the empty approvals' column heading and the status line that says there is none yet (`sampling-draft.test.ts` checks this). Studio copy counts sizes ("6 sizes") and names no size letters, centimetres or fabric weights (`lib/claims-patterns.ts`, `e2e/claims.spec.ts`).
