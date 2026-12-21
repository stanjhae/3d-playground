import { describe, expect, test } from 'vitest'

import { createEmptyCanonicalDocument, validateCanonicalDocument } from '../canonical-document'
import { serializeCanonicalValue, sha256Hex } from '../canonical-hash'
import { bodyColliders } from '../cloth/colliders'
import { simulateCloth } from '../cloth/solver'
import { TEMPLATE_IDS, currentTemplateFor, resolveTemplate } from '../template-manifest'
import { clothFromPattern } from './build-cloth'
import { runLength } from './families'
import { hashPattern } from './pattern-hash'
import { PATTERN_TEMPLATE_VERSIONS } from '../pattern-fit'
import { PATTERN_TEMPLATE_KEYS, patternPresetFor, patternPresetsFor, patternTemplateFor, templateHasPattern } from './templates'
import { validateGeometry } from './validate-geometry'

/**
 * Every garment's pattern template. A shipped pattern version never changes
 * (saved designs and stored meshes depend on it), so each is pinned here by
 * the hash of its pattern and of its frames. If a family change moves one,
 * add a new `patternVersion` for that garment and keep the old one.
 */
const PINNED: Record<string, [string, string]> = {
  'tee-crew-short@4': ['sha256:aa71694dfba4361d5197c0bfa8e083611f42b601aec501ec23cbaddd5aad791a', 'a73e50a157945d49'],
  'tee-crew-short@5': ['sha256:34bed812b0021336b151985a2233976555a91d7be7b94918d724dfa2b21e8545', '7b1afaeb9fa8bf76'],
  'tee-crew-short@6': ['sha256:45e5c26114f01b709f15a0e2e273d12ccc913498c9ab246cb12fd5a0b734e133', 'aef2844ebc09da4b'],
  // Pattern version 2, the drafted block (10 Dec); version 1 was sha256:0091ed543190058e…, and kept its frames.
  'tee-crew-short@7': ['sha256:fa01168b1c45f4286320abb7a069f9f0ff08ea549655b70416b575391266ac98', 'f586272249a94451'],
  // @7's model, its sleeves' print phased from the body (21 Dec): the same pieces and frames.
  'tee-crew-short@8': ['sha256:d30f925c353edb0de6467b8d7325b524d043751334a76344628df6b0aaa76fee', 'f586272249a94451'],
  'hoodie@1': ['sha256:1f8de4e04d3425414556de1267298f837cb79720645e1f078f772f70f3e51a2a', '5fac893bb7f38b00'],
  'hoodie@2': ['sha256:0beea5e60b266348fd1b8bfbbfe6aff9a57f319ba399767206ea4342a9188a0a', 'ac2ee8eb0b455a90'],
  'coat@1': ['sha256:26fd930d043100a2fd8930718cbdd7cdeea5444bbbe22b839a948b945115c5fb', '474342b408af5cd3'],
  // The zip jacket's own pattern (19 Dec).
  'coat@2': ['sha256:92e8c3fb9eecd38b842b7c84d57210e40cf963943b2eb867e051908079e024a1', '6917d33fded9af18'],
  'suit@1': ['sha256:ac4972c87e8e61d3e275ef500eb422cbeb9b0555e16a8da15cc4bc999102bc98', 'd663ffcb98f91ac0'],
  'suit@2': ['sha256:000fe732b7a5b88dcc863ccdaf0a2d0991fdd05c59fb3c9e57eb474a5674f5cb', '168b6694e150772b'],
  'tailored@1': ['sha256:eb9d9ffa9224cfa654c434689e8668ae54a97cd103761be28ea3a0efb2fc957f', 'a12384d62bd77ea8'],
  'tailored@2': ['sha256:ff1a506333cade95c44938968ca56b9ceb0e121d84fe08e70d3110726bc84910', '13aea7fd513d5c37'],
  'mixed@1': ['sha256:b7be4ce41ffc33be6684ab113287cce0e81847902c1cb5b41110160ae7dd918e', 'b8671d60eaa69cce'],
  'mixed@2': ['sha256:96f6d28c5dd78d4e259e8a6a4f9db167b712a3cd48f5f9c699a884a0abe1c8c9', '3a8d83df0246acb9'],
  'slip@2': ['sha256:1f70e044f7899b47fa1572bb6e279a137189e3f33f0753ad4fb725aaba9994a3', 'a2821317e125fa3c'],
  'slip@1': ['sha256:eafa8f08a3b684c326d91a9b4268df746f197a7fc82b06641d8dc5a60ce620cf', 'f2828f5e9d2af8e9'],
  'overall@1': ['sha256:3a2922d61bc81046673e0490d94cc5aeb437824506361a6a367f56ae506b0cae', '5171854b06d8a24f'],
  'overall@2': ['sha256:91f7ce70e0bade01174d5115bc8e30b1ad7412918a6b3bf59d3d75ada70f3d03', '04ac22da4465c1e1'],
  'gown@2': ['sha256:5aa5b9aee0300e085f1cfc0cd299a7f17450a748b1aabfeea55edad3cbf9e16f', '5a8b47011a4a2a9f'],
  'gown@1': ['sha256:c1616f08ae49c9a1fb9399386b20ade13941560a68f08ffc26dae8cde10e975b', 'd3d3fe42b355adb1'],
  'vest@1': ['sha256:37b08e7b500950f2d1ab4d8a63bc7dbb3aebcb47425e37dacd4175db931543ed', '100358093c658ef2'],
  'crop@1': ['sha256:1dec861639757e7933b6d873b3e266dd402168a2311b68b1e984c4a28c681c72', '4f5e730c91a51c6d'],
  'dress@1': ['sha256:80494d45d7e99f4bd81567e179df075ea23cd63233c71c743117a3a0b5678a13', '65b655ce94b3b01a'],
  'bomber@1': ['sha256:2fec1c64cd0214776a47f84a3cab4f40645386fb1c9b6d790a3f42c329eca9e8', 'b6d60b4ac23aac74'],
  'trucker@1': ['sha256:5046461f0a6752db523d2221cf1b76f8870e758499eefc9d48d3f5e7318cd118', 'dcb23616bfaa328d'],
  'trousers@1': ['sha256:99a74606456912d1a2db48379b61c9aec94618f868a5c94a6e714cbc1ee5352e', '2231faa5dc56e885'],
  'trousers@2': ['sha256:8283fb8aed2453b11d99ab86f1404fbba78d4ef9e57b774f77c3b51f3f77cfb0', '2231faa5dc56e885'],
}

/** Presets (another starting pattern on the same template), pinned the same way. */
const PINNED_PRESETS: Record<string, [string, string]> = {
  'trousers@1#shorts': ['sha256:6c515e7ca6cccb0af7a566c7a4c73b61235c205c9e97513342f1b8c826154d9b', '2231faa5dc56e885'],
  'trousers@2#shorts': ['sha256:b3b4c8fbbf4fd769d675b75ee5d999edc6e0d94fdbb40b1a163c88eb8da070be', '2231faa5dc56e885'],
}

function load(key: string) {
  const [templateId, version] = key.split('@') as [string, string]
  return { templateId, templateVersion: Number(version), template: patternTemplateFor({ templateId, templateVersion: Number(version) })! }
}

describe('pattern templates', () => {
  test("every garment's current template has one, and only listed versions do", () => {
    const current = TEMPLATE_IDS.map((id) => {
      const manifest = currentTemplateFor({ templateId: id })
      return `${manifest.id}@${manifest.version}`
    })
    // Every current version, plus older ones designs already started on.
    expect(current.filter((key) => !PATTERN_TEMPLATE_KEYS.includes(key))).toEqual([])
    expect(PATTERN_TEMPLATE_KEYS.filter((key) => !current.includes(key))).toEqual(['tee-crew-short@4', 'tee-crew-short@5', 'tee-crew-short@6', 'tee-crew-short@7', 'hoodie@1', 'coat@1', 'suit@1', 'tailored@1', 'mixed@1', 'slip@1', 'overall@1', 'gown@1', 'trousers@1'])
    // The switch's light list says the same.
    expect([...PATTERN_TEMPLATE_VERSIONS].sort()).toEqual([...PATTERN_TEMPLATE_KEYS].sort())
    expect(templateHasPattern({ templateId: 'tee-crew-short', templateVersion: 3 })).toBe(false)
    expect(patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 3 })).toBeNull()
  })

  test.each(PATTERN_TEMPLATE_KEYS)('%s is pinned and unchanged', async (key) => {
    const { template } = load(key)
    const [patternHash, framesHash] = PINNED[key]!
    expect(await hashPattern({ pattern: template.pattern })).toBe(patternHash)
    expect((await sha256Hex({ text: serializeCanonicalValue({ value: template.frames }) })).slice(0, 16)).toBe(framesHash)
  })

  test('the tee @8 starts from @7\'s pattern and frames: only the template version in its basis differs', () => {
    const [seven, eight] = [7, 8].map((templateVersion) => patternTemplateFor({ templateId: 'tee-crew-short', templateVersion })!)
    expect(eight.pattern.basis).toEqual({ ...seven!.pattern.basis, templateVersion: 8 })
    expect(eight.pattern.pieces).toEqual(seven!.pattern.pieces)
    expect(eight.pattern.seams).toEqual(seven!.pattern.seams)
    expect(eight.frames).toEqual(seven!.frames)
  })

  test('the tee block (tee @7, pattern version 2) keeps the first tee pattern’s point ids, seams and frames, so designs saved on it are untouched', () => {
    const block = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!
    const first = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 6 })!
    expect(block.pattern.basis.patternVersion).toBe(2)
    expect(first.pattern.basis.patternVersion).toBe(1)
    const ids = (pattern: typeof block.pattern) => pattern.pieces.map((piece) => [piece.id, piece.outline?.map((point) => point.id) ?? piece.mirrorOf, piece.roles])
    expect(ids(block.pattern)).toEqual(ids(first.pattern))
    expect(block.pattern.seams).toEqual(first.pattern.seams)
    // Its armholes curve; the front's narrowest point lies 12 mm further in than the back's.
    const at = (piece: string, id: string) => block.pattern.pieces.find((entry) => entry.id === piece)!.outline!.find((point) => point.id === id)!
    expect(at('front', 'armR').ho).toBeDefined()
    expect(at('front', 'shR').hi).toBeDefined()
    expect(at('back', 'armRm').x - at('front', 'armRm').x).toBe(12)
    // Each cap half is its own armhole plus a little ease.
    const sleeve = block.pattern.pieces.find((entry) => entry.id === 'sleeveR')!.outline!
    const front = block.pattern.pieces.find((entry) => entry.id === 'front')!.outline!
    const back = block.pattern.pieces.find((entry) => entry.id === 'back')!.outline!
    const easeFront = runLength(sleeve, 'capR', 'capMid') / runLength(front, 'armR', 'shR') - 1
    const easeBack = runLength(sleeve, 'capMid', 'capL') / runLength(back, 'shL', 'armL') - 1
    expect(easeFront).toBeGreaterThan(0.02)
    expect(easeFront).toBeLessThan(0.04)
    expect(easeBack).toBeGreaterThan(0.02)
    expect(easeBack).toBeLessThan(0.04)
  })

  test.each(PATTERN_TEMPLATE_KEYS)('%s is a valid document pattern that can be sewn, inside its frames', (key) => {
    const { templateId, templateVersion, template } = load(key)
    const document = { ...createEmptyCanonicalDocument({ templateId: templateId as never, version: templateVersion }), pattern: template.pattern }
    const result = validateCanonicalDocument({ value: document })
    expect(result.ok ? [] : result.issues).toEqual([])
    expect(validateGeometry({ pattern: template.pattern, frames: template.frames })).toEqual([])

    // Frames keep the print panel's proportions.
    const resolved = resolveTemplate({ id: templateId, version: Number(key.split('@')[1]) })
    const manifest = resolved.ok ? resolved.manifest : currentTemplateFor({ templateId })

    for (const [panel, frame] of Object.entries(template.frames)) {
      const aspect = manifest.regions[panel]?.surface?.panelAspect

      if (aspect) {
        expect(frame.width / frame.height).toBeCloseTo(aspect, 2)
      }
    }
  })

  test.each(PATTERN_TEMPLATE_KEYS)('%s drapes, settles and hangs on the body', (key) => {
    const { template } = load(key)
    const built = clothFromPattern({ pattern: template.pattern, colliders: bodyColliders() })
    const result = simulateCloth(built.input, { maxSeconds: 10 })
    expect(result.settled).toBe(true)
    expect(result.seconds).toBeLessThan(6)
    expect(built.input.positions.length / 3).toBeLessThan(3000)

    // Every piece stays up: nothing piled on the floor.
    const top = new Map<number, number>()

    for (let i = 0; i < built.pieceOf.length; i += 1) {
      top.set(built.pieceOf[i]!, Math.max(top.get(built.pieceOf[i]!) ?? -Infinity, result.positions[i * 3 + 1]!))
    }

    for (const [piece, y] of top) {
      expect(y, built.pieceIds[piece]).toBeGreaterThan(0.85)
    }
  }, 30_000)

  /** Where each piece's outline lies on the body after the drape, in metres. */
  function drapeOf(pattern: Parameters<typeof clothFromPattern>[0]['pattern']) {
    const built = clothFromPattern({ pattern, colliders: bodyColliders() })
    const result = simulateCloth(built.input, { maxSeconds: 10 })
    const extent = new Map<string, { minY: number; maxY: number }>()

    for (let i = 0; i < built.pieceOf.length; i += 1) {
      const id = built.pieceIds[built.pieceOf[i]!]!
      const y = result.positions[i * 3 + 1]!
      const at = extent.get(id) ?? { minY: Infinity, maxY: -Infinity }
      extent.set(id, { minY: Math.min(at.minY, y), maxY: Math.max(at.maxY, y) })
    }

    let moving = 0

    for (let i = 0; i < result.positions.length; i += 1) {
      moving = Math.max(moving, Math.abs(result.positions[i]!))
    }

    return { result, extent, reach: moving }
  }

  // Roadmap D1: each new garment hangs where it is cut to.
  test('the D1 garments settle where they are cut to: no piece sliding off, nothing flung away', () => {
    const waist = 1.0
    const checks: Record<string, (extent: Map<string, { minY: number; maxY: number }>) => void> = {
      // Sleeveless, hanging from the shoulders to the hip.
      'vest@1': (extent) => {
        expect(extent.get('front')!.maxY).toBeGreaterThan(1.4)
        expect(extent.get('front')!.minY).toBeLessThan(0.9)
      },
      // The hem about 80 mm above the waist.
      'crop@1': (extent) => {
        for (const id of ['front', 'back']) {
          expect(extent.get(id)!.minY - waist, id).toBeGreaterThan(0.05)
          expect(extent.get(id)!.minY - waist, id).toBeLessThan(0.11)
        }
      },
      // The bodice and skirt meet at the waist; the skirt falls below the knee.
      'dress@1': (extent) => {
        expect(Math.abs(extent.get('front')!.minY - extent.get('skirtFront')!.maxY)).toBeLessThan(0.02)
        expect(Math.abs(extent.get('skirtFront')!.maxY - waist)).toBeLessThan(0.03)
        expect(extent.get('skirtFront')!.minY).toBeLessThan(0.45)
      },
      // Blouson to the hip: the rib band hangs under the body, the cuffs at the wrists below it.
      'bomber@1': (extent) => {
        for (const [body, band] of [['front', 'bandFront'], ['back', 'bandBack']] as const) {
          expect(Math.abs(extent.get(body)!.minY - extent.get(band)!.maxY), body).toBeLessThan(0.03)
          expect(extent.get(band)!.minY, band).toBeGreaterThan(0.85)
          expect(extent.get(band)!.minY, band).toBeLessThan(waist)
        }
        for (const id of ['cuffBandR', 'cuffBandL']) {
          expect(extent.get(id)!.maxY, id).toBeLessThan(extent.get('front')!.minY + 0.1)
        }
      },
      // Boxy to the hip: the yoke over its three panels, the waistband under them, cuffs at the wrists.
      'trucker@1': (extent) => {
        for (const panel of ['frontSideR', 'frontCentre', 'frontSideL']) {
          expect(Math.abs(extent.get(panel)!.maxY - extent.get('frontYoke')!.minY), panel).toBeLessThan(0.03)
          expect(Math.abs(extent.get(panel)!.minY - extent.get('bandFront')!.maxY), panel).toBeLessThan(0.03)
        }
        expect(extent.get('bandFront')!.minY).toBeGreaterThan(0.85)
        expect(extent.get('bandFront')!.minY).toBeLessThan(waist)
        for (const id of ['cuffBandR', 'cuffBandL']) {
          expect(extent.get(id)!.maxY, id).toBeLessThan(extent.get('frontCentre')!.minY + 0.1)
        }
      },
      // The zip jacket (19 Dec): to the hip on its band, the funnel collar standing over the neck, cuffs at the wrists.
      'coat@2': (extent) => {
        // Within 4 cm, not the bomber's 3: the firm band keeps its line where the front rides up over the chest.
        for (const [body, band] of [['frontR', 'bandFront'], ['frontL', 'bandFront'], ['back', 'bandBack']] as const) {
          expect(Math.abs(extent.get(body)!.minY - extent.get(band)!.maxY), body).toBeLessThan(0.04)
          expect(extent.get(band)!.minY, band).toBeGreaterThan(0.85)
          expect(extent.get(band)!.minY, band).toBeLessThan(waist)
        }
        expect(Math.abs(extent.get('frontR')!.maxY - extent.get('frontL')!.maxY)).toBeLessThan(0.02)
        // The collar's foot is on the neckline and it stands above it.
        expect(Math.abs(extent.get('collar')!.minY - extent.get('frontR')!.minY - 0.425)).toBeLessThan(0.04)
        expect(extent.get('collar')!.maxY).toBeGreaterThan(extent.get('back')!.maxY + 0.04)
        for (const id of ['cuffBandR', 'cuffBandL']) {
          expect(extent.get(id)!.maxY, id).toBeLessThan(extent.get('frontR')!.minY + 0.1)
        }
      },
      // At the waist, down to the ankle.
      'trousers@1': (extent) => {
        expect(Math.abs(extent.get('trouserFront')!.maxY - waist)).toBeLessThan(0.04)
        expect(extent.get('trouserFront')!.minY).toBeLessThan(0.1)
      },
    }

    for (const [key, check] of Object.entries(checks)) {
      const { result, extent, reach } = drapeOf(load(key).template.pattern)
      expect(result.settled, key).toBe(true)
      expect(Number.isFinite(reach) && reach < 2, key).toBe(true)
      check(extent)
    }
  }, 60_000)

  test.each([1, 2])('trousers @%i offer shorts: the same pieces, seams and frames, cut above the knee and hung at the same waist', async (version) => {
    expect(patternPresetsFor({ templateId: 'trousers', templateVersion: version })).toEqual([{ id: 'shorts', label: 'Shorts' }])
    expect(patternPresetsFor({ templateId: 'tee-crew-short', templateVersion: 5 })).toEqual([])
    expect(patternPresetFor({ templateId: 'trousers', templateVersion: version, preset: 'capri' })).toBeNull()
    expect(patternPresetFor({ templateId: 'vest', templateVersion: 1, preset: 'shorts' })).toBeNull()

    const full = load(`trousers@${version}`).template
    const shorts = patternPresetFor({ templateId: 'trousers', templateVersion: version, preset: 'shorts' })!
    const [patternHash, framesHash] = PINNED_PRESETS[`trousers@${version}#shorts`]!
    expect(await hashPattern({ pattern: shorts.pattern })).toBe(patternHash)
    expect((await sha256Hex({ text: serializeCanonicalValue({ value: shorts.frames }) })).slice(0, 16)).toBe(framesHash)

    expect(shorts.frames).toEqual(full.frames)
    expect(shorts.pattern.basis).toEqual(full.pattern.basis)
    expect(shorts.pattern.pieces.map((piece) => piece.id)).toEqual(full.pattern.pieces.map((piece) => piece.id))
    expect(shorts.pattern.seams).toEqual(full.pattern.seams)
    const document = { ...createEmptyCanonicalDocument({ templateId: 'trousers' as never, version }), pattern: shorts.pattern }
    const valid = validateCanonicalDocument({ value: document })
    expect(valid.ok ? [] : valid.issues).toEqual([])
    expect(validateGeometry({ pattern: shorts.pattern, frames: shorts.frames })).toEqual([])

    const { result, extent } = drapeOf(shorts.pattern)
    const long = drapeOf(full.pattern)
    expect(result.settled).toBe(true)
    expect(Math.abs(extent.get('trouserFront')!.maxY - long.extent.get('trouserFront')!.maxY)).toBeLessThan(0.01)
    expect(extent.get('trouserFront')!.minY).toBeGreaterThan(0.45)
    expect(extent.get('trouserFront')!.minY).toBeLessThan(0.6)
  }, 60_000)

  test('a template comes back as a fresh copy each time', () => {
    const first = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 4 })!
    first.pattern.pieces[0]!.outline![0]!.x = 1
    expect(patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 4 })!.pattern.pieces[0]!.outline![0]!.x).not.toBe(1)
  })
})
