import Ajv from 'ajv'
import { describe, expect, test } from 'vitest'

import { u3mJson, u3maArchive } from './u3m-fixtures'
import { parseU3m } from './u3m'

/**
 * FLV reads U3M (Vizoo's open fabric format) and never writes it, so the
 * check is on the reading side: the fabrics the importer's tests are built
 * from must be what the official U3M 1.1 JSON schema (vendored, BSD-3,
 * `u3m-schema/`) allows, or the importer is only proven on files no tool
 * would write. And a schema-valid fabric, zipped as a .u3ma, reads back
 * with the values it was written with. docs/format-validation.md.
 */

async function schema() {
  const { readFileSync } = (await import(
    // @ts-expect-error Node built-in; tests run in Vitest, not the browser bundle
    'node:fs'
  )) as { readFileSync: (path: URL, encoding: 'utf8') => string }
  return JSON.parse(readFileSync(new URL('./u3m-schema/u3m_schema-1.1.json', import.meta.url), 'utf8')) as object
}

// RFC 3339 date-time, the one format the schema names (Ajv leaves formats to a plugin).
const DATE_TIME = /^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/

async function validator() {
  const ajv = new Ajv({ allErrors: true, strict: false })
  ajv.addFormat('date-time', DATE_TIME)
  return ajv.compile(await schema())
}

const errorsOf = (validate: Awaited<ReturnType<typeof validator>>, json: unknown) => (validate(json) ? [] : (validate.errors ?? []).map((error) => `${error.instancePath} ${error.message}`))

describe('U3M 1.1 schema (vizoogmbh/u3m)', () => {
  test('the test fabric is a valid U3M 1.1 file', async () => {
    expect(errorsOf(await validator(), u3mJson())).toEqual([])
  })

  test.each([
    ['colour map only', u3mJson({ maps: { color: 'textures/base.png' } })],
    ['no maps', u3mJson({ maps: {} })],
    ['no physics', u3mJson({ physics: null })],
    ['another name', u3mJson({ name: 'Ecru Jersey 180' })],
  ])('the variant with %s is valid too', async (_name, json) => {
    expect(errorsOf(await validator(), json)).toEqual([])
  })

  test('the schema is a real check: it refuses a file that breaks it', async () => {
    const validate = await validator()
    expect(errorsOf(validate, u3mJson({ schema: '1.0' }))).not.toEqual([])
    expect(errorsOf(validate, u3mJson({ name: '' }))).not.toEqual([])
    const json = u3mJson()
    expect(errorsOf(validate, { ...json, material: { ...json.material, id: 'not-a-uuid' } })).not.toEqual([])
  })

  test('round trip: a schema-valid fabric, zipped, reads back as written', async () => {
    const json = u3mJson({ name: 'Round Trip Twill' })
    expect(errorsOf(await validator(), json)).toEqual([])
    const result = parseU3m({ source: { kind: 'archive', bytes: u3maArchive({ 'Indigo.u3m': json }) } })

    if (!result.ok) {
      throw new Error(`expected a fabric, got ${result.code}`)
    }

    const { fabric } = result
    const front = json.material.front
    const physics = json.material.physics!
    expect(fabric.name).toBe(json.material.name)
    expect(fabric.maps.color?.path).toBe(front.basecolor.texture!.image.path)
    expect(fabric.maps.normal?.path).toBe(front.normal.texture!.image.path)
    expect(fabric.maps.roughness?.path).toBe(front.roughness.texture!.image.path)
    // U3M 1.1 sizes are millimetres.
    expect(fabric.sizeMm).toEqual([front.basecolor.texture!.image.width, front.basecolor.texture!.image.height])
    expect(fabric.weightGsm).toBe(physics.weight)
    expect(fabric.thicknessMm).toBe(physics.thickness)
    expect(fabric.sheen).toBe(front.sheen_value.constant)
  })
})
