import { describeGarmentPrint } from './garment-print'

// The shorts suit @2 (client, 19 Dec): jacket, top and shorts printed all round, lapels too.
// The jacket hangs open, so its plain lining shows there.
describeGarmentPrint({ id: 'suit', name: 'Shorts suit', bare: { front: 0.08, back: 0.06, left: 0.06, right: 0.06, threeQuarter: 0.1 } })
