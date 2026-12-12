import { describe, expect, test } from 'vitest'

import { useEditorStore } from './editor-store'
import {
  FIRST_CREATE_STEP,
  SIDES_SPLIT_DEFAULT,
  SIDES_SPLIT_MAX,
  SIDES_SPLIT_MIN,
  readSideView,
  readSidesSplit,
} from './studio-mode'

describe('studio mode', () => {
  test('a new design opens on Garment (client photo 3, 11 Dec)', () => {
    expect(FIRST_CREATE_STEP).toBe('select')
  })

  test('a tool changes only the panel shown, and a reset puts Draw back', () => {
    const before = useEditorStore.getState()
    useEditorStore.getState().setDesignTool({ designTool: 'text' })
    expect(useEditorStore.getState().designTool).toBe('text')
    expect(useEditorStore.getState().studioView).toBe(before.studioView)
    expect(useEditorStore.getState().revision).toBe(before.revision)
    useEditorStore.getState().reset()
    expect(useEditorStore.getState().designTool).toBe('draw')
  })
})

describe('the flat sides at lg', () => {
  const store = (value: string | null) => ({ getItem: () => value, setItem: () => {} })

  test('one side large is the default; the grid of every side is kept once chosen', () => {
    expect(readSideView({ storage: store(null) })).toBe('one')
    expect(readSideView({ storage: store('all') })).toBe('all')
    expect(readSideView({ storage: store('nonsense') })).toBe('one')
    expect(readSideView({ storage: null })).toBe('one')
  })

  test('the split between the sides and the garment stays in its range', () => {
    expect(readSidesSplit({ storage: store(null) })).toBe(SIDES_SPLIT_DEFAULT)
    expect(readSidesSplit({ storage: store('0.5') })).toBe(0.5)
    expect(readSidesSplit({ storage: store('0.99') })).toBe(SIDES_SPLIT_MAX)
    expect(readSidesSplit({ storage: store('0.01') })).toBe(SIDES_SPLIT_MIN)
    expect(readSidesSplit({ storage: store('wide') })).toBe(SIDES_SPLIT_DEFAULT)
  })
})
