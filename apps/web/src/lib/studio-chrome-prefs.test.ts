import { describe, expect, test } from 'vitest'

import {
  GRAPHICS_SEEN_KEY,
  LAYERS_DOCK_KEY,
  layersDockAfter,
  materialsTabForKey,
  parseMaterialsTab,
  readMaterialsTab,
  writeMaterialsTab,
  layersDockCollapsed,
  parseLayersDock,
  readGraphicsSeen,
  readLayersDock,
  optionGroupOpen,
  parseOptionGroups,
} from './studio-chrome-prefs'

function memory(values: Record<string, string> = {}) {
  return {
    getItem: (key: string) => values[key] ?? null,
    setItem: (key: string, value: string) => {
      values[key] = value
    },
  }
}

describe('the Layers & history dock', () => {
  test('starts open', () => {
    expect(readLayersDock({ storage: memory() })).toBe('untouched')
    expect(layersDockCollapsed({ dock: 'untouched' })).toBe(false)
  })

  test('folds itself the first time Graphics opens', () => {
    const dock = layersDockAfter({ dock: 'untouched', event: 'graphics' })
    expect(dock).toBe('auto')
    expect(layersDockCollapsed({ dock })).toBe(true)
  })

  test('a hand toggle wins: Graphics never folds it again', () => {
    const opened = layersDockAfter({ dock: 'auto', event: 'toggle' })
    expect(opened).toBe('open')
    expect(layersDockAfter({ dock: opened, event: 'graphics' })).toBe('open')
    expect(layersDockAfter({ dock: 'closed', event: 'graphics' })).toBe('closed')
  })

  test('toggles between open and folded', () => {
    expect(layersDockAfter({ dock: 'untouched', event: 'toggle' })).toBe('closed')
    expect(layersDockAfter({ dock: 'closed', event: 'toggle' })).toBe('open')
  })

  test('is read back from the device', () => {
    expect(readLayersDock({ storage: memory({ [LAYERS_DOCK_KEY]: 'closed' }) })).toBe('closed')
    expect(parseLayersDock({ value: 'nonsense' })).toBe('untouched')
  })

  test('a blocked store reads as open', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => undefined,
    }
    expect(readLayersDock({ storage: blocked })).toBe('untouched')
    expect(readGraphicsSeen({ storage: blocked })).toBe(false)
  })
})

describe('the Graphics "new" dot', () => {
  test('shows until Graphics is first opened', () => {
    expect(readGraphicsSeen({ storage: memory() })).toBe(false)
    expect(readGraphicsSeen({ storage: memory({ [GRAPHICS_SEEN_KEY]: 'yes' }) })).toBe(true)
  })
})

describe('the Materials tabs', () => {
  test('open on Colour, then the last one used', () => {
    expect(readMaterialsTab({ storage: memory() })).toBe('colour')
    const storage = memory()
    writeMaterialsTab({ tab: 'surface', storage })
    expect(readMaterialsTab({ storage })).toBe('surface')
    expect(parseMaterialsTab({ value: 'colourways' })).toBe('colour')
  })

  test('move by arrow keys, wrapping, and jump with Home and End', () => {
    expect(materialsTabForKey({ tab: 'colour', key: 'ArrowRight' })).toBe('fabric')
    expect(materialsTabForKey({ tab: 'surface', key: 'ArrowRight' })).toBe('colour')
    expect(materialsTabForKey({ tab: 'colour', key: 'ArrowLeft' })).toBe('surface')
    expect(materialsTabForKey({ tab: 'fabric', key: 'Home' })).toBe('colour')
    expect(materialsTabForKey({ tab: 'fabric', key: 'End' })).toBe('surface')
    expect(materialsTabForKey({ tab: 'fabric', key: 'Enter' })).toBeNull()
  })
})

describe('option groups (client mockups, 11 Dec)', () => {
  test('a group never touched shows its default', () => {
    expect(optionGroupOpen({ saved: {}, id: 'text.font', defaultOpen: false })).toBe(false)
    expect(optionGroupOpen({ saved: {}, id: 'text.word', defaultOpen: true })).toBe(true)
  })

  test('a group opened or closed by hand stays so', () => {
    expect(optionGroupOpen({ saved: { 'text.font': true }, id: 'text.font', defaultOpen: false })).toBe(true)
    expect(optionGroupOpen({ saved: { 'text.word': false }, id: 'text.word', defaultOpen: true })).toBe(false)
  })

  test('"*" opens every group not set one by one', () => {
    expect(optionGroupOpen({ saved: { '*': true }, id: 'item.rotate', defaultOpen: false })).toBe(true)
    expect(optionGroupOpen({ saved: { '*': true, 'item.rotate': false }, id: 'item.rotate', defaultOpen: false })).toBe(false)
  })

  test('a damaged store reads as nothing kept', () => {
    expect(parseOptionGroups({ value: null })).toEqual({})
    expect(parseOptionGroups({ value: '{oops' })).toEqual({})
    expect(parseOptionGroups({ value: '[true]' })).toEqual({})
    expect(parseOptionGroups({ value: '{"a":true,"b":"yes"}' })).toEqual({ a: true })
  })
})
