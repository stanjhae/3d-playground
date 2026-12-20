import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { bodyKeyOf } from './avatar-body-key'
import { avatarMeasurementsFor } from './avatars'
import { registerEditorStore, resetEditorStoreHandle } from './editor-store-handle'
import { drapeSettled, DrapeNotReady, requireDrape, usePatternDrape, waitForDrape } from './pattern-drape-status'

const LONG = avatarMeasurementsFor({ avatarId: 'atelier-long' })!
const BROAD = avatarMeasurementsFor({ avatarId: 'atelier-broad' })!
const long = bodyKeyOf({ measurements: LONG })
const broad = bodyKeyOf({ measurements: BROAD })

/** The editor as publishing reads it: a Pattern design, worn by a figure unless `hidden`. */
const editor = { createStep: 'share', avatarId: 'atelier-long', avatarHidden: false, garmentId: 'tee', document: { pattern: {} }, avatarMeasurements: LONG }

beforeEach(() => {
  usePatternDrape.setState({ state: 'idle', progress: 0, on: null })
  registerEditorStore({ getState: () => editor } as never)
})

afterEach(() => {
  Object.assign(editor, { avatarHidden: false, avatarMeasurements: LONG, document: { pattern: {} } })
  resetEditorStoreHandle()
})

describe('drapeSettled', () => {
  test('only finished cloth, for the figure that should be wearing it', () => {
    const want = { on: long }
    expect(drapeSettled({ status: { state: 'ready', on: long }, want })).toBe(true)
    expect(drapeSettled({ status: { state: 'draping', on: long }, want })).toBe(false)
    // The last figure's drape, or the garment on its own, isn't this figure's.
    expect(drapeSettled({ status: { state: 'ready', on: broad }, want })).toBe(false)
    expect(drapeSettled({ status: { state: 'ready', on: null }, want })).toBe(false)
    expect(drapeSettled({ status: { state: 'ready', on: long }, want: { on: null } })).toBe(false)
  })

  test('idle is between two mounts in a Pattern design, and finished only without one', () => {
    expect(drapeSettled({ status: { state: 'idle', on: null }, want: { on: null } })).toBe(false)
    expect(drapeSettled({ status: { state: 'idle', on: null }, want: 'nothing' })).toBe(true)
  })
})

describe('waitForDrape, with a figure on', () => {
  test('waits through the gap before the drape starts, the last figure’s cloth, and the drape itself', async () => {
    usePatternDrape.setState({ state: 'ready', on: broad })
    let done: string | null = null
    const waiting = waitForDrape({ timeoutMs: 5_000 }).then((state) => (done = state))
    const still = async () => {
      await new Promise((resolve) => setTimeout(resolve, 40))
      expect(done).toBeNull()
    }
    await still()
    usePatternDrape.setState({ state: 'idle', on: null })
    await still()
    usePatternDrape.setState({ state: 'draping', on: long })
    await still()
    usePatternDrape.setState({ state: 'ready', on: long })
    expect(await waiting).toBe('ready')
  })

  test('a figure taken off wants the garment’s own drape', async () => {
    editor.avatarHidden = true
    usePatternDrape.setState({ state: 'ready', on: long })
    expect(await waitForDrape({ timeoutMs: 30 })).toBe('timeout')
    usePatternDrape.setState({ state: 'ready', on: null })
    expect(await waitForDrape({ timeoutMs: 30 })).toBe('ready')
  })
})

describe('requireDrape', () => {
  test('throws, in words for the person, rather than let a half-draped garment be photographed', async () => {
    usePatternDrape.setState({ state: 'draping', on: long })
    await expect(requireDrape({ timeoutMs: 30 })).rejects.toThrow(DrapeNotReady)
    await expect(requireDrape({ timeoutMs: 30 })).rejects.toThrow('still draping')
    usePatternDrape.setState({ state: 'failed', on: long })
    await expect(requireDrape()).rejects.toThrow('Pick another figure')
    editor.avatarHidden = true
    usePatternDrape.setState({ state: 'failed', on: null })
    await expect(requireDrape()).rejects.toThrow('Undo the last change')
  })

  test('lets a settled drape, and a design with no pattern, through', async () => {
    usePatternDrape.setState({ state: 'ready', on: long })
    await requireDrape({ timeoutMs: 30 })
    editor.document = {} as never
    usePatternDrape.setState({ state: 'idle', on: null })
    await requireDrape({ timeoutMs: 30 })
  })
})
