# Format validation (export files)

The founder's Phase 2 report (FLV2-11) asks us to "validate format fidelity … benchmark before funding". We have no CLO 3D, Browzwear or Gerber licence, so this page covers what independent open-source tools can prove about FLV's export files, what they can't, and the manual import checks someone with a licence still has to do.

Every check here runs in CI, in the **Export format validators** job (`.github/workflows/ci.yml`, `formats`). Like the browser jobs, it skips its steps when a pull request touches nothing under `apps/web` or the shared files. It takes about two minutes. When it fails, the files it checked are uploaded as the `format-samples` artifact.

## How the files are made

The downloads normally run in the browser (`lib/export/run-export.ts`). For these checks they are made in Node by two Vitest files. With `FLV_FORMAT_SAMPLES` set to a folder, they write what they make there:

- `src/lib/export/format-samples.test.ts` makes a pattern DXF and SVG for every garment template that has a pattern (its newest version, so `tee-crew-short@7`), in the sample size (M) and graded XS to XXL, and a PDF spec sheet for each. It does the same for the trousers' shorts preset and for a tee with a pocket, two buttons and a rib collar. It also makes one spec sheet for a design with no pattern. That is 30 DXF, 30 SVG and 16 PDF files.
- `src/lib/export/garment-glb-validator.test.ts` makes the GLB two ways, and runs the glTF Validator on each:
  - **Pattern mode:** each of those patterns is draped (`runDrapeJob`) and dressed through `buildPatternScene`, as the studio does it.
  - **Template mode:** each shipped garment model in `public/models` is decoded (Draco) into the meshes the studio draws.

  Every garment wears a fabric with sheen and a twill relief (a normal map), with a print baked into its base colour. The trims tee also has its buttons, topstitching, pocket lip and rib collar. That is 35 GLBs in all. In Node, the canvas the exporter draws pictures on is a stand-in, so every texture is a 1×1 PNG. As in `garment-glb-trims.test.ts`, the geometry, materials and file layout are the real ones.

To run it all locally from `apps/web`:

```sh
python3 -m venv .venv-dxf                  # project-local, git-ignored
.venv-dxf/bin/pip install ezdxf==1.4.5 pikepdf==10.18.4
FLV_FORMAT_SAMPLES=/tmp/flv-formats pnpm exec vitest run \
  src/lib/export/format-samples.test.ts src/lib/export/garment-glb-validator.test.ts src/lib/fabric-import/u3m-schema.test.ts
.venv-dxf/bin/python scripts/validate-dxf.py /tmp/flv-formats/dxf
.venv-dxf/bin/python scripts/validate-svg.py /tmp/flv-formats/svg
.venv-dxf/bin/python scripts/validate-pdf.py /tmp/flv-formats/pdf
cat /tmp/flv-formats/glb/summary.txt
```

The GLB and U3M checks also run in plain `pnpm test`, without the folder.

## GLB (3D model)

**Validator:** the Khronos glTF Validator, `gltf-validator` 2.0.0-dev.3.10 on npm (Apache-2.0), as a devDependency only. It is the reference validator for glTF 2.0.

**What passes:** all 35 GLBs have **0 errors**. The only warning left is the accepted one below. The test fails on any error, and on any warning other than that one.

```
glTF Validator 2.0.0-dev.3.10, 35 GLBs
tee-crew-short@7                   errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
hoodie@1                           errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
coat@1                             errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
suit@1                             errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
tailored@1                         errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
mixed@1                            errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
slip@1                             errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
overall@1                          errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
gown@1                             errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
vest@1                             errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
crop@1                             errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
dress@1                            errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
trousers@1                         errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
trousers@1-shorts                  errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
tee-crew-short@7-trims             errors 0  warnings 2  infos 8  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE, UNUSED_OBJECT)
model-coat                         errors 0  warnings 17  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-crop                         errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-dress                        errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-garment-print                errors 0  warnings 10  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-garment                      errors 0  warnings 10  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-hoodie                       errors 0  warnings 8  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-jacket                       errors 0  warnings 9  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-mixed                        errors 0  warnings 13  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-overall                      errors 0  warnings 23  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-slip                         errors 0  warnings 12  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-suit                         errors 0  warnings 17  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-tailored                     errors 0  warnings 37  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-tee-real-v5                  errors 0  warnings 4  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-tee-real-v6                  errors 0  warnings 4  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-tee-real-v7                  errors 0  warnings 4  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-tee-real                     errors 0  warnings 4  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-tee-v                        errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-tee                          errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-trousers                     errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
model-vest                         errors 0  warnings 1  infos 0  hints 0  (MESH_PRIMITIVE_GENERATED_TANGENT_SPACE)
```

**Found and fixed:** the coat, the suit and the mixed outfit each had a defect that made their template-mode GLB invalid glTF:

| Model | Before the fix | After |
| --- | --- | --- |
| coat | 15 errors, 17 warnings | 0 errors, 17 warnings |
| suit | 12 errors, 17 warnings | 0 errors, 17 warnings |
| mixed | 9 errors, 13 warnings | 0 errors, 13 warnings |

The cause was their hardware meshes (buttons, buckles). These carry print UVs (`TEXCOORD_1`) but no `TEXCOORD_0`, and the export copied that across. glTF requires UV sets to be numbered from 0 with no gap (`MESH_PRIMITIVE_INDEXED_SEMANTIC_CONTINUITY`). The fabric's normal map and the baked print also asked for UV sets the mesh didn't have (`MESH_PRIMITIVE_TOO_FEW_TEXCOORDS`). A strict importer may refuse such a file, and a forgiving one draws it untextured.

The fix is in `garment-glb.ts`: a mesh that has print UVs and no others gets them as its first set as well. `garment-glb-validator.test.ts` has a regression test for it. The shipped models still have the gap: the glTF Validator gives `public/models/coat.glb` 5 errors of its own. The studio's loader doesn't mind, but a rebuild of those three models would remove the gap at the source.

**Accepted warning:** `MESH_PRIMITIVE_GENERATED_TANGENT_SPACE`, once for each cloth with a relief. A normal map with no tangents in the file tells the viewer to make its own tangents, and the glTF spec says viewers should use MikkTSpace to do that. Writing three's own tangents (`computeTangents`, which is not MikkTSpace) would add 16 bytes a vertex. It could also shade the relief differently from what a viewer's MikkTSpace would give, and it would change which normal-map convention the export's green-channel flip assumes. A design with no relief (a plain colour) gets no warning.

**Left as they are:** the `UNUSED_OBJECT` infos (severity 2, not warnings) on the trims tee. They mean "this UV set may be unused": a button or a topstitch dash has UVs and no texture. The cloth keeps its UVs whether or not a texture uses them, because someone re-texturing the garment in Blender or CLO needs them.

**What it can't prove:**

- That the model looks right. The validator reads the file's structure and data, not the picture.
- That CLO or Browzwear can do anything useful with it. A GLB from FLV is a posed, draped surface. It is not a simulation-ready avatar garment with pattern pieces.
- The real textures. These runs used 1×1 stand-in images, so the browser's PNG encoding of the print atlas isn't checked.

## Pattern DXF

**Validator:** ezdxf 1.4.5 (MIT), the de-facto reference open-source DXF library, run by `apps/web/scripts/validate-dxf.py`. Each file is read twice:

- by `ezdxf.recover.readfile`, the forgiving reader for damaged files. Its auditor must report no errors and **no fixes**: a fix means it had to repair something.
- by the strict `ezdxf.readfile`, then audited again with `doc.audit()`. Anything ezdxf logs as a warning while reading is listed too.

Then the script checks the AAMA/ASTM D6673 layout the export promises ([grading.md](grading.md)):

- **Header:** R12 (`AC1009`), `$INSUNITS 4` (mm) and `$MEASUREMENT 1` (metric).
- **Blocks:**
  - every BLOCK has an INSERT, and every INSERT names a block;
  - every layer that is used is in the LAYER table and is one of the AAMA layers;
  - every block's layer 1 TEXT has `Piece Name:` and `Size:`, and in a graded file the size matches the block's name;
  - exactly one layer 1 cut line per block.
- **Style text:** `Sample Size:` and `Units: METRIC`. In a graded file, `Size List:` names exactly the sizes that have blocks, each size has the same pieces, and the sample size is in the list.
- **Points and notches:** every turn point (layer 2) and curve point (layer 3) is on a vertex of the cut line, to within 0.01 mm. Every notch (layer 4) starts on the cut line.

I checked that the script catches faults by breaking a copy on purpose: wrong units, a moved turn point, a dropped INSERT and a mislabelled size each failed.

**What passes:** all 30 files pass, with 0 errors, 0 fixes and 0 warnings from either reader.

```
ezdxf 1.4.5, 30 DXF files
coat@1-graded.dxf                    R12 mm  blocks  24  inserts  24  sizes 6  points  192  notches 156  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
coat@1.dxf                           R12 mm  blocks   4  inserts   4  sizes 1  points   32  notches  26  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
crop@1-graded.dxf                    R12 mm  blocks  24  inserts  24  sizes 6  points  192  notches 156  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
crop@1.dxf                           R12 mm  blocks   4  inserts   4  sizes 1  points   32  notches  26  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
dress@1-graded.dxf                   R12 mm  blocks  24  inserts  24  sizes 6  points  204  notches 144  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
dress@1.dxf                          R12 mm  blocks   4  inserts   4  sizes 1  points   34  notches  24  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
gown@1-graded.dxf                    R12 mm  blocks  12  inserts  12  sizes 6  points  158  notches  96  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
gown@1.dxf                           R12 mm  blocks   2  inserts   2  sizes 1  points   26  notches  16  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
hoodie@1-graded.dxf                  R12 mm  blocks  36  inserts  36  sizes 6  points  264  notches 216  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
hoodie@1.dxf                         R12 mm  blocks   6  inserts   6  sizes 1  points   44  notches  36  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
mixed@1-graded.dxf                   R12 mm  blocks  36  inserts  36  sizes 6  points  264  notches 204  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
mixed@1.dxf                          R12 mm  blocks   6  inserts   6  sizes 1  points   44  notches  34  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
overall@1-graded.dxf                 R12 mm  blocks  12  inserts  12  sizes 6  points  168  notches  96  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
overall@1.dxf                        R12 mm  blocks   2  inserts   2  sizes 1  points   28  notches  16  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
slip@1-graded.dxf                    R12 mm  blocks  12  inserts  12  sizes 6  points  156  notches  96  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
slip@1.dxf                           R12 mm  blocks   2  inserts   2  sizes 1  points   26  notches  16  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
suit@1-graded.dxf                    R12 mm  blocks  36  inserts  36  sizes 6  points  300  notches 240  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
suit@1.dxf                           R12 mm  blocks   6  inserts   6  sizes 1  points   50  notches  40  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
tailored@1-graded.dxf                R12 mm  blocks  24  inserts  24  sizes 6  points  216  notches 156  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
tailored@1.dxf                       R12 mm  blocks   4  inserts   4  sizes 1  points   36  notches  26  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
tee-crew-short@7-graded.dxf          R12 mm  blocks  24  inserts  24  sizes 6  points  192  notches 156  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
tee-crew-short@7-trims-graded.dxf    R12 mm  blocks  30  inserts  30  sizes 6  points  192  notches 156  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
tee-crew-short@7-trims.dxf           R12 mm  blocks   5  inserts   5  sizes 1  points   32  notches  26  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
tee-crew-short@7.dxf                 R12 mm  blocks   4  inserts   4  sizes 1  points   32  notches  26  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
trousers@1-graded.dxf                R12 mm  blocks  12  inserts  12  sizes 6  points  108  notches  84  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
trousers@1-shorts-graded.dxf         R12 mm  blocks  12  inserts  12  sizes 6  points  108  notches  84  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
trousers@1-shorts.dxf                R12 mm  blocks   2  inserts   2  sizes 1  points   18  notches  14  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
trousers@1.dxf                       R12 mm  blocks   2  inserts   2  sizes 1  points   18  notches  14  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
vest@1-graded.dxf                    R12 mm  blocks  12  inserts  12  sizes 6  points  132  notches  96  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
vest@1.dxf                           R12 mm  blocks   2  inserts   2  sizes 1  points   22  notches  16  recover errors 0 fixes 0  audit errors 0 fixes 0  warnings 0  OK
30 of 30 passed
```

**What it can't prove:**

- That a pattern CAD system imports the file as intended. The AAMA standard leaves room, and every vendor reads it its own way: whether it reads the blocks as one style with a size range, which layer it takes for the cut line or the sew line, and whether it reads text keywords from layer 1. One public report says CLO 3D only reads R10 DXF. This file is R12, so only a real import can settle that.
- That the grading is right. ezdxf only reads the geometry. The grade rules are FLV's own draft ([grading.md](grading.md)).
- Anything about a grade-rule (.RUL) file, because FLV doesn't write one.

## Pattern SVG

**Validators:** two strict XML parsers, run by `apps/web/scripts/validate-svg.py`:

- Python's expat;
- `xmllint --noout` (libxml2 2.9.13 here, and Ubuntu's libxml2-utils in CI).

For each file the script also checks:

- the root is an SVG `svg` element;
- **1:1 printing:** `width` and `height` are in mm and equal the viewBox, which starts at `0 0`, so one user unit is one millimetre;
- no id repeats, and every `url(#…)` points at an id the file has.

**What passes:** all 30 files (15 one-size, 15 graded nests) pass.

```
expat (Python 3.14.7); /usr/bin/xmllint: using libxml version 20913; 30 SVG files
coat@1-graded.svg                    2862.27mm × 893.03mm  viewBox 0 0 2862.27 893.03  paths   29  OK
coat@1.svg                           2477.71mm × 803.32mm  viewBox 0 0 2477.71 803.32  paths    9  OK
crop@1-graded.svg                    2464.36mm × 580.28mm  viewBox 0 0 2464.36 580.28  paths   29  OK
crop@1.svg                           2091.23mm × 499.88mm  viewBox 0 0 2091.23 499.88  paths    9  OK
dress@1-graded.svg                   3358.19mm × 741mm  viewBox 0 0 3358.19 741  paths   29  OK
dress@1.svg                          2938.23mm × 660mm  viewBox 0 0 2938.23 660  paths    9  OK
gown@1-graded.svg                    2924.6mm × 1576.54mm  viewBox 0 0 2924.6 1576.54  paths   15  OK
gown@1.svg                           2745.99mm × 1487.4mm  viewBox 0 0 2745.99 1487.4  paths    5  OK
hoodie@1-graded.svg                  3292.59mm × 794.45mm  viewBox 0 0 3292.59 794.45  paths   43  OK
hoodie@1.svg                         2879.89mm × 704.94mm  viewBox 0 0 2879.89 704.94  paths   13  OK
mixed@1-graded.svg                   4346.36mm × 941mm  viewBox 0 0 4346.36 941  paths   43  OK
mixed@1.svg                          3789.88mm × 860mm  viewBox 0 0 3789.88 860  paths   13  OK
overall@1-graded.svg                 1630.56mm × 1035.27mm  viewBox 0 0 1630.56 1035.27  paths   15  OK
overall@1.svg                        1452.69mm × 946.18mm  viewBox 0 0 1452.69 946.18  paths    5  OK
slip@1-graded.svg                    1627.58mm × 1372.31mm  viewBox 0 0 1627.58 1372.31  paths   15  OK
slip@1.svg                           1448.67mm × 1283.28mm  viewBox 0 0 1448.67 1283.28  paths    5  OK
suit@1-graded.svg                    3796.41mm × 986mm  viewBox 0 0 3796.41 986  paths   43  OK
suit@1.svg                           3276.18mm × 900mm  viewBox 0 0 3276.18 900  paths   13  OK
tailored@1-graded.svg                2928.55mm × 1533.03mm  viewBox 0 0 2928.55 1533.03  paths   29  OK
tailored@1.svg                       2612.79mm × 1443.36mm  viewBox 0 0 2612.79 1443.36  paths    9  OK
tee-crew-short@7-graded.svg          2477.03mm × 834.06mm  viewBox 0 0 2477.03 834.06  paths   29  OK
tee-crew-short@7-trims-graded.svg    2698.03mm × 834.06mm  viewBox 0 0 2698.03 834.06  paths   36  OK
tee-crew-short@7-trims.svg           2280.18mm × 744.62mm  viewBox 0 0 2280.18 744.62  paths   12  OK
tee-crew-short@7.svg                 2100.18mm × 744.62mm  viewBox 0 0 2100.18 744.62  paths    9  OK
trousers@1-graded.svg                1180.43mm × 1047mm  viewBox 0 0 1180.43 1047  paths   15  OK
trousers@1-shorts-graded.svg         1180.12mm × 557mm  viewBox 0 0 1180.12 557  paths   15  OK
trousers@1-shorts.svg                1103.14mm × 480mm  viewBox 0 0 1103.14 480  paths    5  OK
trousers@1.svg                       1000.21mm × 960mm  viewBox 0 0 1000.21 960  paths    5  OK
vest@1-graded.svg                    1422.39mm × 791.88mm  viewBox 0 0 1422.39 791.88  paths   15  OK
vest@1.svg                           1182.5mm × 705.77mm  viewBox 0 0 1182.5 705.77  paths    5  OK
30 of 30 passed
```

**What it can't prove:** that a printer or plotter actually prints at 100%. Most print dialogs default to "fit to page", which a person has to turn off. It also can't prove that Illustrator or Inkscape keep the size: both read `mm` correctly, but older tools may assume 72 or 90 dpi.

## PDF spec sheet

**Validators:** `apps/web/scripts/validate-pdf.py`, using three readers:

1. **Our own structure check, in plain Python.** It checks:
   - the header;
   - the classic xref table: each in-use entry lands on its `N 0 obj`, the entry count matches the trailer's `/Size`, and `/Root` and `/Info` name objects that exist;
   - each stream's `/Length` ends at `endstream`;
   - `startxref` and `%%EOF`.
2. **qpdf's check.** This uses the `qpdf --check` command if it is installed, otherwise the same check through pikepdf 10.18.4 (MPL-2.0, which bundles libqpdf 12.4.2). pikepdf's `check_pdf_syntax` follows qpdf's own `--check` step by step. qpdf isn't installed here, and nothing was installed system-wide for this. Any warning fails the file, and so does a file qpdf had to repair to open.
3. **Poppler's `pdftotext`** (26.09.0 here, Ubuntu's poppler-utils in CI). It must read every page with nothing on stderr, and find the Specification heading.

A copy with one stream length broken on purpose fails all three readers.

**What passes:** all 16 spec sheets pass: one for each pattern, and one for a design with no pattern.

```
structure (ours); pikepdf 10.18.4 (libqpdf 12.4.2); pdftotext version 26.09.0; 16 PDF files
coat@1.pdf                              73053 bytes    25 objects  qpdf (pikepdf) 8 pages  pdftotext 8 pages  OK
crop@1.pdf                              72911 bytes    25 objects  qpdf (pikepdf) 8 pages  pdftotext 8 pages  OK
dress@1.pdf                             67624 bytes    27 objects  qpdf (pikepdf) 9 pages  pdftotext 9 pages  OK
gown@1.pdf                              51012 bytes    23 objects  qpdf (pikepdf) 7 pages  pdftotext 7 pages  OK
hoodie@1.pdf                            94613 bytes    29 objects  qpdf (pikepdf) 10 pages  pdftotext 10 pages  OK
mixed@1.pdf                             89396 bytes    27 objects  qpdf (pikepdf) 9 pages  pdftotext 9 pages  OK
no-pattern.pdf                          15610 bytes    16 objects  qpdf (pikepdf) 4 pages  pdftotext 4 pages  OK
overall@1.pdf                           49406 bytes    23 objects  qpdf (pikepdf) 7 pages  pdftotext 7 pages  OK
slip@1.pdf                              49360 bytes    23 objects  qpdf (pikepdf) 7 pages  pdftotext 7 pages  OK
suit@1.pdf                              98213 bytes    27 objects  qpdf (pikepdf) 9 pages  pdftotext 9 pages  OK
tailored@1.pdf                          74788 bytes    25 objects  qpdf (pikepdf) 8 pages  pdftotext 8 pages  OK
tee-crew-short@7-trims.pdf              81570 bytes    27 objects  qpdf (pikepdf) 9 pages  pdftotext 9 pages  OK
tee-crew-short@7.pdf                    73011 bytes    25 objects  qpdf (pikepdf) 8 pages  pdftotext 8 pages  OK
trousers@1-shorts.pdf                   44121 bytes    23 objects  qpdf (pikepdf) 7 pages  pdftotext 7 pages  OK
trousers@1.pdf                          44045 bytes    23 objects  qpdf (pikepdf) 7 pages  pdftotext 7 pages  OK
vest@1.pdf                              48461 bytes    23 objects  qpdf (pikepdf) 7 pages  pdftotext 7 pages  OK
16 of 16 passed
```

**What it can't prove:**

- That the sheet reads well, or that its numbers are right. [sampling-draft.md](sampling-draft.md) and its tests cover that.
- PDF/A or PDF/X conformance. The file is plain PDF 1.4, with fonts that aren't embedded and are named only as the standard Helvetica (`pdf-writer.ts`). A print shop that requires PDF/X would need to convert it.
- That the pattern pages print at their stated scale. As with the SVG, that depends on the print dialog.

## U3M (fabric import)

FLV only reads U3M (`lib/fabric-import/u3m.ts`). It never writes one, so the check is on the reading side.

**Validator:** the official U3M 1.1 JSON schema from [vizoogmbh/u3m](https://github.com/vizoogmbh/u3m) (BSD-3-Clause, Vizoo GmbH). It is vendored unmodified at `src/lib/fabric-import/u3m-schema/u3m_schema-1.1.json`, with its licence and source commit beside it in `LICENSE`. The test runs it with Ajv 8.20.0 (MIT, a devDependency), using a small RFC 3339 check for the one `date-time` format the schema uses.

**Found and fixed:** the test fabric the importer's tests are built from (`u3m-fixtures.ts`) **was not valid U3M 1.1**. Its face lacked 16 properties the schema requires (`alpha`, `ior`, `clearcoat_*`, `specular_*`, `subsurface_*`, `transmission`, `displacement`, `anisotropy_*`, `sheen_tint` and `preview`). So the importer had only been tested on files no conforming tool would write. The fixture now has all of them, at the schema's defaults. The importer reads none of them, so no importer test changed.

**What passes:** `u3m-schema.test.ts` checks four things:

- the test fabric and four variants of it are valid U3M 1.1: colour map only, no maps, no physics, and another name;
- the schema really does refuse a bad file: a 1.0 marker, an empty name, or an id that isn't a UUID;
- **round trip:** a schema-valid fabric, zipped as a `.u3ma`, reads back through `parseU3m` with the same name, map paths, repeat size in mm, weight, thickness and sheen it was written with.

**What it can't prove:** that FLV reads what CLO, Browzwear or Vizoo's own tools actually export. Those files have their own habits, such as TIFF maps, encrypted vendor physics and 1.0 files. Only a real exported file can test that. The importer's own tests cover the cases we know about.

## Still needs a manual import (CLO 3D, Browzwear, Valentina)

Someone with a licence needs to do this once before funding: the founder, Max, or a partner studio. Use the files from the studio's own Download panel. Each step below is one thing to check and note down.

**Graded DXF.** Use "Pattern (DXF)" with all sizes, from a hoodie (it has the most pieces) and from the trims tee.

1. Import it as AAMA/ASTM DXF in millimetres (CLO: File › Import › DXF (AAMA/ASTM); Browzwear: Import › DXF-AAMA).
2. **Sizes:** do the sizes come in as one style with a size range XS to XXL and the sample size M? Or do they come in as 30 separate pieces?
3. **Scale:** measure one piece's width and compare it with the spec sheet's "Pattern pieces" row. It should agree to within 1 mm.
4. **Cut line and sew line:** is layer 1 read as the cut line and layer 14 as the sew line, with a 10 mm seam allowance between them?
5. **Notches:** are notches (layer 4) at each seam's ends, 5 mm deep?
6. **Grain:** is there a grain line (layer 7) on every piece, pointing along the length?
7. **Turn and curve points:** are corners sharp and curves smooth, or is every vertex a corner?
8. **Trims:** does the pocket placement (layer 8) show on the front, and the button drill holes (layer 13)?
9. **Text:** do the `Piece Name:`, `Size:`, `Quantity:` and `Material:` notes show? Do the seam-length notes (layer 15) show?
10. **Seam lengths:** in CLO's segment tool, does each seam's length match the "Seam X: … mm" note within 1 mm in M, XS and XXL? In CLO, sew the side seams and check that their lengths agree.
11. **If the import fails:** try again after saving the file as R10 or R13/R14 in a DXF editor, and note which version worked. One public report says CLO 3D only reads R10.

**One-size DXF and SVG.**

12. The one-size DXF should come in like the M size above.
13. Print the SVG at 100% (not "fit") and check its 100 mm scale against a ruler.

**GLB.**

14. Import "3D model (GLB)" from a printed design with a fabric relief: CLO's File › Import › OBJ/GLB/FBX, or Browzwear's Import 3D object.
15. Check the scale is in metres, the garment stands upright, and the print and fabric relief show.
16. Expect a static, posed surface, not a simulatable garment. Note whether either tool can use it at all, as a reference avatar or a prop.

**U3M.**

17. In CLO or Browzwear, export any fabric as U3M (`.u3ma`).
18. Import it into FLV's studio and check that the colour, relief, repeat size, weight and drape look right.
19. Also note which of the importer's notes it shows. This is the real-file test the schema check can't do.

**Valentina** is free and open-source pattern software (GPL), so it is the one tool here that costs nothing.

- FLV's DXF puts its keyword notes where Gerber's and Valentina's own AAMA writers put them, on layer 1.
- Whether Valentina (or its fork Seamly2D) can *import* an AAMA DXF as editable pieces, rather than only write one, is not confirmed here. Public reports describe its AAMA export as unreliable in other CAD tools, and we found no clear statement that it imports AAMA DXF.
- It **can't be installed headless here**. It isn't in Homebrew (`brew info --cask valentina`: "No Cask with this name exists"). It is a GUI download (Qt) from the project's site, and no GUI app was installed for this.
- Anyone can still try the graded DXF in it at no cost: open or import it, and note which of the checks above it supports.

Record the results in `docs/evidence/`, one note per tool and version, with a screenshot of the imported size range.
