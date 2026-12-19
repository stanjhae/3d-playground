import { describe, expect, test } from 'vitest'

import { handleHealthRequest } from './health'

describe('GET /api/health', () => {
  test('reports each admin-visible flag as on or off, and no other env value', async () => {
    const response = await handleHealthRequest({
      request: new Request('http://localhost/api/health'),
      env: { VITE_AI_ASSIST: 'true', FLP_AI_ASSIST: 'yes', ANTHROPIC_API_KEY: 'sk-secret' },
    })
    const body = await response.json()

    expect(body.flags).toMatchObject({ VITE_AI_ASSIST: true, FLP_AI_ASSIST: false })
    expect(Object.values(body.flags).every((value) => typeof value === 'boolean')).toBe(true)
    expect(JSON.stringify(body)).not.toContain('sk-secret')
  })

  test('reads each flag the way the code that uses it does', async () => {
    const flagsFor = async (env: Record<string, string>) =>
      (await (await handleHealthRequest({ request: new Request('http://localhost/api/health'), env })).json()).flags

    const unset = await flagsFor({})
    expect(unset).toMatchObject({ VITE_FLP_REQUIRE_AUTH: true, VITE_FABRIC_IMPORT: false, VITE_FLP_TRIMS: false, VITE_FLP_SHOOT: false, FLP_REQUEST_LIMITS: false })

    const set = await flagsFor({ VITE_FLP_REQUIRE_AUTH: 'false', VITE_FABRIC_IMPORT: 'true', VITE_FLP_TRIMS: 'true', VITE_FLP_SHOOT: 'true', VERCEL_ENV: 'production' })
    expect(set).toMatchObject({ VITE_FLP_REQUIRE_AUTH: false, VITE_FABRIC_IMPORT: true, VITE_FLP_TRIMS: true, VITE_FLP_SHOOT: true, FLP_REQUEST_LIMITS: true })
  })

  test('lists the Live Demo and the strain map, off unless set (17 Dec)', async () => {
    const flagsFor = async (env: Record<string, string>) =>
      (await (await handleHealthRequest({ request: new Request('http://localhost/api/health'), env })).json()).flags

    expect(await flagsFor({})).toMatchObject({ VITE_FLP_LANDING_DEMO: false, VITE_FLP_STRAIN_MAP: false })
    expect(await flagsFor({ VITE_FLP_LANDING_DEMO: 'true', VITE_FLP_STRAIN_MAP: 'true' })).toMatchObject({ VITE_FLP_LANDING_DEMO: true, VITE_FLP_STRAIN_MAP: true })
  })
})
