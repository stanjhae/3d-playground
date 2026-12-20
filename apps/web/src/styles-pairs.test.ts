import { compile } from 'tailwindcss'
import { describe, expect, it } from 'vitest'

// Vitest empties CSS imports, so the stylesheet is read from disk.
const { readFileSync } = (await import(
  // @ts-expect-error Node built-in; tests run in Vitest, not the browser bundle
  'node:fs'
)) as { readFileSync: (path: URL, encoding: 'utf8') => string }
const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8')
const sources = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.test.*'], { query: '?raw', import: 'default', eager: true })

/**
 * Every fill and word colour written together in a component reads at 4.5:1
 * in both themes, resolved the way the page resolves them: Tailwind compiles
 * the classes against our own `@theme`, and each variable they name is looked
 * up in the light or the dark set. `text-flv-paper` on `bg-flv-ink` was
 * near-black on grey in dark (Dec 2026): its dark value sat in a variable
 * `@theme` never declared, so no utility read it, and a check of the
 * variable's own value passed.
 *
 * It sees solid fills and words in one class string. Words over a parent's
 * fill are for axe, in `e2e/dark-theme.spec.ts` and `e2e/dark-pattern.spec.ts`.
 */

function body(marker: string) {
  const start = css.indexOf(marker)
  expect(start, marker).toBeGreaterThanOrEqual(0)
  return css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start))
}

function variables(text: string) {
  return Object.fromEntries([...text.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]))
}

const THEME = body('@theme {')
const light: Record<string, string> = { '--color-white': '#fff', '--color-black': '#000', ...variables(THEME) }
const darkOnly = variables(body('@media (prefers-color-scheme: dark) {\n  :root {'))
const themes = { light, dark: { ...light, ...darkOnly } }

/** Not words: the faint outline of a garment still to come (`PlannedGlyph`). */
const DRAWN = ['text-flv-line on bg-flv-paper']

type Pair = { fill: string; words: string; where: string }

/** Each solid fill with the words on it, in every state (`hover:`, `peer-checked:`) a class string gives either. */
function pairs() {
  const found = new Map<string, Pair>()

  for (const [file, source] of Object.entries(sources)) {
    for (const [, , text] of source.matchAll(/(['"`])((?:(?!\1)[^\n\\])*)\1/g)) {
      const states = new Map<string, { fill?: string; words?: string }>()

      for (const token of text.split(/\s+/)) {
        const match = /^((?:[\w/[\]=-]+:)*)(bg|text)-(white|black|flv-[a-z-]+)$/.exec(token)

        if (match) {
          const state = states.get(match[1]) ?? {}
          state[match[2] === 'bg' ? 'fill' : 'words'] = `${match[2]}-${match[3]}`
          states.set(match[1], state)
        }
      }

      const rest = states.get('') ?? {}

      for (const [variant, state] of states) {
        // A drawn bar (`before:bg-flv-accent`) has no words on it.
        if (/(before|after):/.test(variant)) {
          continue
        }

        const fill = state.fill ?? rest.fill
        const words = state.words ?? rest.words

        if (fill && words && !DRAWN.includes(`${words} on ${fill}`)) {
          const key = `${words} on ${fill}`
          found.set(key, { fill, words, where: [found.get(key)?.where, file].filter(Boolean).join(', ') })
        }
      }
    }
  }

  return found
}

function luminance(hex: string) {
  const digits = hex.slice(1)
  const full = digits.length === 3 ? [...digits].map((digit) => digit + digit).join('') : digits
  const [r, g, b] = [0, 2, 4].map((at) => {
    const c = Number.parseInt(full.slice(at, at + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (high + 0.05) / (low + 0.05)
}

const found = pairs()
const compiled = (
  await compile(`@theme { --color-white: #fff; --color-black: #000; ${THEME} }\n@tailwind utilities;`)
).build([...new Set([...found.values()].flatMap(({ fill, words }) => [fill, words]))])

/** The colour a utility paints in a theme, through the variable Tailwind gave it. */
function painted({ utility, theme }: { utility: string; theme: Record<string, string> }) {
  const variable = new RegExp(`\\.${utility} \\{\\s*(?:background-)?color: var\\((--[\\w-]+)\\)`).exec(compiled)?.[1]
  const colour = variable ? theme[variable] : undefined
  expect(colour, `${utility} reads ${variable}`).toMatch(/^#([\da-f]{3}|[\da-f]{6})$/i)
  return colour!
}

describe('words on fills', () => {
  it('finds the pairs the app uses', () => {
    expect([...found.keys()]).toEqual(expect.arrayContaining(['text-flv-paper on bg-flv-ink', 'text-white on bg-flv-ink', 'text-white on bg-flv-accent', 'text-flv-ink on bg-white']))
  })

  for (const [name, theme] of Object.entries(themes)) {
    it(`read at 4.5:1 in ${name}`, () => {
      const failing = [...found].flatMap(([key, { fill, words, where }]) => {
        const ratio = contrast(painted({ utility: fill, theme }), painted({ utility: words, theme }))
        return ratio < 4.5 ? [`${key}: ${ratio.toFixed(2)}:1 (${where})`] : []
      })
      expect(failing).toEqual([])
    })
  }

  it('every dark value belongs to a variable @theme declares, or no utility reads it', () => {
    expect(Object.keys(darkOnly).filter((name) => !(name in light))).toEqual([])
  })
})
