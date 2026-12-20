import { describeGarmentPrint } from './garment-print'

// The shirt and skirt @2 (client, 19 Dec): printed all round, the skirt running on from the shirt.
// The shirt is open at the neck and the skirt wraps over, so their plain inside shows there: 6% of the front on CI, 12% on @1.
describeGarmentPrint({ id: 'mixed', name: 'Shirt & skirt', bare: { front: 0.08, back: 0.04, left: 0.06, right: 0.06, threeQuarter: 0.08 } })
