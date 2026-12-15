# Rough edges in 3D, 15 Dec 2026

Captured from a dev server (`VITE_FLP_TRIMS=true`), the ready-made Trousers with a set of belt loops tapped onto the front. Each sheet has one row per view (front, side, back, 3/4), **before on the left, after on the right**, cropped to the waist.

- `belt-loops-tall.jpg`: the male figure.
- `belt-loops-tall-female.jpg`: the female figure.
- `belt-loops-ghost.jpg`: the garment alone (Ghost).

Before, each loop's top row stood above the waistband, folded over its edge (seen from the back as tabs over the rim). After, every loop starts under the edge: 8.5–9 mm under it, measured in `garment-mesh.test.ts`. The before shots were taken with `surface-map.ts`, `garment-trims.ts` and `GarmentTrims.tsx` as on `master` (c7eb1006); the camera frames the garment by its outline, so the loops sticking up change the framing slightly.

- `handles-graphic-front.jpg`: a graphic on the tee, front view. Round corner handles and square side handles, each a 44 px target.
- `handles-graphic-studio-threequarter.jpg`: the same at 3/4, in the studio. The image is small on screen, so only the side with room for a 44 px target clear of the corners shows a side handle.
