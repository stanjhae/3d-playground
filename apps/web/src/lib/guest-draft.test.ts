import { beforeEach, describe, expect, test } from 'vitest'

import { createEmptyDocument } from './design-document'
import { parseDraft, serializeDraft } from './design-draft'
import { getCanonicalDocument, useEditorStore } from './editor-store'
import { currentGuestDraft, openLandingHandoff, restoreGuestDraft } from './guest-draft'
import { currentTemplateFor, templateForGarment } from './template-manifest'

function words() {
  return Object.values(getCanonicalDocument().panels)
    .flatMap((panel) => panel.layers)
    .flatMap((layer) => (layer.kind === 'text' ? [layer.content] : []))
}

/** What the studio's autosave writes, read back as a reload reads it. */
function reloaded() {
  const draft = parseDraft({ value: serializeDraft(currentGuestDraft()) })!
  useEditorStore.getState().reset()
  return draft
}

describe('the guest draft (tech audit, 10 Dec, P0-1/2)', () => {
  beforeEach(() => {
    useEditorStore.getState().reset()
  })

  test('a tee reopens on the real tee with its words, and no import notes', () => {
    useEditorStore.getState().addText({ content: 'HELLO' })
    const draft = reloaded()

    expect(draft.canonical?.template).toEqual({ id: 'tee-crew-short', version: currentTemplateFor({ templateId: 'tee-crew-short' }).version })
    restoreGuestDraft({ draft })

    expect(getCanonicalDocument().template.version).toBe(currentTemplateFor({ templateId: 'tee-crew-short' }).version)
    expect(words()).toEqual(['HELLO'])
    expect(useEditorStore.getState().importNotes).toEqual([])
    expect(useEditorStore.getState().undoCount).toBe(0)
  })

  test.each(['hoodie', 'gown'] as const)('a %s keeps its garment and its words', (garmentId) => {
    useEditorStore.getState().setGarmentId({ garmentId })
    useEditorStore.getState().addText({ content: 'HOOD' })
    const draft = reloaded()
    restoreGuestDraft({ draft })

    expect(useEditorStore.getState().garmentId).toBe(garmentId)
    expect(getCanonicalDocument().template.id).toBe(templateForGarment({ garmentId })!.id)
    expect(words()).toEqual(['HOOD'])
    expect(useEditorStore.getState().importNotes).toEqual([])
  })

  test('a draft saved before the canonical copy still opens, on the real tee and without notes', () => {
    const document = createEmptyDocument({ garmentId: 'tee' })
    document.garmentVersion = 7
    document.layers.push({
      id: 'word-old',
      kind: 'text',
      panel: 'front',
      content: 'OLD',
      face: 'sans',
      color: '#111111',
      x: 0.5,
      y: 0.5,
      scale: 0.2,
      rotation: 0,
      opacity: 1,
      visible: true,
    })
    const draft = parseDraft({ value: JSON.stringify({ garmentId: 'tee', document }) })!

    expect(draft.canonical).toBeUndefined()
    restoreGuestDraft({ draft })

    expect(getCanonicalDocument().template.version).toBe(currentTemplateFor({ templateId: 'tee-crew-short' }).version)
    expect(words()).toEqual(['OLD'])
    expect(useEditorStore.getState().importNotes).toEqual([])
  })

  test('a canonical copy that no longer reads falls back to the projection', () => {
    useEditorStore.getState().addText({ content: 'KEPT' })
    const raw = JSON.parse(serializeDraft(currentGuestDraft()))
    raw.canonical = { schemaVersion: 99 }
    const draft = parseDraft({ value: JSON.stringify(raw) })!

    expect(draft.canonical).toBeUndefined()
    useEditorStore.getState().reset()
    restoreGuestDraft({ draft })
    expect(words()).toEqual(['KEPT'])
  })

  test('only images carried in the draft are kept with it', () => {
    const draft = parseDraft({
      value: serializeDraft({
        ...currentGuestDraft(),
        assetSources: { asset_a: 'data:image/png;base64,AAAA', asset_b: 'blob:http://x/1' },
      }),
    })!

    expect(draft.assetSources).toEqual({ asset_a: 'data:image/png;base64,AAAA' })
  })
})

describe('the landing hand-off in a guest studio (beginner audit, 10 Dec, P0-1)', () => {
  beforeEach(() => {
    useEditorStore.getState().reset()
  })

  test('opens on the tee a new design gets, with the sketch and its colour, as no undo step', () => {
    const document = createEmptyDocument({ garmentId: 'tee' })
    document.layers = [
      {
        id: 'paint-landing',
        kind: 'paint',
        visible: true,
        strokes: [
          {
            id: 'stroke-1',
            panel: 'front',
            points: [
              { x: 0.3, y: 0.4 },
              { x: 0.6, y: 0.5 },
            ],
            color: '#111111',
            width: 0.04,
            tool: 'brush',
          },
        ],
      },
    ]

    expect(openLandingHandoff({ handoff: { garmentId: 'tee', document, color: '#f7f7f7' } })).toBe(true)

    const opened = getCanonicalDocument()
    expect(opened.template.version).toBe(currentTemplateFor({ templateId: 'tee-crew-short' }).version)
    expect(opened.base).toMatchObject({ kind: 'solid', color: '#f7f7f7' })
    const layers = Object.values(opened.panels).flatMap((panel) => panel.layers)
    expect(layers).toHaveLength(1)
    expect(layers[0]!.kind).toBe('paint')
    expect(useEditorStore.getState().undoCount).toBe(0)
    expect(useEditorStore.getState().importNotes).toEqual([])
  })
})
