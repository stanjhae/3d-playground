# Pattern import fixtures

Small files from "other tools" for `../fixtures.test.ts`. Both were drawn
for these tests by the scripts beside them, so they hold no one else's
pattern and are ours to ship. They copy only the file layouts:

- `seamly2d-skirt.dxf`: an A-line skirt's front and back, written as
  Seamly2D/Valentina's AAMA export lays a DXF out: R12, one `BLOCK` per
  piece placed by an `INSERT`, inches (`$INSUNITS 1`, `Units: ENGLISH`),
  the cut line as `LINE`s on layer 1, the sew line a `POLYLINE` on 14,
  turn points on 2, notches on 4, a grain line on 7, keyword text
  (`Piece Name:`, `Quantity:`, `Material:`, `Size:`).
- `freesewing-tank.svg`: a tank top's front and back, laid out as a
  FreeSewing draft exports to SVG: millimetres with y down, `fs-stack` and
  `fs-part` groups, the sew line a `fabric` path of Bézier curves inside a
  `fabric sa` allowance, notches as `<use xlink:href="#notch">`, a
  grain line, the part's title as text.

To redraw them, from `apps/web`:

```bash
python3 -I src/lib/pattern-import/fixtures/make-seamly2d-skirt.py > src/lib/pattern-import/fixtures/seamly2d-skirt.dxf
python3 -I src/lib/pattern-import/fixtures/make-freesewing-tank.py > src/lib/pattern-import/fixtures/freesewing-tank.svg
```
