import { describe, expect, it } from 'vitest'

import appShell from '../index.html?raw'

// Vitest empties CSS imports, so the stylesheet is read from disk.
const { readFileSync } = (await import(
  // @ts-expect-error Node built-in; tests run in Vitest, not the browser bundle
  'node:fs'
)) as { readFileSync: (path: URL, encoding: 'utf8') => string }
const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8')

/**
 * The dark theme's colours (styles.css), held to WCAG 2.2 AA: 4.5:1 for
 * words, 3:1 for a control's edge and the focus ring. And the light islands
 * (the drawing pad, the flat canvas, the colour tray) must carry exactly the
 * light theme's values, or a colour would read differently there.
 */

/** The custom properties declared in the first block that follows `marker`. */
function block(marker: string) {
  const start = css.indexOf(marker)
  expect(start, marker).toBeGreaterThanOrEqual(0)
  const open = css.indexOf('{', start)
  const close = css.indexOf('}', open)
  return Object.fromEntries([...css.slice(open + 1, close).matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]))
}

const light = block('@theme {')
const dark = block('@media (prefers-color-scheme: dark) {\n  :root {')
const island = block('[data-light-surface]\n    ) {\n    --color-flv-paper')

function rgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '')
  return [0, 2, 4].map((at) => Number.parseInt(value.slice(at, at + 2), 16)) as [number, number, number]
}

function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map((value) => {
    const c = value / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (high + 0.05) / (low + 0.05)
}

describe('dark theme', () => {
  const page = dark['--color-flv-paper']
  const panel = dark['--background-color-white']
  const soft = dark['--color-flv-soft']
  const grounds = { page, panel, soft }

  it('is declared for both schemes', () => {
    expect(css).toMatch(/:root\s*{\s*color-scheme:\s*light dark;/)
    expect(appShell).toContain('<meta name="color-scheme" content="light dark" />')
  })

  for (const [name, ground] of Object.entries(grounds)) {
    it(`words read at 4.5:1 on the ${name}`, () => {
      expect(contrast(dark['--color-flv-ink'], ground)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(dark['--color-flv-muted'], ground)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(dark['--color-flv-accent'], ground)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(dark['--color-flv-flare-ink'], ground)).toBeGreaterThanOrEqual(4.5)
    })

    it(`field edges and the focus ring reach 3:1 on the ${name}`, () => {
      expect(contrast(dark['--color-flv-field-line'], ground)).toBeGreaterThanOrEqual(3)
      expect(contrast(dark['--color-flv-accent'], ground)).toBeGreaterThanOrEqual(3)
      expect(contrast(dark['--color-flv-ink'], ground)).toBeGreaterThanOrEqual(3)
    })
  }

  it('keeps white words readable on the accent and on an ink fill', () => {
    expect(contrast('#ffffff', dark['--background-color-flv-accent'])).toBeGreaterThanOrEqual(4.5)
    expect(contrast('#ffffff', dark['--background-color-flv-ink'])).toBeGreaterThanOrEqual(4.5)
    expect(contrast(dark['--text-color-flv-paper'], dark['--background-color-flv-ink'])).toBeGreaterThanOrEqual(4.5)
  })

  it('gives the light islands the light theme, value for value', () => {
    for (const [name, value] of Object.entries(island)) {
      if (name === '--text-color-flv-paper') {
        expect(value).toBe(light['--color-flv-paper'])
        continue
      }

      expect(light[name], name).toBe(value)
    }

    // Every colour the dark theme changes is put back on the islands.
    for (const name of Object.keys(dark)) {
      if (name.startsWith('--color-flv-') || name.startsWith('--background-color-')) {
        expect(island, name).toHaveProperty(name)
      }
    }
  })
})
