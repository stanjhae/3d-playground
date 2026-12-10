import { describe, expect, test } from 'vitest'

import { GOLDEN_DOCUMENT } from './canonical-fixtures'
import type { FlpResult } from './flp-api/client'
import type { VersionPage, VersionResponse, VersionSummary } from './flp-api/contract'
import type { SaveState } from './save-controller'
import {
  EMPTY_HISTORY,
  checkCheckpointName,
  checkVersionName,
  compareVersions,
  formatVersionTime,
  mergeHistoryPage,
  previewVersion,
  renameInHistory,
  restoreFromHistory,
  versionRow,
} from './version-history'

function version(seq: number, patch: Partial<VersionSummary> = {}): VersionSummary {
  return {
    seq,
    kind: 'autosave',
    label: null,
    contentHash: 'sha256:x',
    restoredFromSeq: null,
    createdAt: '2026-10-30T12:00:00.000Z',
    ...patch,
  }
}

function page(seqs: number[], nextBefore: number | null, headSeq = 9): VersionPage {
  return { headSeq, publishedSeq: 3, versions: seqs.map((seq) => version(seq)), nextBefore }
}

describe('history pages', () => {
  test('load more appends older pages newest-first and follows the cursor', () => {
    const first = mergeHistoryPage({ list: EMPTY_HISTORY, page: page([9, 8, 7], 7), append: false })
    const second = mergeHistoryPage({ list: first, page: page([6, 5, 4], 4), append: true })
    const last = mergeHistoryPage({ list: second, page: page([3, 2, 1], null), append: true })

    expect(first.versions.map((v) => v.seq)).toEqual([9, 8, 7])
    expect(second.nextBefore).toBe(4)
    expect(last.versions.map((v) => v.seq)).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1])
    expect(last.nextBefore).toBeNull()
  })

  test('overlapping pages never duplicate a version', () => {
    const first = mergeHistoryPage({ list: EMPTY_HISTORY, page: page([9, 8], 8), append: false })
    const overlap = mergeHistoryPage({ list: first, page: page([8, 7], 7), append: true })

    expect(overlap.versions.map((v) => v.seq)).toEqual([9, 8, 7])
  })

  test('a refresh replaces the list with the newest page', () => {
    const loaded = mergeHistoryPage({ list: EMPTY_HISTORY, page: page([5, 4], 4, 5), append: false })
    const refreshed = mergeHistoryPage({ list: loaded, page: page([7, 6], 6, 7), append: false })

    expect(refreshed).toMatchObject({ headSeq: 7, nextBefore: 6 })
    expect(refreshed.versions.map((v) => v.seq)).toEqual([7, 6])
  })
})

describe('history rows', () => {
  const now = Date.parse('2026-10-30T12:30:00.000Z')

  test('show label, type, time and current/published/restored markers', () => {
    expect(
      versionRow({ version: version(9, { kind: 'restore', restoredFromSeq: 3 }), headSeq: 9, publishedSeq: 9, now }),
    ).toEqual({
      seq: 9,
      title: null,
      kind: 'Restore',
      when: '30 min ago',
      badges: ['Current', 'Published', 'From v3'],
      canRestore: false,
    })
    expect(
      versionRow({ version: version(4, { kind: 'checkpoint', label: 'Before sleeves' }), headSeq: 9, publishedSeq: 3, now }),
    ).toMatchObject({ title: 'Before sleeves', kind: 'Checkpoint', badges: [], canRestore: true })
  })

  test('times read coarsely', () => {
    expect(formatVersionTime({ createdAt: '2026-10-30T12:29:40.000Z', now })).toBe('Just now')
    expect(formatVersionTime({ createdAt: '2026-10-30T09:00:00.000Z', now })).toBe('3 h ago')
    expect(formatVersionTime({ createdAt: '2026-10-29T08:00:00.000Z', now })).toBe('Yesterday')
    expect(formatVersionTime({ createdAt: '2026-10-26T12:00:00.000Z', now })).toBe('4 days ago')
    expect(formatVersionTime({ createdAt: '2026-10-01T12:00:00.000Z', now })).not.toMatch(/ago/)
    expect(formatVersionTime({ createdAt: 'nope', now })).toBe('')
  })

  test('checkpoint names are trimmed and validated like the server', () => {
    expect(checkCheckpointName({ name: '  Before   sleeves ' })).toEqual({ ok: true, label: 'Before sleeves' })
    expect(checkCheckpointName({ name: '   ' }).ok).toBe(false)
    expect(checkCheckpointName({ name: 'x'.repeat(61) }).ok).toBe(false)
  })

  test('a version name is trimmed; left empty it takes the name off', () => {
    expect(checkVersionName({ name: '  Before the   big print ' })).toEqual({ ok: true, label: 'Before the big print' })
    expect(checkVersionName({ name: '   ' })).toEqual({ ok: true, label: null })
    expect(checkVersionName({ name: 'x'.repeat(61) }).ok).toBe(false)
  })

  test('naming changes only that row', () => {
    const list = mergeHistoryPage({ list: EMPTY_HISTORY, page: page([3, 2, 1], null), append: false })
    const named = renameInHistory({ list, seq: 2, label: 'Before the big print' })
    expect(named.versions.map((each) => each.label)).toEqual([null, 'Before the big print', null])
    expect(versionRow({ version: named.versions[1]!, headSeq: 3, publishedSeq: null }).title).toBe('Before the big print')
  })
})

describe('read-only preview', () => {
  test('describes a version without changing it', () => {
    const document = structuredClone(GOLDEN_DOCUMENT)
    const before = JSON.stringify(document)
    const preview = previewVersion({ document })

    expect(JSON.stringify(document)).toBe(before)
    expect(preview.layerCount).toBe(
      Object.values(document.panels).reduce((sum, panel) => sum + panel.layers.length, 0),
    )
    expect(preview.panels.map((panel) => panel.panel)).toEqual(['front', 'back', 'left', 'right'])
  })
})

describe('restore flow (S08 #177)', () => {
  function fakeController(initial: Partial<SaveState> = {}, settleTo: Partial<SaveState> = {}) {
    let state: SaveState = { status: 'saved', savedRevision: 1, headSeq: 4, message: null, ...initial }
    const calls: string[] = []

    return {
      calls,
      controller: {
        getState: () => state,
        async settle() {
          calls.push('settle')
          state = { ...state, status: 'saved', headSeq: state.headSeq + 1, ...settleTo }
          return state
        },
        async hold() {
          calls.push('hold')
          return state
        },
        release() {
          calls.push('release')
        },
      },
    }
  }

  const restored: FlpResult<VersionResponse> = {
    ok: true,
    data: { designId: 'd', seq: 6, kind: 'restore', contentHash: 'sha256:x', restoredFromSeq: 2, createdAt: '' },
  }

  test('saves current work first, restores against the new head, then reloads', async () => {
    const { controller, calls } = fakeController({ status: 'unsaved' })
    const requests: unknown[] = []

    const outcome = await restoreFromHistory({
      fromSeq: 2,
      saveFirst: true,
      controller,
      mutationKey: 'k',
      restore: async (request) => {
        calls.push('restore')
        requests.push(request)
        return restored
      },
      reload: async () => {
        calls.push('reload')
        return true
      },
    })

    expect(calls).toEqual(['settle', 'hold', 'restore', 'reload'])
    expect(requests).toEqual([{ baseSeq: 5, fromSeq: 2, mutationKey: 'k' }])
    expect(outcome).toMatchObject({ ok: true, reloaded: true, version: { seq: 6, restoredFromSeq: 2 } })
  })

  test('stops before restoring when saving current work fails', async () => {
    const { controller, calls } = fakeController({ status: 'unsaved' }, { status: 'offline', message: 'Offline.' })

    const outcome = await restoreFromHistory({
      fromSeq: 2,
      saveFirst: true,
      controller,
      restore: async () => restored,
      reload: async () => true,
    })

    expect(calls).toEqual(['settle'])
    expect(outcome).toEqual({ ok: false, step: 'save', message: 'Offline.' })
  })

  test('discarding skips the save; a conflict releases autosave and never reloads', async () => {
    const { controller, calls } = fakeController({ status: 'unsaved' })

    const outcome = await restoreFromHistory({
      fromSeq: 2,
      saveFirst: false,
      controller,
      restore: async () => ({ ok: false, code: 'conflict', message: 'stale base version', headSeq: 9 }),
      reload: async () => {
        calls.push('reload')
        return true
      },
    })

    expect(calls).toEqual(['hold', 'release'])
    expect(outcome).toMatchObject({ ok: false, step: 'restore' })
  })

  test('a restore that throws releases autosave and reports a restore failure', async () => {
    const { controller, calls } = fakeController({ status: 'unsaved' })

    const outcome = await restoreFromHistory({
      fromSeq: 2,
      saveFirst: false,
      controller,
      mutationKey: 'k',
      restore: async () => {
        throw new Error('session lookup failed')
      },
      reload: async () => {
        calls.push('reload')
        return true
      },
    })

    expect(calls).toEqual(['hold', 'release'])
    expect(outcome).toEqual({ ok: false, step: 'restore', message: 'Could not reach the server' })
  })

  test('refuses while the design is in conflict', async () => {
    const { controller, calls } = fakeController({ status: 'conflict' })

    const outcome = await restoreFromHistory({
      fromSeq: 2,
      saveFirst: true,
      controller,
      restore: async () => restored,
      reload: async () => true,
    })

    expect(calls).toEqual([])
    expect(outcome.ok).toBe(false)
  })
})

describe('version comparison (FLV2-05)', () => {
  function pair() {
    return { older: structuredClone(GOLDEN_DOCUMENT), newer: structuredClone(GOLDEN_DOCUMENT) }
  }

  test('identical versions have no changes', () => {
    const { older, newer } = pair()
    expect(compareVersions({ older, newer })).toEqual({ changes: [], same: true })
  })

  test('ignores key order and unrounded numbers, as a stored version and the draft differ', () => {
    const { older, newer } = pair()
    const image = newer.panels.front!.layers[1]!
    newer.panels.front!.layers[1] = Object.fromEntries(Object.entries(image).reverse()) as typeof image

    if (image.kind === 'image') {
      newer.panels.front!.layers[1] = { ...newer.panels.front!.layers[1]!, x: image.x + 1e-9 } as typeof image
    }

    expect(compareVersions({ older, newer }).same).toBe(true)
  })

  test('never changes either document', () => {
    const { older, newer } = pair()
    newer.base = { kind: 'solid', color: '#ffffff' }
    newer.panels.front!.layers.pop()
    const before = JSON.stringify([older, newer])

    compareVersions({ older, newer })

    expect(JSON.stringify([older, newer])).toBe(before)
  })

  test('lists base kind and colour changes with swatches', () => {
    const { older, newer } = pair()
    newer.base = { kind: 'solid', color: '#ffffff' }

    const { changes } = compareVersions({ older, newer })

    expect(changes.map((change) => change.label)).toEqual([
      'Base: Stripes → Solid',
      'Base colours: #111318, #f4ead4 → #ffffff',
    ])
    expect(changes[1]?.colors).toEqual({ from: ['#111318', '#f4ead4'], to: ['#ffffff'] })
    expect(changes.every((change) => change.group === 'base')).toBe(true)
  })

  test('lists pattern size and angle on the same kind of base', () => {
    const { older, newer } = pair()
    newer.base = { kind: 'stripes', colors: ['#111318', '#f4ead4'], period: 0.1, angle: 1.570796 }

    expect(compareVersions({ older, newer }).changes.map((change) => change.label)).toEqual([
      'Pattern size 8% → 10%',
      'Pattern angle 45° → 90°',
    ])
  })

  test('lists layers added, removed, hidden and edited per panel', () => {
    const { older, newer } = pair()
    newer.panels.front!.layers = newer.panels.front!.layers.filter((layer) => layer.id !== 'image-front')
    newer.panels.front!.layers.push({
      id: 'text-hello',
      kind: 'text',
      visible: true,
      opacity: 1,
      content: 'Hello',
      face: 'display',
      color: '#000000',
      x: 0.5,
      y: 0.5,
      scale: 0.2,
      rotation: 0,
    })
    newer.panels.front!.layers[0]!.visible = false
    const back = newer.panels.back!.layers[0]!

    if (back.kind === 'text') {
      back.content = 'Café 27'
    }

    const { changes } = compareVersions({ older, newer })

    expect(changes.map((change) => change.label)).toEqual([
      'Front: added text “Hello”',
      'Front: hid paint',
      'Front: removed graphic “Crest”',
      'Back: edited text “Café 26” → “Café 27”',
    ])
    expect(changes.every((change) => change.group === 'layers')).toBe(true)
  })

  test('notices a reorder without other changes', () => {
    const { older, newer } = pair()
    newer.panels.front!.layers.reverse()

    expect(compareVersions({ older, newer }).changes.map((change) => change.label)).toEqual([
      'Front: reordered layers',
    ])
  })

  test('lists shape slider changes with their studio labels', () => {
    const { older, newer } = pair()
    older.template = { id: 'tee-crew-short', version: 7 }
    newer.template = { id: 'tee-crew-short', version: 7 }
    older.shape = { leftSleeveLength: 0, rightSleeveLength: 0.1, bodyLength: 0, bodyWidth: 0, necklineDepth: 0 }
    newer.shape = { leftSleeveLength: 0, rightSleeveLength: 0.2, bodyLength: 0, bodyWidth: 0, necklineDepth: 0.25 }

    const { changes } = compareVersions({ older, newer })

    expect(changes.map((change) => change.label)).toEqual([
      "Right sleeve (wearer's) +10% → +20%",
      'Neckline depth 0% → 25%',
    ])
    expect(changes.every((change) => change.group === 'shape')).toBe(true)
  })

  test('lists fabric, garment and trims as structure', () => {
    const { older, newer } = pair()
    newer.base = { ...newer.base, fabric: 'silk' } as typeof newer.base
    newer.trims = {
      collar: { style: 'rib', height: 22 },
      pockets: [{ id: 'p1', panel: 'front', x: 0.5, y: 0.5, w: 120, h: 140, sewn: ['right', 'bottom', 'left'] }],
    }

    const { changes } = compareVersions({ older, newer })

    expect(changes.map((change) => change.label)).toEqual([
      'Fabric: Default → Silk',
      'Added rib collar',
      'Added pocket on Front',
    ])
    expect(changes.every((change) => change.group === 'structure')).toBe(true)
  })

  test('reads neck and sleeve from the template, and names a garment change', () => {
    const { older, newer } = pair()
    newer.template = { id: 'tee-v-short', version: 1 }

    expect(compareVersions({ older, newer }).changes.map((change) => change.label)).toContain('Neck: Crew → V')

    newer.template = { id: 'hoodie', version: 1 }
    expect(compareVersions({ older, newer }).changes.map((change) => change.label)).toContain('Garment: Tee → Hoodie')
  })
})
