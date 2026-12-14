# Avatar joints and body shape audit, 14 Dec 2026 (plan item 6.4)

The client sent a side-view photo of the studio figure and asked for better
joints and body shape. This audits every joint and body area on both styled
figures (`public/models/avatars/{female,male}.glb`, posed by
`poseStyledFigure` in `apps/web/src/lib/styled-figure.ts`), judged as a
fashion client would see them.

## How the pictures were made

- `before/bare-*.jpg`, `after/bare-*.jpg`: both figures bare (in the base
  layer they always wear), posed as the studio poses them, from the front,
  three-quarter, side and back, under the studio's lights. Whole figure, then
  close up: `upper` (neck, shoulders, chest), `arms` (elbows, wrists, waist),
  `hips` (hips, crotch, thigh join), `knees`, `feet` (ankles, feet).
  `node apps/web/scripts/avatars/capture-lab.mjs <dev server> <dir>`, which
  shoots `apps/web/scripts/avatars/lab.html`.
- `before/<garment>-<figure>-<view>.jpg` (same in `after/`): the figure
  wearing the tee (real tee), the trousers, the dress, the slip and the gown
  on the Publish step, in the app,
  from the front, three-quarter, side (the orbit turned a quarter round from
  the front: no preset looks square from the side) and back.
  `node apps/web/scripts/avatars/capture-stills.mjs <dev server> <dir> tee,trousers,dress,slip,gown atelier-tall-female,atelier-tall front,threeQuarter,side,back`.
- `before/sheet-*.jpg`, `after/sheet-*.jpg`: the same, laid out four views a
  row, female above male (`apps/web/scripts/avatars/contact-sheet.mjs`).
- `side-before-after.jpg`: the side view of the tee, trousers, dress and gown,
  before above after, female then male. `bare-side-before-after.jpg`: bare,
  side views and the male shoulders front and back.
- `after/*-ghost.jpg`, `after/sheet-ghost.jpg`: the Ghost view.
- PNG captures were saved as JPEG (760 px) to keep the folder small.

## Checklist (before)

| Area | What looks wrong | Seen in |
| --- | --- | --- |
| Neck and head join | Reads fine from the front and side. The male neck is long and narrow under a strong jaw, the female's head sits a little forward of the shoulders. No crease or gap. | bare-upper, bare-whole |
| Shoulders, shoulder to arm | **Male: the top of each shoulder comes to a corner** where the slope from the neck meets the deltoid, with a dip under it: from the front and back the outline is a coat hanger, not a shoulder. The female's is milder (a small point on top). Cause: the whole arm turns about 70° down from the T-pose at the one joint, so the skin over the joint folds there. | bare-upper (front, back), bare-whole, dress-tall-back |
| Elbows | Dead straight: upper arm and forearm one tube from shoulder to wrist; no hint of an elbow from the side. | bare-arms (side), bare-whole |
| Wrists and hands | Hands hang relaxed (curled fingers); the wrist is straight on from the forearm, acceptable. | bare-arms, bare-hips (side) |
| Chest and torso depth from the side | **Board, not a body.** The figure is drawn 14% shallower front to back than it was modelled (`STYLED_FIGURE_DEPTH = 0.86`): chest, back, belly and seat all flattened; from the side the torso is a slab and the seat hardly shows. The most visible problem and the one in the client's photo. | bare-whole (side), side-before-after (top row), trousers-tall-female-side |
| Waist | Waist shaping reads from the front (female more so); from the side, flattened with the rest. | bare-arms |
| Hips | Fine from the front; from the side the seat is flattened by the depth scale. | bare-hips (side) |
| Crotch and thigh join | Clean in the base layer, no crease or gap. | bare-hips (front, back) |
| Knees | Locked straight: thigh and calf in one line, which reads stiff from the side (the mesh has kneecaps; the pose doesn't use them). | bare-knees (side) |
| Ankles and feet | The leg is turned at the hip only, to stand the feet where the trouser legs fall, so each foot turns with it: the toes tipped up about 4–5° and a little onto the outer edge, rather than standing flat. Ankle runs straight into the foot (no ankle bone or heel shaping in the model). | bare-feet (front, back) |
| Under garments | Trousers: the skin sunk under the waistband folds into a jagged edge just above it, from the back three-quarter. Otherwise no skin through cloth on the tee, trousers, dress or slip. | trousers-tall-female (back), before/sheet-trousers |

## Checklist (after)

| Area | Fixed? | What changed |
| --- | --- | --- |
| Neck and head join | Left | Nothing reads wrong enough to change; the male's long neck and pointed ears are the model's own shape. |
| Shoulders, shoulder to arm | **Fixed** | The skin's hand-over from collarbone to upper arm is spread over the shoulder cap (`easeShoulders`): the shoulder rounds into the arm, no corner, no dip (bare-upper, front and back). A slight crease remains at the front of the armpit. |
| Elbows | **Fixed** | Bent 0.06 rad forward (0.1 brought the tall female's hand over the tee's hem in 3/4: 1.05% skin on cloth, over the e2e's 1%; 0.84% now); straight in a long sleeve (coat, tailored, mixed, hoodie), where the arm is measured into the sleeve. |
| Wrists and hands | Unchanged | Already relaxed. Hands in the mixed outfit's long cuffs still go whole as before. |
| Chest and torso depth from the side | **Fixed** | Full depth (`STYLED_FIGURE_DEPTH` 1): chest, back and seat read in profile. |
| Waist | Fixed with depth | Shape in profile restored. |
| Hips | Fixed with depth | The seat shows from the side. |
| Crotch and thigh join | Unchanged | Was clean. |
| Knees | **Fixed** | Eased 0.09 rad off locked, the ankle kept where every trouser leg falls. |
| Ankles and feet | **Fixed (feet); left (ankle shape)** | Feet set flat on the floor as at rest, toes turned out 0.1 rad. The ankle's bone and heel shape would need the model re-sculpted (no new model files): left. |
| Under garments | **Fixed (gown toes); left (pre-existing)** | Flat feet put the toes through the gown's front; a foot mostly under a hem now goes whole. Left as they were: the trousers' jagged waistband edge and small white notches under the vest's and tee's hems (both in `before/` too). |

Every worn garment (13: tee, gown, slip, mixed, coat, suit, hoodie, overall,
tailored, vest, crop, dress, trousers) was captured on both figures from the
front, three-quarter, side and back with the old and the new posing, and
compared side by side: no skin shows through any garment that didn't before.
Only the five garments above are kept here.
