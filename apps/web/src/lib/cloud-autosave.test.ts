import { beforeEach, describe, expect, test } from 'vitest'

import { createEmptyCanonicalDocument } from './canonical-document'
import { THUMBNAIL_IDLE_MS, THUMBNAIL_RETRY_MS, startCloudAutosave } from './cloud-autosave'
import { useEditorStore } from './editor-store'
import type { FlpResult } from './flp-api/client'
import type { VersionResponse } from './flp-api/contract'
import type { SaveRequest, SaveState } from './save-controller'

const store = () => useEditorStore.getState()
const DESIGN = '0f6e8b8c-3c1d-4f7a-9a52-2f1c5b7e9d10'

function harness() {
  const timers: Array<() => void> = []
  const sent: SaveRequest[] = []
  const states: SaveState['status'][] = []
  let nextSeq = 2
  const autosave = startCloudAutosave({
    designId: DESIGN,
    debounceMs: 2000,
    setTimer: (callback) => {
      timers.push(callback)
      return callback
    },
    clearTimer: (handle) => {
      const index = timers.indexOf(handle as () => void)
      if (index >= 0) timers.splice(index, 1)
    },
    save: async (request): Promise<FlpResult<VersionResponse>> => {
      sent.push(request)
      return {
        ok: true,
        data: { designId: DESIGN, seq: nextSeq++, kind: 'autosave', contentHash: 'sha256:x', restoredFromSeq: null, createdAt: '' },
      }
    },
    onState: (state) => states.push(state.status),
  })

  return {
    autosave,
    sent,
    states,
    async elapse() {
      timers.splice(0).forEach((callback) => callback())
      await new Promise((resolve) => setTimeout(resolve, 0))
    },
  }
}

describe('studio autosave binding', () => {
  beforeEach(() => {
    store().reset()
    store().loadCanonical({
      document: createEmptyCanonicalDocument(),
      cloud: { designId: DESIGN, headSeq: 1, title: 'Tee' },
    })
  })

  test('an edit in the studio is saved as the canonical document after the quiet period', async () => {
    const h = harness()

    store().addText({ content: 'CLOUD', panel: 'front' })
    expect(h.sent).toHaveLength(0)

    await h.elapse()

    expect(h.sent).toHaveLength(1)
    expect(h.sent[0]).toMatchObject({ designId: DESIGN, baseSeq: 1, revision: store().revision })
    expect(h.sent[0]?.document.panels.front.layers[0]).toMatchObject({ kind: 'text', content: 'CLOUD' })
    expect(store().cloud?.headSeq).toBe(2)
    expect(h.states.at(-1)).toBe('saved')
    h.autosave.stop()
  })

  test('a design made from a draft saves the edits made while it was being made (17 Dec)', async () => {
    const madeAt = store().revision
    store().addText({ content: 'LATE', panel: 'front' })
    store().attachCloud({ cloud: { designId: DESIGN, headSeq: 1, title: 'Tee', savedRevision: madeAt } })
    const h = harness()

    await h.elapse()

    expect(h.sent).toHaveLength(1)
    expect(h.sent[0]?.document.panels.front.layers[0]).toMatchObject({ kind: 'text', content: 'LATE' })
    // Once saved, the head is the saved revision.
    expect(store().cloud?.savedRevision).toBeUndefined()
    h.autosave.stop()
  })

  test('tool and view changes are not edits and never trigger a save', async () => {
    const h = harness()

    store().setPaintTool({ paintTool: 'eraser' })
    store().setStudioView({ studioView: 'draw' })
    await h.elapse()

    expect(h.sent).toHaveLength(0)
    h.autosave.stop()
  })

  test('stopping (leaving the studio) saves nothing further', async () => {
    const h = harness()

    store().addText({ content: 'LATE' })
    h.autosave.stop()
    await h.elapse()

    expect(h.sent).toHaveLength(0)
    expect(store().cloud?.headSeq).toBe(1)
  })
})

describe('reloading after a restore (S08 #177)', () => {
  beforeEach(() => {
    store().reset()
    store().loadCanonical({
      document: createEmptyCanonicalDocument(),
      cloud: { designId: DESIGN, headSeq: 1, title: 'Tee' },
    })
  })

  test('loading the restored head is not an edit and is never autosaved', async () => {
    const h = harness()
    const loads = store().cloudLoad
    const revision = store().revision

    store().loadCanonical({
      document: createEmptyCanonicalDocument(),
      cloud: { designId: DESIGN, headSeq: 5, title: 'Tee' },
    })
    await h.elapse()

    expect(store().cloudLoad).toBe(loads + 1)
    expect(store().revision).not.toBe(revision)
    expect(h.sent).toHaveLength(0)
    h.autosave.stop()
  })

  test('a restore is one undo step: Undo brings the work back, and that is saved as a new version', async () => {
    store().addText({ content: 'MINE', panel: 'front' })
    const h = harness()

    store().loadCanonical({
      document: createEmptyCanonicalDocument(),
      cloud: { designId: DESIGN, headSeq: 5, title: 'Tee' },
      undoable: true,
    })
    h.autosave.stop()
    // The studio starts a fresh autosave for the reload, as it does.
    const after = harness()
    await after.elapse()

    expect(store().document.layers.some((layer) => layer.kind === 'text')).toBe(false)
    expect(store().undoCount).toBeGreaterThan(0)
    expect(after.sent).toHaveLength(0)

    store().undoLast()
    expect(store().document.layers.some((layer) => layer.kind === 'text')).toBe(true)
    await after.elapse()

    expect(after.sent).toHaveLength(1)
    expect(after.sent[0]).toMatchObject({ baseSeq: 5 })
    expect(after.sent[0]?.document.panels.front.layers[0]).toMatchObject({ kind: 'text', content: 'MINE' })
    after.autosave.stop()
  })

  test('opening a design still starts with nothing to undo', () => {
    store().addText({ content: 'MINE', panel: 'front' })
    store().loadCanonical({ document: createEmptyCanonicalDocument(), cloud: { designId: DESIGN, headSeq: 5, title: 'Tee' } })
    expect(store().undoCount).toBe(0)
  })
})

describe('the My Studio card’s 3D still (collaborator point 13)', () => {
  beforeEach(() => {
    store().reset()
    store().loadCanonical({
      document: createEmptyCanonicalDocument(),
      cloud: { designId: DESIGN, headSeq: 1, title: 'Tee' },
    })
  })

  function stills({
    stored = null as number | null | undefined,
    capture = async (_: { ready: () => boolean }) => 'data:image/webp;base64,AAAA',
    busy = (): boolean => false,
  } = {}) {
    const timers: Array<() => void> = []
    /** The still's waits, in the order they were asked for. */
    const stillWaits: number[] = []
    const uploads: Array<{ seq: number; data: string }> = []
    let hide = () => {}
    let nextSeq = 2
    const autosave = startCloudAutosave({
      designId: DESIGN,
      debounceMs: 2000,
      setTimer: (callback) => {
        timers.push(callback)
        return callback
      },
      clearTimer: (handle) => {
        const index = timers.indexOf(handle as () => void)
        if (index >= 0) timers.splice(index, 1)
      },
      save: async (): Promise<FlpResult<VersionResponse>> => ({
        ok: true,
        data: { designId: DESIGN, seq: nextSeq++, kind: 'autosave', contentHash: 'sha256:x', restoredFromSeq: null, createdAt: '' },
      }),
      thumbnails: {
        readStored: async () => stored,
        capture,
        upload: async (upload) => {
          uploads.push(upload)
          return true
        },
        setTimer: (callback, ms) => {
          timers.push(callback)
          stillWaits.push(ms)
          return callback
        },
        clearTimer: (handle) => {
          const index = timers.indexOf(handle as () => void)
          if (index >= 0) timers.splice(index, 1)
        },
        busy,
        listen: ({ onHidden }) => {
          hide = onHidden
          return () => {}
        },
      },
    })

    const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
    return {
      autosave,
      uploads,
      timers,
      stillWaits,
      hide: () => hide(),
      settle,
      /** Runs every pending timer (the save's debounce, then the still's idle wait), letting promises settle between. */
      async elapse() {
        for (let round = 0; round < 4; round += 1) {
          await settle()
          timers.splice(0).forEach((callback) => callback())
          await settle()
        }
      },
    }
  }

  test('a design opened without a still gets one of its saved version once the studio is quiet', async () => {
    const h = stills({ stored: null })
    await h.elapse()

    expect(h.uploads).toEqual([{ seq: 1, data: 'AAAA' }])
    h.autosave.stop()
  })

  test('each save that lands is pictured once; edits not yet saved never are', async () => {
    const h = stills({ stored: 1 })
    await h.elapse()
    expect(h.uploads).toHaveLength(0)

    store().addText({ content: 'CLOUD', panel: 'front' })
    // The edit is waiting for its save: no still of it under the old version.
    await h.settle()
    expect(h.timers).toHaveLength(1)

    await h.elapse()
    expect(h.uploads.map((upload) => upload.seq)).toEqual([2])

    await h.elapse()
    expect(h.uploads).toHaveLength(1)
    h.autosave.stop()
  })

  test('nothing is taken before the stored still is known, nor while a pointer is down', async () => {
    let down = true
    const h = stills({ stored: undefined, busy: () => down })
    await h.elapse()
    expect(h.uploads).toHaveLength(0)
    h.autosave.stop()

    const held = stills({ stored: null, busy: () => down })
    await held.settle()
    held.timers.splice(0).forEach((callback) => callback())
    await held.settle()
    expect(held.uploads).toHaveLength(0)

    down = false
    await held.elapse()
    expect(held.uploads).toHaveLength(1)
    held.autosave.stop()
  })

  test('a still that could not be taken is tried again; hiding the page takes a due one at once', async () => {
    let attempts = 0
    const h = stills({
      stored: null,
      capture: async () => {
        attempts += 1
        return attempts === 1 ? '' : 'data:image/webp;base64,BBBB'
      },
    })
    await h.settle()
    h.hide()
    await h.settle()
    expect(attempts).toBe(1)
    expect(h.uploads).toHaveLength(0)

    await h.elapse()
    expect(h.uploads).toEqual([{ seq: 1, data: 'BBBB' }])
    h.autosave.stop()
  })

  test('a still that could not be taken waits longer before the next try, not the half-second idle wait', async () => {
    let attempts = 0
    const h = stills({
      stored: null,
      capture: async () => {
        attempts += 1
        return ''
      },
    })
    await h.settle()
    expect(h.stillWaits).toEqual([THUMBNAIL_IDLE_MS])
    h.timers.splice(0).forEach((callback) => callback())
    await h.settle()
    await h.settle()
    expect(attempts).toBe(1)
    expect(h.stillWaits).toEqual([THUMBNAIL_IDLE_MS, THUMBNAIL_RETRY_MS])
    h.autosave.stop()
  })

  test('the frame is drawn only while the saved version is untouched and nobody is busy', async () => {
    let down = false
    const asked: boolean[] = []
    let release = () => {}
    const h = stills({
      stored: null,
      busy: () => down,
      capture: async ({ ready }) => {
        asked.push(ready())
        await new Promise<void>((resolve) => {
          release = resolve
        })
        down = true
        asked.push(ready())
        down = false
        asked.push(ready())
        store().addText({ content: 'LATE', panel: 'front' })
        asked.push(ready())
        return ''
      },
    })
    await h.settle()
    h.timers.splice(0).forEach((callback) => callback())
    await h.settle()
    release()
    await h.settle()
    expect(asked).toEqual([true, false, true, false])
    expect(h.uploads).toHaveLength(0)
    h.autosave.stop()
  })
})
