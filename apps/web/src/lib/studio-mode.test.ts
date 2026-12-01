import { describe, expect, test } from 'vitest'

import { useEditorStore } from './editor-store'
import { FIRST_CREATE_STEP } from './studio-mode'

describe('studio mode', () => {
  test('a new design opens on Draw', () => {
    expect(FIRST_CREATE_STEP).toBe('design')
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
