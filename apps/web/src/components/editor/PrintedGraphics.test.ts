import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'

import { PRINTED_GRAPHIC_IDS } from '../../lib/printed-graphics'
import { PrintedGraphics } from './PrintedGraphics'

test('Printed 2D shows its title and every printed pocket, button and zip, ready to mount', () => {
  const html = renderToStaticMarkup(createElement(PrintedGraphics))
  expect(html).toContain('Printed 2D')
  expect([...html.matchAll(/data-graphic-tile="([^"]+)"/g)].map((match) => match[1])).toEqual([...PRINTED_GRAPHIC_IDS])
})
