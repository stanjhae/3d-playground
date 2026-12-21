import { describeGarmentPrint } from './garment-print'

// The shorts suit @2 (client, 19 Dec): jacket, top and shorts printed all round, lapels too.
// The jacket's plain lining shows at the neck and cuffs. @2 reads (local and CI alike, both SwiftShader):
// front 3.4% (lining 1.8%, stripe edges 1.3%, outline 0.4%), three-quarter 3.8%, back and sides 0.4–0.5% (under the 1.5% default).
// @1, unprinted under the arms and at the sides, reads 9.7%, 8.8%, 10.9% and 9.8–12.7%.
describeGarmentPrint({ id: 'suit', name: 'Shorts suit', bare: { front: 0.05, threeQuarter: 0.05 } })
