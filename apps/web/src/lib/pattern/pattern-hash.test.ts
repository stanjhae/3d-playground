import { describe, expect, test, vi } from 'vitest'

import { bodyKeyOf } from '../avatar-body-key'
import { avatarMeasurementsFor } from '../avatars'
import { fetchStoredMesh } from './mesh-sync'
import { hashPattern, hashWornPattern } from './pattern-hash'
import { patternTemplateFor } from './templates'

const asked = vi.hoisted((): string[] => [])
vi.mock('../flp-api/client.ts', () => ({
  call: async ({ path }: { path: string }) => {
    asked.push(path)
    return { ok: false }
  },
}))

const { pattern } = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!
const bodyOf = (avatarId: string) => bodyKeyOf({ measurements: avatarMeasurementsFor({ avatarId })! })

describe('the key a drape is stored under', () => {
  /**
   * Meshes already in the database, older studios and the publish check all
   * look a pattern up by this hash. If it changes, every saved Pattern design
   * loses its stored drape: don't update the value, find out why.
   */
  test("a pattern's own key is what it has always been", async () => {
    expect(await hashPattern({ pattern })).toBe('sha256:fa01168b1c45f4286320abb7a069f9f0ff08ea549655b70416b575391266ac98')
  })

  test('each figure has its own, none of them the pattern’s, in the same form', async () => {
    const keys = await Promise.all([
      hashPattern({ pattern }),
      ...['atelier-long', 'atelier-house', 'atelier-broad'].map((id) => hashWornPattern({ pattern, body: bodyOf(id) })),
    ])
    expect(new Set(keys).size).toBe(4)
    for (const key of keys) expect(key).toMatch(/^sha256:[0-9a-f]{64}$/)
  })

  test('the same figure and pattern always give the same key, and an edit another', async () => {
    const body = bodyOf('atelier-long')
    expect(await hashWornPattern({ pattern: structuredClone(pattern), body })).toBe(await hashWornPattern({ pattern, body }))
    const edited = structuredClone(pattern)
    edited.pieces[0]!.id = `${edited.pieces[0]!.id}x`
    expect(await hashWornPattern({ pattern: edited, body })).not.toBe(await hashWornPattern({ pattern, body }))
  })

  test('the studio asks for the standard drape by the pattern alone, and a figure’s by both', async () => {
    asked.length = 0
    const body = bodyOf('atelier-broad')
    await fetchStoredMesh({ pattern, solverVersion: 1, engineVersion: 4 })
    await fetchStoredMesh({ pattern, body, solverVersion: 1, engineVersion: 4 })
    expect(asked[0]).toContain(await hashPattern({ pattern }))
    expect(asked[1]).toContain(await hashWornPattern({ pattern, body }))
  })
})
