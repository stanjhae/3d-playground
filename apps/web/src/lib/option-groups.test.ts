import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, test } from 'vitest'

import { colourLabel, ColourChoice } from '../components/editor/ColourChoice'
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
  test('a colour reads by name and code', () => {
    expect(colourLabel({ color: '#1f2a44' })).toBe('Navy · #1F2A44')
  })

  test('44px swatches in one grid with one tab stop; any colour waits behind "More colours"', () => {
    const html = renderToStaticMarkup(createElement(ColourChoice, { label: 'Brush colour', value: '#1f2a44', onChange: () => {} }))
    expect(html).toContain('aria-label="Brush colour"')
    expect(html).toContain('aria-label="Navy" aria-pressed="true"')
    expect(html).toContain('aria-label="Brush colour: more colours"')
    expect(html).not.toContain('Brush colour: hex"')
    expect(html).not.toContain('type="color"')
    expect(html.match(/size-11/g)?.length).toBeGreaterThanOrEqual(INK_COLORS.length + 2)
    expect(html.match(/tabindex="0"/g)).toHaveLength(1)
    // No eyedropper in this browser: nothing is said about it.
    expect(html).not.toContain('pick from screen')
  })
})
