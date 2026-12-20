# Edit sketch rework: before and after (19 Dec 2026)

The sketch editor (`VITE_FLP_SKETCH`), opened from My Studio, at 392 px (touch, 2x) and on a 1366 × 768 desktop.
`before/` is master at `4dc068c8`; `after/` is this branch. Same steps in both: open, choose Draw (after only),
put the Boxy tee example on, pull the hem's corner in 20 cm.

| Step | Before | After |
| --- | --- | --- |
| Open | `before/392-1-open.png`, `before/desktop-1-open.png`: the canvas is live at once, "Draw digitally" is open under it | `after/392-1-open.png`, `after/desktop-1-open.png`: methods first as buttons; the drawing waits for a choice |
| Draw chosen | (no such step) | `after/392-2-draw-chosen.png`, `after/desktop-2-draw-chosen.png`: one sentence and the stroke loop |
| Example on | `before/392-3-example-on.png`, `before/desktop-3-example-on.png`: still "Draw digitally" while touches move points | `after/392-3-example-on.png`, `after/desktop-3-example-on.png`: Points highlighted |
| Hem too narrow | `before/392-5-refusal.png`, `before/desktop-5-refusal.png` | `after/392-5-refusal.png`, `after/desktop-5-refusal.png` |

From the e2e run (`e2e/sketch-editor.spec.ts`, `SKETCH_SHOTS`), at 412 px (`chromium-touch`, Pixel 7) and 1280 px (`chromium`):
`after/edit-sketch-choose-first-*`, `after/edit-sketch-draw-chosen-*`, `after/edit-sketch-after-stroke-*` (highlight moved to
Points, said once), `after/edit-sketch-long-tee-*` (hem 20 cm lower, still "A top with sleeves", no new design) and
`after/edit-sketch-late-edit-guard-*` (a skirt over a printed T-shirt asks before leaving).

## In the step bar (19 Dec, later)

"Edit sketch" in the step bar is the editor itself (`SketchStepPanel`, `layout="panel"`), no dialog. Signed in, at 392 px
(touch) and 1280 px, from the two step tests in `e2e/sketch-editor.spec.ts`:

| `after/edit-sketch-step-…` | Shows |
| --- | --- |
| `open-392`, `open-1280` | the methods on screen at once; the tee's own outline, so Points is highlighted |
| `after-stroke-392`, `after-stroke-1280` | a stroke on Draw has become points, and Points is highlighted |
| `guard-392`, `guard-1280` | a skirt drawn over a printed tee asks before leaving |
| `made-392`, `made-1280` | a new tee re-cut in place and saved as a design; the step stays open |
