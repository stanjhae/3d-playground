import { describe, expect, test } from 'vitest'

import { PATTERN_TEMPLATE_FIT, PATTERN_TEMPLATE_VERSIONS, patternFit } from './pattern-beta'
import { patternTemplateFor } from './pattern/templates'
import { resolveTemplate } from './template-manifest'

/**
 * The pieces' widest hem, all round, against the model's girth (an ellipse
 * through its bounds). A rough measure, but the beta audit's gown, sewn
 * into an A-line, came out nearly twice its own girth.
 */
function hemToGirth({ key }: { key: string }) {
  const [templateId, version] = key.split('@') as [string, string]
  const pattern = patternTemplateFor({ templateId, templateVersion: Number(version) })!.pattern
  const resolved = resolveTemplate({ id: templateId, version: Number(version) })
  const bounds = resolved.ok ? resolved.manifest.geometry.bounds : undefined

  if (!bounds) {
    throw new Error(`${key} has no bounds`)
  }

  let hem = 0

  for (const piece of pattern.pieces) {
    if (!piece.outline) {
      continue
    }

    const low = Math.min(...piece.outline.map((point) => point.y))
    const xs = piece.outline.filter((point) => point.y === low).map((point) => point.x)
    hem = Math.max(hem, Math.max(...xs) - Math.min(...xs))
  }

  const width = (bounds.max[0] - bounds.min[0]) * 1000
  const depth = (bounds.max[2] - bounds.min[2]) * 1000
  return (2 * hem) / ((Math.PI * (width + depth)) / 2)
}

describe('Pattern (beta) fit per template', () => {
  test('the tee and the garments baked from their own recipe match', () => {
    for (const key of ['tee-crew-short@7', 'vest@1', 'crop@1', 'dress@1', 'trousers@1']) {
      expect(PATTERN_TEMPLATE_FIT[key]).toBe('matches')
    }
  })

  test('the gown and the suit are hidden: their pieces make another garment', () => {
    expect(patternFit({ template: { id: 'gown', version: 1 } })).toBe('differs')
    expect(patternFit({ template: { id: 'suit', version: 1 } })).toBe('differs')
    expect(hemToGirth({ key: 'gown@1' })).toBeGreaterThan(1.6)
  })

  test.each(PATTERN_TEMPLATE_VERSIONS.filter((key) => PATTERN_TEMPLATE_FIT[key] !== 'differs'))('%s hems within reach of its model', (key) => {
    expect(hemToGirth({ key })).toBeLessThan(1.6)
  })

  test('a template with no pattern has no fit', () => {
    expect(patternFit({ template: { id: 'tee-crew-short', version: 3 } })).toBeNull()
  })
})
