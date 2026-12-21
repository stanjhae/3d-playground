import { describeGarmentPrint } from './garment-print'

// The hoodie @2 (client, 19 Dec): printed all round, the hood, neckband, cuffs and hem band with it.
// Its hood's lining stays plain, and shows from the front. @2 reads (local and CI alike, both SwiftShader):
// front 3.5% (the hood's lining 1.5%, stripe edges 1.3%, outline 0.7%), three-quarter 3.5%, sides 1.1–1.3%, back 0.9%.
// @1, unprinted under the arms and in the hood, reads 24.1%, 21.9%, 12.2–13.7% and 16.0%.
describeGarmentPrint({ id: 'hoodie', name: 'Hoodie', bare: { front: 0.05, threeQuarter: 0.05, left: 0.03, right: 0.03 } })
