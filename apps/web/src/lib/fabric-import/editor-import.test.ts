// Measures the procedural tee (@3); must load before the store.
import '../testing/procedural-tee'
import { beforeEach, describe, expect, test } from 'vitest'

import { type CanonicalDocument, createEmptyCanonicalDocument } from '../canonical-document'
import { getCanonicalDocument, useEditorStore } from '../editor-store'
import type { CanonicalCustomFabric } from './custom-fabric'

/** The studio's own paths with an imported fabric on the garment. */

const cloud = { designId: 'd', headSeq: 1, title: 'Test', visibility: 'private' } as never

const DENIM: CanonicalCustomFabric = {
  name: 'Indigo Twill 12oz',
  maps: { color: { assetId: 'asset_fabriccolor01' } },
  repeatMm: [120, 80],
  drape: 'denim',
  tone: '#3a5f8c',
}

function open(document: CanonicalDocument = createEmptyCanonicalDocument()) {
  useEditorStore.getState().reset()
  useEditorStore.getState().loadCanonical({ document, cloud })
}

describe('the studio with an imported fabric', () => {
  beforeEach(() => {
    open()
    expect(useEditorStore.getState().applyCustomFabric({ imported: { customFabric: DENIM, fabric: 'denim' }, sources: { asset_fabriccolor01: 'blob:color' } })).toBe(true)
  })

  test('a pattern, then its colours, size and turn, keep the import on the garment', () => {
    const store = useEditorStore.getState()

    for (const patternId of ['stripe', 'check', 'dots', 'solid', 'stripe'] as const) {
      store.setBasePattern({ patternId })
      expect(getCanonicalDocument()?.base).toMatchObject({ fabric: 'denim', customFabric: DENIM })
    }

    for (const style of [{ colors: ['#202020', '#ff0000'] as [string, string] }, { period: 0.12 }, { angle: 1 }]) {
      store.setBaseStyle(style)
      expect(getCanonicalDocument()?.base).toMatchObject({ kind: 'stripes', fabric: 'denim', customFabric: DENIM, ...('period' in style ? { period: 0.12 } : {}) })
    }

    expect(useEditorStore.getState().baseCustomFabric).toEqual(DENIM)
  })

  // Review nit: the swatch of the last import followed the person to the next design.
  test('opening another design forgets the last import’s swatch', () => {
    expect(useEditorStore.getState().recentImport).not.toBeNull()

    // Straight from one design to the next, as My Studio opens one.
    useEditorStore.getState().loadCanonical({ document: createEmptyCanonicalDocument(), cloud })

    expect(useEditorStore.getState().recentImport).toBeNull()
    expect(useEditorStore.getState().baseCustomFabric).toBeNull()
  })
})
