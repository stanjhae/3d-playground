import { describe, expect, test } from 'vitest'

/**
 * The build leaves the meshopt decoder out of drei's `useGLTF`
 * (`noMeshoptDecoder` in vite.config.ts), so no model the app ships may be
 * meshopt compressed: one that was would fail to load. Draco is the house
 * format. A model that needs meshopt means taking that plugin out.
 */

// Only the keys are used: the paths of every shipped GLB, avatars included.
const MODELS = Object.keys(import.meta.glob('../../public/models/**/*.glb'))

async function readFile({ path }: { path: string }) {
  const { readFileSync } = (await import(
    // @ts-expect-error Node built-in; tests run in Vitest, not the browser bundle
    'node:fs'
  )) as { readFileSync: (filePath: URL) => Uint8Array }
  return readFileSync(new URL(path, import.meta.url))
}

/** The glTF JSON of a GLB: the first chunk after the 12-byte header. */
function glbJson({ bytes }: { bytes: Uint8Array }): { extensionsUsed?: string[] } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const length = view.getUint32(12, true)

  if (view.getUint32(16, true) !== 0x4e4f534a) {
    throw new Error('the first chunk is not JSON')
  }

  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length)))
}

describe('shipped glTF models', () => {
  test('there are models to check', () => {
    expect(MODELS.length).toBeGreaterThan(10)
  })

  test.each(MODELS)('%s is not meshopt compressed', async (path) => {
    const used = glbJson({ bytes: await readFile({ path }) }).extensionsUsed ?? []

    expect(used.filter((extension) => /meshopt/i.test(extension))).toEqual([])
  })
})
