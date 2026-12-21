import { describeGarmentPrint } from './garment-print'

// The shirt and skirt @2 (client, 19 Dec): printed all round, the skirt running on from the shirt.
// The shirt is open at the neck, so its plain inside shows there. @2 reads (local and CI alike, both SwiftShader):
// front 6.0% (the neck 3.2%, buttons and stripe edges 2.3%, outline 0.6%), three-quarter 5.7%, back and sides 1.0–1.2%.
// @1, unprinted under the arms, reads 14.2%, 14.6%, 11.0% and 10.9–13.4%.
describeGarmentPrint({ id: 'mixed', name: 'Shirt & skirt', bare: { front: 0.07, back: 0.03, left: 0.03, right: 0.03, threeQuarter: 0.07 } })
