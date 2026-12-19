import { describe, expect, test } from 'vitest'

import { SURFACE_CHOICES } from '../../lib/fabric-detail'
import { BASE_FABRIC_IDS } from '../../lib/fabrics'
import { type ClothSwatchId, clothSwatchSrc } from './ClothSwatch'

const IDS: ClothSwatchId[] = [...BASE_FABRIC_IDS, ...SURFACE_CHOICES.flatMap((id) => (id === 'preset' ? [] : [`surface-${id}` as const]))]

// The built-in, as the app's own types don't include Node's.
const { existsSync } = (await import(/* @vite-ignore */ 'node:fs' as string)) as { existsSync: (path: URL) => boolean }

describe('the choosers’ swatches', () => {
  // A new fabric or surface needs its picture: `pnpm cloth-swatches`.
  test.each(IDS)('%s has its baked picture', (id) => {
    expect(existsSync(new URL(`../../../public${clothSwatchSrc({ id })}`, import.meta.url))).toBe(true)
  })
})
