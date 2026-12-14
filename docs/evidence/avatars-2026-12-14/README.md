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
- `joints-before-after.jpg`: the armpits (female front; male front, three-quarter, back) and ankles (side and back), before above after. `edges-before-after.jpg`: the trousers' waistband and the tee's and vest's hems at 2.5× (`AVATAR_SCALE=5`), each before above after.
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

| Area | Fixed? | What changed, or why it is left | Picture |
| --- | --- | --- | --- |
| Chest and torso depth from the side | **Fixed** | Full depth (`STYLED_FIGURE_DEPTH` 1): chest, back and seat read in profile. | side-before-after, bare-side-before-after |
| Standing line (plumb) | **Fixed** | Each ankle under its hip (it stood 2.4 cm ahead of it, so the figure leaned back): ear, shoulder, hip, ankle on one line, the red line in `bare-plumb`. | bare-side-before-after, before/after bare-plumb |
| Knees | **Fixed** | Eased 0.09 rad off locked, the knee 2.1 cm forward of the plumb line: flexed, not swayed back. The calf's curve below the knee is the model's. | after/bare-knees, bare-plumb |
| Shoulders, shoulder to arm | **Fixed** | `easeShoulders`: the shoulder rounds into the arm, no corner, no dip. | bare-side-before-after (male front, back) |
| Front of the armpit | **Softened** | `easeArmpits` (4 passes over the armpit's four-bone hand-over): the crease is softer, the female's bandeau notch smaller. A small fold stays where the inner arm meets the chest: 12 passes over a wider region made a notch instead. | joints-before-after (top rows) |
| Male upper arm from the side | **Left: the model's** | 12.5 cm deep a quarter of the way down, 10.6 cm halfway, against a 26.3 cm torso; 10.9 cm halfway without the shoulder easing, so the easing hasn't widened it. | after/bare-arms |
| Line low on the male back | **Explained: a shadow** | The arm's cast shadow where the key light only grazes the back: it goes with shadows off. No split vertex or hard normal in either mesh (checked: 0). In the app, with trousers, the dent there is the skin tucked under the trousers' waistband (next rows). | back-line-shadow, back-in-trousers |
| Elbows | **Fixed** | Bent 0.06 rad forward (0.1 brought the tall female's hand over the tee's hem in 3/4: 1.05% skin on cloth, over the e2e's 1%; 0.84% now); straight in a long sleeve (coat, tailored, mixed, hoodie). | after/bare-arms |
| Ankles | **Fixed (Achilles); left (ankle bones)** | `shapeAnkles`: the lower leg is taken in behind (up to 30%) and at the sides (10%) above the heel, so the heel stands out under a slimmer ankle. The ankle bones would be one or two vertices of an 8–16-vertex ring: a facet, not a bump. | joints-before-after (bottom rows) |
| Feet | **Fixed** | Flat on the floor, toes out 0.1 rad. | after/bare-feet |
| Neck/head, wrists/hands, waist, hips, crotch | Unchanged or fixed with depth | Nothing read wrong. | after/bare-upper, bare-hips |
| Hems of the vest and tee | **Fixed** | The white notches were hip and thigh triangles crossing the hem, dropped whole for a corner poking through the cloth (83 on the female in the vest). Kept now, as a sleeve's (`hemTriangle`). | edges-before-after |
| Trousers' waistband | **Fixed (jagged edge); left (narrow band)** | The jagged skin edge was 66 such triangles crossing the waistband upward: kept now. A narrow even dark band stays: the trousers' waist stands off the figure. | edges-before-after (top rows) |
| Other garments' edges (15 Dec) | **Checked; one fixed** | The same hem rule at first kept thigh triangles poking 2–3.5 cm out through the suit's shorts: a dark mark on the back of the female's thigh (`garments/suit-thigh-through-shorts.jpg`). Now a triangle on the hips is kept only when what pokes lies under the cloth (0 mm out: every one on the tee, vest, trousers and the 10 others); the suit's and the dress's deeper ones go, as before. The hoodie's white notches below its hem went with the vest's. | garments/*-before-after.jpg |
| Trousers from the side | **Left: the garment's** | A flat tube from the side in Ghost view too, so it is the trousers' model, not the figure: for separate handling. The figure's hips poke up to 6.7 cm through it. | trousers-side-garment |

Every worn garment (13) was captured on both figures from four views with the
old and new posing on 14 Dec; on 15 Dec the tee, trousers, dress, slip, gown
and vest again (`after/`), and the tee, trousers and vest at 2.5× for the
edges (`edges-before-after.jpg`: before is this branch before the hem rule,
after is with it). `garments/` has the other seven (mixed, coat, suit,
hoodie, overall, tailored, crop) and the dress, base commit above this
branch on the merged head, both figures, four views (the base capture has
no male 3/4 of the crop).

The bare `before/` and `after/` pictures (15 Dec) are both from the lab with
the studio's shadow bias (`lab.html`, as `StudioStage.tsx`), the before ones
with the base commit's `styled-figure.ts` and `avatar-geometry.ts` swapped in.
`bare-pits`, `bare-ankles` and `bare-plumb` are the joint close-ups and the
plumb line (`capture-lab.mjs`).
