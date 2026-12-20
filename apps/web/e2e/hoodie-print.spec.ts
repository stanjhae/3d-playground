import { describeGarmentPrint } from './garment-print'

// The hoodie @2 (client, 19 Dec): printed all round, the hood, neckband, cuffs and hem band with it.
// Its hood's lining stays plain, and shows from the front.
describeGarmentPrint({ id: 'hoodie', name: 'Hoodie', bare: { front: 0.12, threeQuarter: 0.12, left: 0.04, right: 0.04 } })
