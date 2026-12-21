import { describeGarmentPrint } from './garment-print'

// The trouser suit @2 (client, 19 Dec): jacket, waistcoat and trousers printed all round, lapels too.
// Its plain lining shows at the neck and the cuffs.
describeGarmentPrint({ id: 'tailored', name: 'Trouser suit', bare: { front: 0.05, back: 0.04, left: 0.04, right: 0.04, threeQuarter: 0.06 } })
