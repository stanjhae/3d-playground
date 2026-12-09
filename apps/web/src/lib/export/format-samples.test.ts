import { describe, expect, test } from 'vitest'

import { type CanonicalDocument, createEmptyCanonicalDocument } from '../canonical-document'
import { GOLDEN_DOCUMENT } from '../canonical-fixtures'
import { TINY_JPEG } from '../image-fixtures'
import type { CanonicalPattern, PatternTrims } from '../pattern/pattern-document'
import { PATTERN_TEMPLATE_KEYS, patternPresetFor, patternTemplateFor } from '../pattern/templates'
import { patternDxf } from './pattern-dxf'
import { exportPieces, gradedExport } from './pattern-pieces'
import { patternNestSvg, patternSvg } from './pattern-svg'
import { techPackPdf } from './tech-pack'
import { techPackSpec } from './tech-pack-spec'

/**
 * Every pattern and spec-sheet download, made headless for the independent
 * format checks (docs/format-validation.md): for each garment template with
 * a pattern (its newest version), the shorts preset and a tee with every
 * trim, a DXF and an SVG in one size and graded XS to XXL, and a PDF spec
 * sheet; and one spec sheet for a design with no pattern.
 *
 * Here, only what needs no outside tool: each SVG says it is 1:1 in
 * millimetres. With `FLV_FORMAT_SAMPLES` set to a folder, the files are
 * written there for `scripts/validate-dxf.py` (ezdxf), `validate-svg.py`
 * (expat, xmllint) and `validate-pdf.py` (qpdf through pikepdf, pdftotext).
 */

const SAMPLES = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.FLV_FORMAT_SAMPLES

type NodeFs = { writeFileSync: (path: string, data: Uint8Array | string) => void; mkdirSync: (path: string, options: { recursive: true }) => void }

async function write(folder: string, name: string, data: Uint8Array | string) {
  if (!SAMPLES) {
    return
  }

  const fs = (await import(
    // @ts-expect-error Node built-in; tests run in Vitest, not the browser bundle
    'node:fs'
  )) as NodeFs
  fs.mkdirSync(`${SAMPLES}/${folder}`, { recursive: true })
  fs.writeFileSync(`${SAMPLES}/${folder}/${name}`, data)
}

const TEE_TRIMS: PatternTrims = {
  pockets: [{ id: 'pocket1', piece: 'front', x: 112, y: 452, w: 120, h: 135, r: 20, sewn: ['right', 'bottom', 'left'] }],
  buttons: [
    { id: 'button1', piece: 'front', x: 0, y: 300, size: 15 },
    { id: 'button2', piece: 'front', x: 0, y: 250, size: 15 },
  ],
  collar: { style: 'rib', height: 20 },
}

/** The newest version of every template with a pattern, the shorts preset, and the tee with trims. */
function patternCases(): { name: string; pattern: CanonicalPattern }[] {
  const newest = new Map<string, number>()

  for (const key of PATTERN_TEMPLATE_KEYS) {
    const [id, version] = key.split('@') as [string, string]
    newest.set(id, Math.max(newest.get(id) ?? 0, Number(version)))
  }

  const cases = [...newest].map(([templateId, templateVersion]) => ({ name: `${templateId}@${templateVersion}`, pattern: patternTemplateFor({ templateId, templateVersion })!.pattern }))
  const tee = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: newest.get('tee-crew-short')! })!.pattern
  return [
    ...cases,
    { name: 'trousers@1-shorts', pattern: patternPresetFor({ templateId: 'trousers', templateVersion: 1, preset: 'shorts' })!.pattern },
    { name: `tee-crew-short@${newest.get('tee-crew-short')}-trims`, pattern: { ...tee, trims: TEE_TRIMS } },
  ]
}

/** A baseline JPEG's size, from its SOF0 segment. */
function jpegSize(bytes: Uint8Array) {
  for (let at = 2; at + 9 < bytes.length; ) {
    const marker = bytes[at + 1]!
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!

    if (marker === 0xc0) {
      return { height: (bytes[at + 5]! << 8) | bytes[at + 6]!, width: (bytes[at + 7]! << 8) | bytes[at + 8]! }
    }

    at += 2 + length
  }

  throw new Error('no SOF0')
}

const picture = { jpeg: TINY_JPEG, ...jpegSize(TINY_JPEG) }
const DATE = new Date('2026-12-09T00:00:00Z')

/** The svg element's width and height in mm, and its viewBox: 1:1 when they agree. */
function expectTrueSize(svg: string) {
  const root = /<svg [^>]*?width="([\d.]+)mm" height="([\d.]+)mm" viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)
  expect(root).not.toBeNull()
  expect(Number(root![1])).toBe(Number(root![3]))
  expect(Number(root![2])).toBe(Number(root![4]))
}

describe('every pattern and spec-sheet download, for the format checks', () => {
  test.each(patternCases())('$name: DXF, SVG and PDF in one size and graded', async ({ name, pattern }) => {
    const pieces = exportPieces({ pattern })
    const graded = gradedExport({ pattern })
    const title = `${name} format check`

    const svg = patternSvg({ pieces, title })
    const nest = patternNestSvg({ sizes: graded.sizes, title, check: graded.check })
    expectTrueSize(svg)
    expectTrueSize(nest)

    const document: CanonicalDocument = { ...createEmptyCanonicalDocument(), template: { id: pattern.basis.templateId, version: pattern.basis.templateVersion }, base: { kind: 'solid', color: '#2B4A6F', fabric: 'jersey' }, pattern }
    const sections = techPackSpec({ document, garmentLabel: name, pieces, pattern, collar: pattern.trims?.collar ?? null })
    const pdf = techPackPdf({ title, date: DATE, views: [{ ...picture, caption: 'Front' }, { ...picture, caption: 'Back' }], sides: picture, sections, pieces })
    expect(pdf.length).toBeGreaterThan(1000)

    await write('dxf', `${name}.dxf`, patternDxf({ pieces, title }))
    await write('dxf', `${name}-graded.dxf`, patternDxf({ sizes: graded.sizes, title, check: graded.check }))
    await write('svg', `${name}.svg`, svg)
    await write('svg', `${name}-graded.svg`, nest)
    await write('pdf', `${name}.pdf`, pdf)
  })

  test('a design with no pattern: the spec sheet alone', async () => {
    const sections = techPackSpec({ document: GOLDEN_DOCUMENT, garmentLabel: 'T-shirt' })
    const pdf = techPackPdf({ title: 'Summer tee (no pattern) — “quotes” & é', date: DATE, views: [{ ...picture, caption: 'Front' }], sides: picture, sections, pieces: [] })
    expect(pdf.length).toBeGreaterThan(1000)
    await write('pdf', 'no-pattern.pdf', pdf)
  })
})
