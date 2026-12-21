import { describeGarmentPrint } from './garment-print'

// The T-shirt @8 (client, 21 Dec: a pattern on the sleeves didn't match the body): @7's model and print,
// its sleeves' print phased from the body. Saved designs stay on @7 (`tee-real-v7.glb`) until moved.
// The offer is the tee's own ("our earlier 3D T-shirt", "Use the new 3D T-shirt").
// Bare cloth: the rib collar and the inside of the neck stay plain, as on every tee. @8 reads (local SwiftShader)
// front 4.7% and 4.2% (desktop, phone), three-quarter 4.5% and 3.6%, back and sides 0.7–1.2%; @7's print UVs are the same.
// Blend at the sleeve seam (share of the blend, body to sleeve, 4 px either side), top to bottom: @8 0.009–0.012,
// @7 0.019–0.067. Left to right a sleeve meets the body's across only at the top of the shoulder (its rows run
// round the arm, as on the zip jacket and the others): render `right` reads 0.18 on both, render `left` 0.02.
describeGarmentPrint({
  id: 'tee-crew-short',
  name: '3D T-shirt',
  versions: { before: 7, after: 8 },
  models: { before: '/models/tee-real-v7.glb', after: '/models/tee-real-v8.glb' },
  bare: { front: 0.06, threeQuarter: 0.06 },
  gradients: { most: 0.08 },
})
