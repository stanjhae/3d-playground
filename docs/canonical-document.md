# Canonical document v2: coordinates, transforms and hashing

Covers F04 #139 and F05 #140. The code is in `src/lib/canonical-document.ts` (contract and validator) and `src/lib/canonical-hash.ts` (normalization and hashing). The golden example is `src/lib/canonical-fixtures.ts`.

The 2D document is the source of truth. The renderer, saves and publication all derive from it. Nothing in it has a physical unit: no centimetres, sizes or fit. It describes a print layout on a fixed template.

## Coordinates

| Quantity | Unit and range | Matches the renderer today |
| --- | --- | --- |
| Point `x`, `y` (layer centre, stroke points) | Panel-normalized `[0, 1]`. **Origin bottom-left, y up.** | `panelPointToUv` maps `y` straight to `v`, and atlas rows are `(1 − v) · height` |
| Object `scale` | Fraction of **atlas width**, `(0, 1]` | Text font size and image size are `scale × atlas width` |
| Stroke `width` | Fraction of atlas width, `[0.002, 0.25]` | Same meaning as v1 `stroke.width` |
| Base pattern `period` | Fraction of atlas width, `[0.02, 0.5]` | New in v2: one stripe plus one gap (#161) |
| `rotation`, stripe `angle` | **Radians**, `(−π, π]`, stored as `(−3.141593, 3.141593]`. Positive turns clockwise on screen. | `context.rotate(rotation)` on a y-down canvas |

Panels are **wearer-oriented**: `left` is the wearer's left sleeve. Each panel's print region and render mapping come from the pinned template manifest (`src/lib/template-manifest.ts`, F07 #142). Front and back are the upper half of the atlas and the sleeves the lower half. Canonical `left` and `right` use the opposite `DEFAULT_PANEL_UV` sleeve ids, because the render path names sleeves by mesh side, not wearer side.

### Images: the aspect-ratio extension

An image layer stores `aspect = natural width / natural height`. The image is **contained** in a square whose side is `scale` (in atlas widths), centred on (`x`, `y`) and rotated about that centre (`imageBox`):

- `aspect ≥ 1`: width is `scale`, height is `scale / aspect`.
- `aspect < 1`: width is `scale × aspect`, height is `scale`.

`aspect = 1` reproduces the legacy renderer, which drew every graphic as a `scale × atlas width` square. So old square images look the same, and a non-square image never grows past the box a square one would occupy.

### Optional layer flags: flips and locks

Image and text layers may carry `flipX` and `flipY`, and paint, image and text layers may carry `locked`. Each flag is `true` or left out; the validator refuses `false`, so a document has one form per look. Every build since the R1 reader (#326) reads them; older builds refuse a document that has them (see the rollback floor in `docs/release.md`).

- **Flips** are written since W1 (#338). They mirror the object about its own axes, so a mirrored render panel (the back) keeps them as chosen. Turning a flip off deletes the key.
- **Locks** are written since W3. The layer rail, the inspector and ⌘L / Ctrl+L toggle them through `updateLayer` with `locked: true`; unlocking sends `locked: false`, which deletes the key, so a design that was never locked, or was locked and unlocked, serializes and hashes as it did before. Locking and unlocking are one undo step each.
- A locked layer draws exactly as an unlocked one in 2D, 3D and the atlas (no `ATLAS_COMPILER_VERSION` change). What it changes is editing: `lockedIssues` in `src/lib/canonical-commands.ts` refuses any command that would change a locked layer (move, restyle, rename, hide, restack, remove, or draw into, erase or clear its ink) except an `updateLayer` whose only change is `locked: false`. The editor store and the v1 command stack refuse the same commands (`editsLockedLayer` in `src/lib/design-commands.ts`). Copies of a locked layer start unlocked. A locked item can't be picked on the 2D panel or the 3D garment; clicks pass to what is under it, and it stays selectable from the layer rail so it can be unlocked.

### Parametric shape (shape v1)

A document on a template with a shape map (`templateHasShape`, `shapeSpecFor` in `src/lib/garment-shape-params.ts`) may carry an optional `shape` block that deforms the real model. Each template names its own fields, and the block holds exactly those:

| Template | Fields |
| --- | --- |
| `tee-crew-short@4` and later | `leftSleeveLength`, `rightSleeveLength` (the wearer's sides), `bodyLength`, `bodyWidth`, `necklineDepth` |
| `hoodie@1` | `leftSleeveLength`, `rightSleeveLength`, `bodyLength`, `bodyWidth` (no neckline: the hood is sewn into it) |
| `vest@1`, `crop@1` | `bodyLength`, `bodyWidth`, `necklineDepth` |
| `dress@1` | `bodyLength` (the skirt's, waist to hem), `bodyWidth`, `hemFlare` |
| `trousers@1` | `leftLegLength`, `rightLegLength` (crotch to hem), `waistWidth` (waist and hips) |
| `slip@1`, `overall@1`, `gown@1` | `bodyLength` (the skirt's: from under the bust on the slip, from the waist on the others), `bodyWidth`, `hemFlare` |
| `coat@1` | `leftSleeveLength`, `rightSleeveLength`, `bodyLength`, `bodyWidth` (no neckline: collar and lapels) |
| `suit@1`, `mixed@1` | `leftSleeveLength`, `rightSleeveLength`, `bodyLength` (the suit's shorts, the shirt & skirt's skirt: below the jacket or shirt and its cuffs), `bodyWidth` |
| `tailored@1` | `leftSleeveLength`, `rightSleeveLength`, `bodyLength` (the trousers', crotch to hem, both legs together), `bodyWidth` |

- **Values.** Each is a fraction, and 0 is neutral. Each template has its own safe ranges (`ShapeSpec.limits`). The tee's are shape v1's: sleeves −0.6 to 1.5 of their own length, length ±0.4 of armpit-to-hem, width −0.15 to 0.25, and neckline 0 to 1 (an 8 cm centre-front drop at most). The others are set so no seam opens and no cloth folds over at any limit (`garment-shape-maps.test.ts`). For example, the crop top lengthens up to +100% (as long as a regular top), the vest's V drops at most 0.6, trousers' legs run from −75% (shorts) to +10%, the gown (already floor length) lengthens at most 2%, and the suit's sleeves shorten at most 30% (further, the cloth folded under the arm turns over). The studio clamps and rounds to 3 decimals. The validator refuses anything out of range, and any field the template doesn't have (`$.shape.<field>: unknown field`).
- **One form per look.** The block is stored only when some value is off neutral, with all of the template's fields. A neutral block is refused. `setShape` (a canonical command, one undo step per slider release) removes the block when the result is neutral. So a design that was never shaped serializes and hashes exactly as before. The tee's fields, limits and stored form are unchanged, so the golden hash is unchanged.
- **Migration.** `migrateCanonicalDocument` runs before validation on every read (`readCanonicalDocument`: cloud load, recovery, version preview). A document saved before shapes has no block and reads as neutral. A `null`, neutral or partial block is folded to the stored form, filled with the template's own fields. A template without a shape map is read as the tee's fields, and the validator refuses the block (`this template has no shape`). `schemaVersion` stays 2: the DB pins `schema_version = 2`, so the block follows the optional-field route that flips and locks took (see the rollback floor in `docs/release.md`).
- **Rendering.** `toRenderDocument` passes the shape to the 3D renderer (`DesignDocument.shape`). `GltfGarment` deforms each mesh with `deformGeometry` (`src/lib/garment-shape.ts`), using the garment's region map (`shapeMapFor`: the tee's in `garment-shape.ts`, the others in `garment-shape-maps.ts`): positions only, so vertex, index and UV counts are unchanged and prints follow the cloth. The downloaded models keep their cloth in meshes split by material, not by piece, so their maps reach every mesh (`eachMesh`). The slip, overall dress and gown move each vertex by its position alone. The coat, suits and shirt & skirt first sort their cloth into sleeves and body, piece by piece, when first shaped (`measureSleeved`): a sleeve is its shell plus the pieces sewn to it below the armhole that lie inside it (an under-sleeve, a lining, cuff buttons). An arm resting on the body is not a seam, so a moved sleeve may slide off it there (at most a handful of vertices, `garment-shape-maps.test.ts`). Each garment as made and at both ends of its sliders: [the dresses](evidence/shape-sheet-dresses.jpg), [the sleeved outfits](evidence/shape-sheet-sleeved.jpg) (`SHAPE_EVIDENCE=… pnpm e2e shape -g evidence`). The studio, try-on and every publish capture render through it. The 2D panels and atlas don't change: a shape moves the cloth, not the print layout.
- **Writer behind a flag.** Every build reads and renders a shape on any of these templates. The studio offers the sliders on the tee always, and on the other garments only when the build sets `VITE_SHAPE_ALL_GARMENTS=true` (`src/lib/shape-beta.ts`; rollback floor in `docs/release.md`).
- **Pattern mode.** Entering Pattern folds the shape into the pieces (`shapeToOps`): sleeves, length, width and neckline as before, the dress's hem flare as a `flare`, and trousers' legs as one `lengthen` of their mean, since the pattern lengthens both legs together. Trousers' waist width has no pattern edit yet, so it doesn't carry over; nor does the shorts, trouser or skirt length of the suit, tailored suit and shirt & skirt, since `lengthen` moves the jacket's or shirt's hem too.
- **Known gap.** A local v1 draft drops the shape, as it drops image `aspect`, because the importer pins drafts to `@1`. Cloud saves keep it.

### Pattern mode (pattern v1)

A document may carry an optional `pattern` block: the garment as flat sewing-pattern pieces with seams, which the studio sews and drapes on the body to make the 3D garment (the founder's Workflow 1; plan in `docs/research/2d-to-3d.md`). The reader shipped first, a release ahead of the Pattern (beta) writer (#378), and that writer now saves patterns. Cut-outs are read but not yet written (pattern-reader R). The newer fabrics below are written by the fabric-drape writer (B3).

- **Shape.** `{ v: 1, basis, pieces, seams }`, typed and checked in `src/lib/pattern/pattern-document.ts` (`checkPattern`).
  - `basis` names the pattern template the design started from (`templateId` must be the document's template, plus `templateVersion` and `patternVersion`).
  - Each piece has an `id`, the print `panel` it takes its artwork from, a `label`, a `panelOrigin` (where its origin sits in that panel's frame), a `place` (an anchor on the body, `plane` or `cylinder`, an offset and a turn), optional `roles` (named point groups such as `hem` or `neck`) and an optional `fabric`: `jersey`, `woven`, `fleece`, `denim`, `satin`, `firm`, `linen`, `chiffon`, `canvas` or `wool`. The last four came with pattern-reader R. Their stiffness and weight are set in `FABRICS` in `build-cloth.ts`, which gives chiffon a light, soft drape, canvas a stiff one, linen a crisp one and wool a medium one.
  - **Fabric drives the drape (B3).** In Pattern mode, picking a fabric also sets `fabric` on every piece except the hood (its fleece is fixed by the template) and any trim or band. This is the same undo step as the colour change. `src/lib/pattern/fabric-drape.ts` maps the render fabric to a pattern fabric by its texture: cotton and jersey drape as `jersey`, silk and satin as `satin`, leather as `firm`, and denim, wool, linen, chiffon and canvas as themselves. The pattern's hash changes, so the garment drapes again. Outside Pattern mode a fabric changes only the colour, as before. A piece without `fabric` drapes as `jersey`.
  - A piece is either drawn (`outline`) or the mirror of a drawn piece (`mirrorOf`). Several pieces may share a panel.
  - Outline points are whole millimetres, counter-clockwise, with stable ids. They are cubic Béziers: `hi` and `ho` are a point's handles as offsets, `k: "s"` marks a smooth point, and a corner is the default and isn't written.
  - **Cut-outs (pattern-reader R).** A drawn piece may have `holes`: at most 4, each a closed ring of 3 to 32 points, run clockwise in the piece's frame. Hole points are points like the outline's (whole millimetres, handles, `k`), and their ids are unique within the piece, outline included. Seams and roles name outline points only. A mirror takes its source's holes, so a piece with `mirrorOf` can't have its own. An empty list is refused: a piece without cut-outs leaves `holes` out, so it hashes exactly as before. **Written since C2:** the cut-out op (`cutout` in `pattern-ops.ts`, from the AI assist) and the pattern editor ("Add cut-out", dragging a hole or its points, "Remove cut-out") write `holes`, and removing a piece's last hole drops the key. `validate-geometry.ts` refuses a hole that crosses itself, the outline or another hole (`hole-crosses`), lies outside its piece (`hole-outside`), keeps less than 15 mm of cloth to the edge or another hole (`hole-near-edge`), or is under 400 mm² (`hole-too-small`). The cloth builder meshes each hole as a free edge; a piece without holes meshes and drapes exactly as before.
  - A seam joins two runs, `a` and `b`, each counter-clockwise on its piece from `from` to `to`; `a.from` meets `b.to`. `kind` is `sew` or `ease`.
- **Limits.** 24 pieces, 64 points per piece, 48 seams, coordinates within ±3000 mm, plus up to 4 holes of 32 points per drawn piece. That's about 180 KB at most, well inside the 2 MB content limit.
- **Never with `shape`.** A pattern replaces the shape sliders: entering Pattern mode folds the shape into the pieces. A document holding both is refused.
- **What the reader doesn't check yet.** Whether a pattern can be sewn: a simple outline and matching seam lengths. That check (`validate-geometry.ts`) lands before the writer, so no stored pattern can fail it.
- **Hashing.** Content hashing is unchanged, and a document without a pattern hashes exactly as before. `hashPattern` (`src/lib/pattern/pattern-hash.ts`) hashes the block alone. The server uses it to find the draped mesh stored for that pattern.
- **Migration.** None. `schemaVersion` stays 2, and the block follows the optional-field route that `shape` took.

### Upcoming templates (pattern-reader R)

`template.id` may also name a template a later release adds: `vest`, `crop`, `dress` or `trousers` (`UPCOMING_TEMPLATE_IDS` in `src/lib/template-manifest.ts`), each named after its garment. This build has no manifest for them, so it doesn't know their panels: a document on one takes its own `panels`, 1 to 8 of them with stable ids. Such a document reads and validates, but the build can't open it: cloud load reports it as unsupported, and the API still refuses to store a design no version it knows can open. The garment ids are in `GARMENT_IDS` too, but `isUpcomingGarment` keeps them out of the rail, the studio, create links and the vote filters until their templates ship.

Since D1 (17 Nov) all four have templates (`vest@1`, `crop@1`, `dress@1`, `trousers@1`), so `UPCOMING_TEMPLATE_IDS` and `UPCOMING_GARMENT_IDS` are empty: a document on one is validated against its manifest's panels and opens like any other. The mechanism stays for the next garment a reader names before its writer ships.

### Reader R2: fabric, stretch, fills and the tee's @6

This release reads four additions. The writers (plan section W) merge right after it is deployed (see the rollback floor in `docs/release.md`); the fabric and section-fill writers are described under each field below. Each is left out when unused, so a design without them serializes and hashes exactly as before; `optional-fields.test.ts` pins hashes and atlas pixels from before R2.

- **`base.fabric`** (optional on `solid`, `stripes` and `check`): the garment's cloth, one of the ten base presets in `src/lib/fabrics.ts` (`BASE_FABRIC_IDS`: `cotton`, `silk`, `wool`, `denim`, `leather`, `linen`, `satin`, `jersey`, `chiffon`, `canvas`). Colourways such as `ivory-silk` are refused: each carries its own colour, and the document's colour is the base's, so storing one would name two colours. An unknown id is refused (`$.base.fabric: expected one of …`). **Writer (W):** the Fabric picker on the Color step, and the Pattern editor's, both set it with `setFabric` (one undo step; `null` leaves it out). A fabric is a surface, not a colour: `setBase` keeps the current fabric when the new base names none, so changing the colour or the pattern never drops the cloth, and picking a cloth never changes the colour. `toRenderDocument` emits the preset's `roughness`, `metalness`, `mapId`, sheen, clearcoat, sheer `opacity` and relief (`detailId`, `detailScale`) on the `body` override, with the base's colour (`fabricSurface`). In Pattern mode the same pick re-cuts the pieces (`withDrapeFabric`) in the same step.
- **`scaleY`** (optional on image and text layers): the height scale when it differs from the width, so one side can be stretched. Bounds are those of `scale`, `(0, 1]`. Left out, the layer is uniform and `scale` sizes both axes; a `scaleY` equal to `scale` is refused (`equal to scale; leave it out`), and `updateLayer` drops it when a change makes the two equal. The stretch is along the object's own y axis, before its turn. An image's height is `scaleY` by the aspect rule (`imageBox`): `scaleY / aspect` when `aspect ≥ 1`, else `scaleY`; its width stays `scale` by the same rule. A word's glyphs are scaled by `scaleY / scale` vertically. The atlas (`paint-atlas.ts`) and the selection box (`layer-hit.ts`) read it now, and a uniform layer draws bit-for-bit as before.
- **`fill` layers:** a pattern covering its whole panel, drawn in layer order and clipped to the panel.
  - Shape: `{ id, kind: "fill", visible, opacity, name?, locked?, source, tile, rotation, offsetX?, offsetY? }`.
  - `source` is either `{ assetId, aspect }` (an uploaded or library image, with its natural width / height as on an image layer) or `{ pattern: "stripes" | "check", colors: [ground, ink] }`. Anything else, an empty object included, is refused.
  - `tile` is one repeat as a fraction of the **panel's** width, `[0.05, 1]` (the base `period` is a fraction of the atlas width). For a pattern, one repeat is one stripe plus one gap, square for a check. For an image, the repeat's height follows its aspect.
  - `rotation` is radians in `(−π, π]`, like every other angle in the document, turning about the panel's centre.
  - `offsetX` and `offsetY` shift the phase along the pattern's own axes, as a fraction of one repeat, in `(0, 1)`; 0 is left out. `offsetY` runs up, like `y`.
  - Drawing: the repeat is anchored at the panel's centre and drawn at the cloth's proportions (`surface.stretchY`), like a mark. A pattern paints both its ground and its ink, so it hides what is under it; an image fill shows the image's own transparency, and a missing image draws the hatched placeholder. Stripes and checks share the base's ink rule (`periodicInk`). On a mirrored render panel (the back) the rotation and `offsetX` are mirrored, as for marks.
  - A fill has no position, so it is never hit on the panel or the garment: it is selected, hidden, faded, locked, renamed and restacked from the layer list only. `updateLayer` accepts `opacity`, `visible`, `name` and `locked` for it. The layer list names it "Stripe fill", "Check fill" or "Image fill". An image fill's asset counts as a use of that asset, so a save is refused unless the caller owns it, as for an image layer.
  - **Where the studio puts one (tester pass 3).** "Fill this side" and "All sides" add the fill just above the highest fill already on that panel, else at the bottom, so it sits under every image, word and ink layer there instead of covering them (`sectionFillIndex` in `src/lib/editor-store.ts`). It is the same `addLayer` plus a `moveLayer` in the one batch, so nothing in the document's shape changes.
- **Layer names (tester pass 3).** `name` stays optional, and the studio never writes a default. An image without one is shown by its library label ("Rising Flame", looked up from `src`) or "Image" for an upload (`layerVoice` in `src/lib/layer-hit.ts`), so saved designs need no migration. A stored `name` of "Mark", the old generic label, is treated the same way. The editor refuses a name with emoji ("Emoji can't be used in a layer name. Remove it.", `layerNameMessage` in `src/lib/glyph-coverage.ts`), on the rename field, in the store and in `glyphRefusal`; the validator still accepts any name, so older documents open.
- **`tee-crew-short@6`**: the tee re-baked with printable sides. R2 listed it in `UPCOMING_TEMPLATE_VERSIONS`, so a build with R2 and no manifest read it and reported it as unsupported ("needs a newer version of this app").

**Written since the stretch and seam-gaps writer (17 Nov):**

- **`scaleY`** is written by the 2D editor: the mid-edge handles stretch one side (left and right change `scale`, top and bottom `scaleY`, the opposite edge staying put), Shift on the corner sizes width and height freely, and the inspector's Width and Height fields (with Keep proportions) take exact values. `updateLayer` accepts `scaleY` on image and text layers; the corner and Size keep a stretched layer's proportions.
- **`tee-crew-short@6`** has its manifest (`src/lib/templates/tee-v6.ts`) and is the tee's current version: new tee designs pin it, and designs on `@5` and earlier keep theirs (`docs/template-manifest.md`).

### Fabric-reader M6: six more cloths

This release reads six more values of `base.fabric` and five more pattern-piece fabrics. Nothing else about either field changes, and a design without them serializes and hashes exactly as before.

- **`base.fabric`** may also be `velvet`, `corduroy`, `tweed`, `organza`, `crepe` or `vinyl` (`BASE_FABRIC_IDS`, now sixteen; the six are `M6_FABRIC_IDS`). Each is a base preset with its own texture in `src/lib/fabrics.ts`, rendered like the first ten (`fabricSurface`).
- **A pattern piece's `fabric`** may also be `velvet`, `corduroy`, `tweed`, `organza` or `crepe` (`PATTERN_FABRICS`). Their stiffness and weight are in `FABRICS` in `build-cloth.ts`. Velvet is heavy and fluid, corduroy and tweed heavy and firm, organza light but crisp, and crêpe soft. Vinyl drapes as `firm`, like leather (`fabric-drape.ts`).
- **Writer:** both Fabric pickers (the Color step's and the Pattern editor's) offer the six only when the build sets `VITE_MORE_FABRICS=true` (`offeredFabricIds`). A design already saved in one shows it in the picker on any build. Turn the flag on once this reader has been deployed for 24 h (`docs/release.md`).

### The tee's @7 (18 Nov)

- **`tee-crew-short@7`**: the tee re-baked so both sleeves print all round and lay out as mirror images (`docs/template-manifest.md`). It has its manifest (`src/lib/templates/tee-v7.ts`) and is the tee's current version: new tee designs pin it, and designs on `@6` and earlier keep theirs until their author takes the upgrade. Its panels are the tee's (`front`, `back`, `left`, `right`), so nothing in the document's shape changes.
- **Reader and writer land together.** It was never listed in `UPCOMING_TEMPLATE_VERSIONS`, so a build before it reads a design on `@7` against the tee's panels, validates it, and reports the version as one it cannot open (`unsupported-version`), never dropping anything. `optional-fields.test.ts` loads, round-trips and hashes a design on it.

### Colourways (2 Dec)

A design may offer 2 to 4 **colourways**: the same layout in other colours. They are an optional root array, `colourways`, checked by `checkColourways`; a single colourway is the design itself, so it is never stored, and a design without them serializes and hashes as before.

- **The first is the design as drawn:** `{ id, name }` only. Each other one is `{ id, name, cloth, print? }`. Ids are stable ids that share the document's id space with layers; names are 1 to 24 characters, trimmed, with no control characters.
- **Showing one** is `applyColourway` (`src/lib/colourways.ts`), a pure function of the stored document: `cloth` replaces the base's colour (a patterned base's ground; its second colour stays), and `print`, when set, replaces the design's **print colour** wherever it is used: word fills and outlines, brush marks, recoloured graphics' swaps and pattern fills. The print colour is derived, not stored (`printColourOf`): the colour the visible words, brush marks and graphic swaps use most, ties to the first in panel and layer order. A graphic that keeps its own colours, an uploaded image and the fabric don't change.
- **Commands:** `setColourways` (whole array; fewer than two removes it), `reorderColourways` (by id) and `makeColourwayFirst`, which redraws the design in that colourway's colours and gives the old first the colours it had, so every colourway still looks the same. Each studio change is one undo step.
- **Studio:** the Colour panel's Colourways section adds, names, recolours, reorders and deletes them; the swatches there, in the studio bar at lg and on the phone camera bar switch the views. Which one is shown is a view setting, not saved; editing still changes the design itself, and publishing switches back to the first, so the published pictures are of it.
- **Publishing:** the public payload lists `{ id, name, cloth }` per colourway (`publicColourways`); the share page's 3D view draws the others with `applyColourway`. A favourite pick per signed-in account is stored in `publication_colourway_picks` (`/public/:slug/colourway`).
- **Reader and writer land together.** A build before this one refuses a document with `colourways` (`$.colourways: unknown field`), so cloud load shows it as unreadable and nothing is dropped. From the first design saved with colourways, the rollback floor is this release.

### The chosen figure (2 Dec)

- **`avatar`** (optional, at the root): `{ id }`, the house figure the designer tried the design on (`AVATAR_PRESETS` in `src/lib/avatars.ts`, such as `atelier-tall`). The id is lower-case words joined by hyphens, at most 64 characters; any other field is refused. An id this build doesn't know still reads, so a later release can add figures; it is drawn without one.
- **Writer.** Picking a figure on the publish step runs `setAvatar` (one undo step; `null` leaves it out), so it autosaves and publishes with the version. The share page's 3D view (`ShareViewer`) wears the design on it, as the studio's try-on does. Published pictures still show the garment alone.
- **Hashing.** A design without a figure serializes and hashes exactly as before.

### Trims anywhere (7 Dec)

A design may carry an optional root **`trims`** block: patch pockets, buttons and a collar sewn onto any garment in the studio's Trims tool, outside Pattern mode (Pattern mode keeps its own `pattern.trims`). It is checked by `checkGarmentTrims` (`src/lib/trims/garment-trims.ts`), left out when empty, and each list is left out when it has nothing, so a design without trims serializes and hashes exactly as before (`garment-trims.test.ts` pins it).

- **`pockets`** (1–6): `{ id, panel, x, y, w, h, r?, sewn }`. `panel` is a canonical panel id; `x`, `y` the pocket's centre in panel-normalised coordinates (as above: origin bottom-left, y up); `w`, `h` in millimetres (40–300); `r` the bottom corners' radius (0–60 mm, left out at 0); `sewn` two or three of `top`, `right`, `bottom`, `left` (the rest are the mouth).
- **`buttons`** (1–24): `{ id, panel, x, y, size, color }`: centre as for pockets, `size` the diameter in millimetres (8–40), `color` a `#rrggbb`.
- **`collar`**: `{ style, height, color? }`: `rib`, `shirt` or `polo`; `height` 10–90 mm; `color` left out to match the garment. Garments without an open neck (hoodie, coat, suit, trousers) refuse it in the studio, with the reason.
- **Sizes are millimetres, places are panel points.** The studio measures each panel's millimetres on the model it is shown on (`createSurfaceMap` in `src/lib/trims/surface-map.ts`), so a pocket keeps its size when the garment is reshaped, and a point stays on the same part of the print.
- **Render projection.** `toRenderDocument` carries the block onto the render panels (`mapTrimPanels`), reversing `x` on a panel drawn mirrored, so the share page, Runway, stills and Compare draw them as the studio does.
- **Editor command.** `setTrims` replaces the block whole (one undo step); `null` removes it.
- **Migration.** None. `schemaVersion` stays 2, and the block follows the optional-field route that `shape` took.

### Imported fabric (9 Dec)

A base may carry an optional **`base.customFabric`**: a fabric imported from a U3M/U3MA file (CLO, Browzwear, Vizoo, Swatchbook) in the studio's Fabric tab. It is checked by `checkCustomFabric` (`src/lib/fabric-import/custom-fabric.ts`) and allowed on the solid, motif, stripes, check and gradient bases. A base without it serializes and hashes exactly as before (`optional-fields.test.ts` pins it).

- **`base.fabric` is required beside it**: the closest preset, chosen from the import's weight, thickness, bend and stretch by the calibration table in `src/lib/fabric-import/drape-map.ts`. Every path that can't draw the import (flat thumbnails, older builds) falls back to that preset, so the garment still reads as the right kind of cloth.
- **`name`** (1–80 characters, trimmed), **`maps`** `{ color?, normal?, roughness? }`, each `{ assetId }` (the owner's uploads: checked on save like an image layer's, copied on remix, listed for the share page and seen by the orphan sweep), **`repeatMm`** `[w, h]` (1–10000: one tile's size on the cloth), **`drape`** (a pattern-piece fabric, for Pattern mode's drape).
- **`tone`** `#rrggbb`: the colour map's average, required exactly when there is a colour map. The garment's base colour tints the map (`colour ÷ tone` per channel), so the import shows as scanned until someone picks another colour.
- Optional finish and facts: **`roughness`**, **`metalness`** (0–1), **`sheen`** (above 0, at most 1), **`weightGsm`** (above 0), **`thicknessMm`** (above 0, at most 50), **`composition`** (at most 120 characters). They label the swatch and tune the material; none changes the drape beyond `drape`.
- **Render projection.** `toRenderDocument` gives the body a `custom` override (map URLs and repeat) once the map sources are known; `applyLiveOverrides` swaps the preset's maps for them. The flat still projects without them (colour only).
- **Editor command.** `setCustomFabric` sets it with its preset in one step, or removes it (`customFabric: null`), keeping the preset. `setFabric` clears it; `setBase` keeps it (a new colour, size, turn or pattern) unless the new base names a different preset.
- **Public scene.** The share page and a remix get the maps, repeat and finish, but not the owner's `name` (made a neutral "Imported fabric") or `composition`, as layer names are dropped (`withPublicCustomFabric`).
- **Migration.** None. `schemaVersion` stays 2; older builds refuse such a design predictably (`$.base.customFabric: unknown field`) and never drop it. The writer (`VITE_FABRIC_IMPORT`) is on for beta since 9 Dec; the rollback floor is in `docs/release.md`.

### Gradient base (21 Dec)

A fifth base kind, **`gradient`**: two colours blended over the whole garment (client, 21 Dec: pick two colours, say where each sits, and have them blend). Shape: `{ kind: "gradient", colors: [first, second], direction, midpoint, fabric?, customFabric? }`.

- **`colors`**: the first sits where `direction` starts, the second at its other end. The first is the cloth colour, as a patterned base's ground is: picking Gradient starts it from the current cloth colour, and Colour & fabric and colourways change it.
- **`direction`**: `down` (top to bottom), `up`, `right` (left to right as you face the front), `left`, `down-right` (top left to bottom right), `down-left` (top right to bottom left). `GRADIENT_DIRECTIONS` in `src/lib/base-gradient.ts`; anything else is refused.
- **`midpoint`** `[0.1, 0.9]`: how far along the way the two colours are half and half (0.5 halfway). Required; no `period` or `angle`.
- **Drawing** (`drawGradientBase` in `paint-atlas.ts`): every atlas pixel of a panel takes the blend's colour where it sits on the garment, not on its piece. With a model print space (`print-space.ts`) top to bottom runs from the garment's highest point to its hem and left to right from one side seam to the other, so the front, back and sleeves read one height and the blend runs on over the seams; sleeves phased from the body (`SLEEVES_FROM_BODY_SINCE`) keep their measured heights. A sleeve measured from its own middle (the T-shirt, crop top, bomber, trucker jacket, and every garment's @1) is hung from the body's highest point and takes its own side's colour across (`gradientPanelShift`): close, but not measured. A template with panel frames and no print space uses the frames; anything else blends over each panel's own rectangle. It is one more `base-fill-*` stamp of the projection, so the 3D view, the Flat 2D view, the avatar, published stills and the exported model draw it with no code of their own.
- **Editor commands.** `setBase` picks it; `baseStyleCommand` changes its colours, direction or midpoint, one undo step each (the slider commits when let go).
- **Migration.** None. `schemaVersion` stays 2, and the Supabase side stores the document as JSON without checking the base. A build before this one refuses such a design predictably (`$.base.kind: expected one of …`), as it refuses the 18 pattern names added on 20 Dec, and never drops it; designs saved before load unchanged.

- **Trim follows it (21 Dec, with colour blend areas).** Trim the print never reaches (the T-shirt's neck rib; cuffs and hem bands where a model builds them unprinted) used to stay the plain cloth colour, a white ring on a dark top. With a gradient or blend base each unprinted corner of the 3D garment now takes the base's colour at the nearest printed corner (`tintUnprinted` in `apply-ink.ts`, from `baseColorSampler` in `paint-atlas.ts`: the base alone, so a print at the neckline never runs onto the rib). The exported model carries the same colours per vertex (`tintedColors` in `export/garment-glb.ts`). A solid or repeating base leaves trim the cloth colour, as before.

### Colour blend areas (21 Dec)

A sixth base kind, **`blend`**: colour points placed on the garment, the cloth blending smoothly between them (client, 21 Dec: "allow users to define specific areas directly on the 3D garment model and create smooth color transitions between them"). A gradient whose stops are placed on the garment rather than set by a direction and a midpoint. Shape: `{ kind: "blend", points: [{ panel, x, y, color }, …], fabric?, customFabric? }`.

- **`points`**: 2 to 6 (`BLEND_LIMITS` in `src/lib/base-gradient.ts`). Each names one of the document's own panels and a point on it in the same canonical panel space as a layer's `x`, `y` (0–1, `y` up; the back as its layers are, mirrored for drawing by the template's `renderMirrorX`), and a lowercase `#rrggbb`. No other field. The first point's colour is the cloth colour: what Colour & fabric and colourways change, what trim and older pictures show.
- **The blend** (`blendPixels` in `paint-atlas.ts`): each pixel takes the points' colours weighted by inverse distance to the power 3 (`BLEND_POWER`), so a point's own colour holds round it and the next blends in across the space between. Distances are measured in the gradient's garment frame (the print space, as `gradientPlace` places pixels) with depth added (`blendDepth`): the front's middle stands out toward the viewer and the back's away, by 0.6 of the body's half-width, the two meeting at the side seams, sleeves and hoods at the sides. So a point on the front colours the front, not the back behind it, and the blend runs round the side seams and over the shoulders. A point is placed by the same mapping as the pixel it prints at, so it sits exactly on its colour.
- **Projection.** It is the gradient's `base-fill-*` stamp with `gradient.points` (render panels and places), and `framesByPanel` on templates placed by panel frames. `colors`, `direction` and `midpoint` on that stamp are the first two points' colours top to bottom: what a build that knows gradients but not points draws from a stored render document.
- **Limits.** Where a model's sleeves measure their print from their own middle (the T-shirt @4–@7, crop top, bomber, trucker jacket, every @1), a sleeve takes one colour per height, as the gradient's does, until its print space is rebuilt with `SLEEVES_FROM_BODY_SINCE`; nothing here changes then. Pattern mode, which drapes its own pieces, blends over each piece's own rectangle.
- **Editor commands.** `basePatternCommand` starts it with two points high and low on the front (the cloth colour first); `blendPointsCommand` sets the points after one change (added, moved, recoloured, removed), held to 2–6, to the document's panels and to thousandths: one undo step each.
- **Migration.** None. `schemaVersion` stays 2; `BASE_KINDS` is appended to, so a build before this one refuses such a design predictably (`$.base.kind: expected one of …`) rather than drawing something else, and never drops it. Every design saved before loads unchanged.

## Content hashing

`hashCanonicalDocument` returns `sha256:<hex>` over the UTF-8 bytes of `serializeCanonicalDocument`. The serialization:

1. normalizes strings to Unicode NFC;
2. rounds numbers to 6 decimals (`Math.round(n × 10⁶) / 10⁶`), writes `−0` as `0`, and rejects non-finite numbers;
3. sorts object keys by code unit and keeps array order (layer order is z-order, bottom first);
4. writes compact JSON with no whitespace.

Store the normalized form (`normalizeCanonicalDocument`), not the raw editor state. Then the hash is the same before save and after reload, and an identical revision is detectable by hash alone. The 6-decimal rounding is why the angle bound is 3.141593: raw π (3.14159265…) is valid and still valid after it rounds up.

Hash only a document that has passed `validateCanonicalDocument`. The validator rejects unknown fields, so no numeric-string keys can reorder the JSON.

## Example contract

`GOLDEN_DOCUMENT` has a striped base, a brush stroke and an eraser stroke on the front, a 3:2 image, and NFC text on the back. Its serialization hashes to:

```
sha256:e081116ffc8971eccb2c8b466f21bf289306bbec33a906e6bd173fc542843b56
```

`canonical-hash.test.ts` pins that value. Tests confirm the same hash for:
- a JSON save/reload round trip
- reordered keys
- decomposed text (`e` + combining accent)
- sub-precision numeric noise

Any visible content edit changes the hash. `shasum -a 256` over the serialized bytes produces the same digest, so the hash does not depend on JavaScript.

## Legacy v1 import (F06 #141)

`importLegacyDesign` in `src/lib/legacy-import.ts` reads a v1 document, an editor draft (`flv:draft:current`) or a snapshot (`flv:draft:mornings`). It never uses the permissive v1 parsers. Cloud saves accept only `validateCanonicalDocument`, and every import result passes it.

The adapter has three outcomes:
- **`warnings`:** content was imported, but something about it changed.
- **`unsupported`:** content was left out, each item with a path.
- **Rejection:** `corrupt`, `already-v2`, `unsupported-garment`, or `invalid` (the converted result failed v2 validation, for example because of duplicate IDs).

| v1 | v2 | Outcome |
| --- | --- | --- |
| `garmentId: 'tee'` | template `tee-crew-short@1` (v1 placement is render space, which `@1` keeps as stored) | Any other garment is rejected (`unsupported-garment`) |
| `garmentVersion` other than 2 | current template | Warning |
| `structural` other than neck `crew` and sleeve `short` | — | Unsupported |
| First `overrides[].color` | `base: solid` | Warning that names the material. Other part colors, `mapId`, `roughness` and `metalness` are unsupported. |
| Panel `left` / `right` | `right` / `left` | v1 ids name the render sleeve: v1 `left` is built at −x, the **wearer's right**. The same physical sleeve keeps its print, routed through the manifest's `renderPanel`. |
| Panel `sleeve` (before four panels) | `right` | Warning. **Documented mapping:** v1 had one sleeve panel, drawn on render panel `left`, which is the wearer's right sleeve. |
| Paint layer | One paint layer per panel that has strokes | If the strokes span several panels, IDs get a `--<panel>` suffix |
| Brush and eraser strokes | Same tool; points flattened to `[x, y, …]` | Pressure that changes along a stroke is kept per point in optional `pressures` (W2, from 11 Nov 2026), with the stroke's own width. Even pressure, as with every mouse stroke, folds into the width as before (warning if it differs from 0.7, the old default), so those strokes store no `pressures`. Off-panel points are clamped exactly as the old renderer clamped them (warning). |
| `fill` stroke | — | Unsupported |
| Graphic | `image`, `aspect: 1` | Gets a reserved `asset_legacy_<sha256(src)[0:32]>` ID and is listed in `pendingAssets` for upload (S01 #170). Tint is dropped (warning). |
| Text | Text | All content is kept. A warning appears when it was longer than the 32 characters the old preview showed. Over 280 characters is unsupported. |
| `scale` out of `(0, 1]`, width out of range, too many points | — | Unsupported (clamping would change the look) |
| `rotation` | Same angle wrapped into `(−π, π]` | Lossless |
| `pattern` layer, locked `art` layer | — | Unsupported |

Placement (`x`, `y`, `scale`, `rotation`) copies across unchanged, so `panelPointToUv` gives the same atlas position before and after import.

**Never overwriting owned work.** Imports are deterministic: the same source always produces the same document, `contentHash` and `importKey`. `importKey` is a UUID (version-8 layout) derived from the SHA-256 of the original. Pass it as the `mutation_key` to `flp_create_design`, and a repeated import returns the design it already made, instead of creating a duplicate or overwriting anything. `backup` holds the exact original input so that it can be kept alongside the import.

## Editor commands and the interim render projection (E01 #152)

`src/lib/canonical-commands.ts` defines the editor's v2 command stack.
- **Commands:**
  - add or remove strokes, and clear a single paint layer;
  - add, update, move, copy or remove layers;
  - set the base.
- **Purity:** commands are pure, and the caller supplies any new IDs.
- **Strict results:** every result must pass `validateCanonicalDocument`. An invalid result is rejected and leaves the stack unchanged, with no clamping, and a layer can only be patched with fields its kind allows.
- **History:** at most 100 undo steps; E09 needs at least 50.
- **Revisions:** `revision` increases on every change, undo and redo included, and loading a document drops history but keeps revisions increasing. The editor, renderer, history and save controller key on it.

`src/lib/render-projection.ts` is the **only** v2 → v1 conversion. It feeds the existing atlas, paint canvas and layer UI until R01 #164 renders from v2 directly.
- Panels map through the template manifest (`canonicalPanel` and `renderPanel`).
- The document's template version sets each panel's x direction. On `@2` the back is mirrored into render space (seen from behind), and `@1` keeps it as stored. The editor maps input back the same way. See docs/template-manifest.md (R02 #165).
- Images need an `assetSources` map. One without a source is reported in `missingAssets` and projected as a `missing` graphic with no `src`. The atlas, and so the 2D panel and the scene, draws it, or an image whose bytes failed to decode, as a placeholder at the layer's box: a hatched fill with a thin border in `#8c8478`, at full strength whatever the layer's opacity (#154). It cannot be copied, because there are no bytes to copy.
- Brush opacity is carried in the stroke colour as `#rrggbbaa`, the encoding the live stroke already uses, so the slider's value is stored as the 8-bit alpha it was drawn with. Paint layer opacity is carried as the layer's `opacity`. A translucent stroke is composited once, not dot by dot, so a 30% stroke is 30% along its whole length. A paint layer with erasers, or with opacity below 100%, is drawn on its own and then composited, so its erasers clear only its own strokes: paint, words, graphics and the base pattern beneath are never cut (#158, #159). A live eraser previews inside the layer it will be committed to.
- The base `period` becomes the base stamps' `period`. One stripe plus one gap spans `period` atlas widths, computed per atlas pixel, so the 512px atlas and the 256/160px published art agree. Switching stripes ↔ check keeps the period. Local drafts carry it back through the importer (#161).
- Known gaps until R01: a local v1 draft drops image `aspect` and placeholder images on reload (the v1 parser keeps neither). Cloud saves are canonical and keep both.

A test checks that a legacy design imported and then projected puts every supported layer and stroke back at the same atlas position.

### Text faces and glyph coverage (#155)

Text uses the two bundled faces: `display` is Cormorant Garamond 600 and `sans` is Outfit 400.
- **Coverage:** `src/lib/glyph-coverage.gen.ts` lists the code points each face can draw. It is generated from the fontsource files by `node scripts/glyph-coverage.mjs`, which reads each `@font-face` file's cmap and keeps the part inside that face's `unicode-range`. A unit test fails if the table no longer matches the installed fonts. Display covers Latin, Latin Extended, Cyrillic and Vietnamese. Sans covers Latin and Latin Extended.
- **Refusal:** a command that sets a word's text or face to characters the face can't draw is refused through the same `limitNotice` path as the length limit (#243). The message names the characters, which are compared composed (NFC) and per grapheme. It suggests the other face when that face can draw the whole word, for example: "The sans face can't draw “Ж”. Remove it or switch to Display." Copying such a word is refused too.
- **Loading:** an imported, recovered or restored document that already holds such a word opens normally, with a notice that says which panel the word is on. The word can still be moved, recoloured, fixed or deleted.
- **Font loading:** canvas text never waits for a web font, so `src/lib/text-faces.ts` loads each word's face (and the subset its characters need). Until the face loads, the 2D panel draws the word in a fallback face and the 3D view leaves it out. When each load finishes, both redraw. A face that fails, or takes longer than 3 seconds, falls back for good, so a word is never left blank.

### The editor store on v2 (E01 #152, part 2)

**The tee's source of truth** is the canonical stack in `src/lib/editor-canonical.ts`.
- The store still issues its existing commands. For the tee, `translateCommand` maps them onto canonical commands.
- `document` is derived through `toRenderDocument`.
- `revision` and `importNotes` are store state.
- Every load (`loadDesign`, `hydrateDocument`, `restoreMorning`) converts through `convertLegacyDesign`. That is the synchronous core of the legacy importer; it never uses the permissive v1 parser. Loading also resets undo.

**Input normalisation:** pointer and slider input is normalised in the translator. A drag past the panel edge pins to the edge, and angles wrap. Anything else invalid is refused by the validator.

**Concept garments** (gown, slip, coat, suit, mixed) keep the legacy v1 stack. On the v2 tee, the studio hides what v2 cannot hold:
- per-mesh fabrics and finishes
- the legacy fade stamp (the v2 base has its own `gradient` kind since 21 Dec)
- pattern stamps and the fill tool
- neck, hem and sleeve variants

`VITE_FLP_CONCEPT=true` shows concept garments in the silhouette switch. Remixing a concept look from the board still opens it.

**Pixel parity:** `editor-canonical.test.ts` renders the same store commands through the legacy stack (master's behaviour) and through v2 plus the projection. The atlases are pixel-identical for strokes on all four panels, erasing and graphics. One intentional change: a base stripe or check now always sits **under** prints, where v1 painted it over any ink drawn before it was picked.
