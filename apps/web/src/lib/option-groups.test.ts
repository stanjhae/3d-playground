import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, test } from 'vitest'

import { colourLabel, ColourChoice, extraSwatches } from '../components/editor/ColourChoice'
import { InfoTip } from '../components/ui/InfoTip'
import { ColourSummary, OptionGroup } from '../components/ui/OptionGroup'
import { INK_COLORS } from './paint-colors'
import { useOptionGroups } from './studio-chrome-prefs'

/** Phase 2 (client mockups and photos 7, 8, 10, 11 Dec): grouped options, the "i" note, one colour control. */
describe('OptionGroup', () => {
  beforeEach(() => useOptionGroups.setState({ saved: {} }))

  test('a closed group is a real button that says it is closed and shows the current choice', () => {
    const html = renderToStaticMarkup(
      createElement(OptionGroup, { id: 'text.font', title: 'Font', summary: 'Condensed', children: createElement('p', null, 'the fonts') }),
    )
    expect(html).toContain('<button type="button" aria-expanded="false"')
    expect(html).toContain('Font')
    expect(html).toContain('Condensed')
    expect(html).not.toContain('the fonts')
  })

  test('the default-open group shows its options and not its summary', () => {
    const html = renderToStaticMarkup(
      createElement(OptionGroup, { id: 'text.word', title: 'Your text', summary: 'x', defaultOpen: true, children: createElement('p', null, 'the box') }),
    )
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('aria-controls=')
    expect(html).toContain('the box')
    expect(html).not.toContain('data-option-summary')
  })

  test('opened by hand, a group is kept open for the next item', () => {
    useOptionGroups.getState().setOpen({ id: 'item.rotate', open: true })
    expect(useOptionGroups.getState().saved).toEqual({ 'item.rotate': true })
  })

  test('a colour summary names the colour in words, not only a dot', () => {
    expect(renderToStaticMarkup(createElement(ColourSummary, { color: '#1f2a44' }))).toContain('Navy')
  })
})

describe('InfoTip', () => {
  test('a 44px button named for what it explains, closed until tapped or hovered', () => {
    const html = renderToStaticMarkup(createElement(InfoTip, { label: 'Printed size', children: 'How big it prints.' }))
    expect(html).toContain('aria-label="About Printed size"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('size-11')
    expect(html).not.toContain('How big it prints.')
  })
})

describe('ColourChoice (one colour control)', () => {
  test('the colour in use joins the grid when it is not a house colour, then recents, without repeats', () => {
    expect(extraSwatches({ current: '#123456', presets: INK_COLORS, recents: ['#123456', '#abcdef', '#1A1C22', '#000001'] })).toEqual([
      { color: '#123456', kind: 'current' },
      { color: '#abcdef', kind: 'recent' },
      { color: '#000001', kind: 'recent' },
    ])
  })

  test('a house colour in use adds nothing; recents are capped', () => {
    const recents = ['#000001', '#000002', '#000003', '#000004', '#000005', '#000006']
    expect(extraSwatches({ current: '#1a1c22', presets: INK_COLORS, recents, limit: 4 })).toHaveLength(4)
  })

  test('a colour reads by name and code', () => {
    expect(colourLabel({ color: '#1f2a44' })).toBe('Navy · #1F2A44')
  })

  test('swatches, any colour and the hex toggle are 44px buttons in one grid; the hex waits behind its toggle', () => {
    const html = renderToStaticMarkup(createElement(ColourChoice, { label: 'Brush colour', value: '#1f2a44', onChange: () => {} }))
    expect(html).toContain('aria-label="Brush colour"')
    expect(html).toContain('aria-label="Navy" aria-pressed="true"')
    expect(html).toContain('aria-label="Brush colour: picker"')
    expect(html).toContain('aria-label="Brush colour: hex code" aria-expanded="false"')
    expect(html).not.toContain('Brush colour: hex"')
    expect(html.match(/size-11/g)?.length).toBeGreaterThanOrEqual(INK_COLORS.length + 2)
  })
})
