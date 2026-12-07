import { describe, expect, test } from 'vitest'

import { HAND_HIDDEN_SHARE, type SkinRegion, skinRegionForBone, wholeHands } from './styled-figure'

/** Ten hand vertices a side, then an arm's and the torso's. */
function skin() {
  const region: SkinRegion[] = [...Array<SkinRegion>(20).fill('hand'), 'arm', 'arm', 'torso']
  const side: ('l' | 'r')[] = [...Array<'l'>(10).fill('l'), ...Array<'r'>(10).fill('r'), 'l', 'r', 'l']
  return { region, side, inside: new Uint8Array(region.length), covered: new Uint8Array(region.length) }
}

describe('wholeHands', () => {
  test('a hand mostly inside its cuff goes whole, fingertips and all', () => {
    const hands = skin()
    hands.inside.fill(1, 0, 6)
    wholeHands(hands)
    expect(Array.from(hands.covered.subarray(0, 10))).toEqual(Array(10).fill(1))
  })

  test('a hand mostly out of its sleeve stays whole, with no specks cut out of it', () => {
    const hands = skin()
    hands.inside.fill(1, 10, 12)
    wholeHands(hands)
    expect(Array.from(hands.covered.subarray(10, 20))).toEqual(Array(10).fill(0))
  })

  test('a hand already left out (an empty sleeve) stays out', () => {
    const hands = skin()
    hands.covered.fill(1, 0, 10)
    wholeHands(hands)
    expect(Array.from(hands.covered.subarray(0, 10))).toEqual(Array(10).fill(1))
  })

  test('each hand is decided on its own, and other skin is left as it was', () => {
    const hands = skin()
    hands.inside.fill(1, 0, 10)
    hands.covered[20] = 1
    wholeHands(hands)
    expect(hands.covered[0]).toBe(1)
    expect(hands.covered[10]).toBe(0)
    expect(Array.from(hands.covered.subarray(20))).toEqual([1, 0, 0])
  })

  test('the share is a threshold: a hand at it goes, one just under stays', () => {
    const at = skin()
    at.inside.fill(1, 0, Math.ceil(10 * HAND_HIDDEN_SHARE))
    wholeHands(at)
    expect(at.covered[9]).toBe(1)

    const under = skin()
    under.inside.fill(1, 0, Math.ceil(10 * HAND_HIDDEN_SHARE) - 1)
    wholeHands(under)
    expect(under.covered[9]).toBe(0)
  })

  test('the rig names its hand and finger bones as hands', () => {
    for (const name of ['hand_l', 'index_01_r', 'thumb_02_l', 'pinky_03_r']) expect(skinRegionForBone(name)).toBe('hand')
  })
})
