import * as THREE from 'three'
import { describe, expect, test } from 'vitest'

import { R3F_CATALOGUE, catalogueExtendCall } from './three-catalogue'

/**
 * The trimmed React Three Fiber catalogue (see three-catalogue.ts): every
 * three.js element the app renders, itself or through drei, must be in it,
 * or that element fails at runtime in the build.
 */

const SOURCES = import.meta.glob<string>(['../**/*.tsx', '!../**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

/**
 * SVG elements whose names are also three.js classes. Here they are always
 * SVG (the pattern editor's lines and paths); R3F's own convention for a
 * three.js `Line` is `<threeLine>`, which the scan does read.
 */
const SVG_NAMES = new Set(['line', 'path'])

const PREFIX = /^three(?=[A-Z])/

/** The class an R3F element names, as R3F's `getTarget` resolves it, or null for a non-three element. */
function threeClass({ element }: { element: string }) {
  const name = element.replace(PREFIX, '')
  const pascal = name.charAt(0).toUpperCase() + name.slice(1)

  if (element === 'primitive' || (!PREFIX.test(element) && SVG_NAMES.has(element))) {
    return null
  }

  return typeof (THREE as Record<string, unknown>)[pascal] === 'function' ? pascal : null
}

/** Lowercase JSX tags in TSX source. */
function jsxElements({ source }: { source: string }) {
  return [...source.matchAll(/<([a-z][A-Za-z0-9]*)[\s/>]/g)].map((match) => match[1]!)
}

/** Elements drei renders with `React.createElement("mesh", ...)` in its build. */
function createElementNames({ source }: { source: string }) {
  return [...source.matchAll(/createElement\("([a-z][A-Za-z0-9]*)"/g)].map((match) => match[1]!)
}

/** drei's build: its entry and each component's own file. */
const DREI = import.meta.glob<string>(['/node_modules/@react-three/drei/index.js', '/node_modules/@react-three/drei/{core,web}/*.js'], {
  query: '?raw',
  import: 'default',
  eager: true,
})
const DREI_ROOT = '/node_modules/@react-three/drei/'

/** The drei build file behind each drei component the app imports. */
function dreiFiles() {
  const names = new Set<string>()

  for (const source of Object.values(SOURCES)) {
    for (const match of source.matchAll(/import\s*\{([^}]+)\}\s*from\s*'@react-three\/drei'/g)) {
      for (const name of match[1]!.split(',')) {
        names.add(name.trim())
      }
    }
  }

  // drei's entry re-exports each component from its own file.
  const index = DREI[`${DREI_ROOT}index.js`] ?? ''

  return [...names].filter(Boolean).map((name) => {
    const file = [...index.matchAll(/export\s*\{([^}]+)\}\s*from\s*'([^']+)'/g)].find((match) =>
      match[1]!.split(',').some((exported: string) => exported.trim() === name),
    )?.[2]

    if (!file) {
      throw new Error(`No drei build file for ${name}`)
    }

    const source = DREI[DREI_ROOT + file.replace(/^\.\//, '')]

    if (source === undefined) {
      throw new Error(`drei's ${file} was not read`)
    }

    return { name, source }
  })
}

describe('R3F_CATALOGUE', () => {
  test('lists only real three.js classes', () => {
    for (const name of R3F_CATALOGUE) {
      expect(typeof (THREE as Record<string, unknown>)[name], name).toBe('function')
    }
  })

  test('covers every three.js element in the app source', () => {
    const missing = new Set<string>()

    for (const [file, source] of Object.entries(SOURCES)) {
      for (const element of jsxElements({ source })) {
        const name = threeClass({ element })

        if (name && !(R3F_CATALOGUE as readonly string[]).includes(name)) {
          missing.add(`${name} (<${element}> in ${file})`)
        }
      }
    }

    expect([...missing]).toEqual([])
  })

  test('covers every three.js element the drei components we use render', () => {
    const missing = new Set<string>()

    for (const { name: component, source } of dreiFiles()) {
      for (const element of createElementNames({ source })) {
        const name = threeClass({ element })

        if (name && !(R3F_CATALOGUE as readonly string[]).includes(name)) {
          missing.add(`${name} (in drei's ${component})`)
        }
      }
    }

    expect([...missing]).toEqual([])
  })

  test('is not padded with classes nothing renders', () => {
    const used = new Set<string>()

    for (const source of Object.values(SOURCES)) {
      for (const element of jsxElements({ source })) {
        used.add(threeClass({ element }) ?? '')
      }
    }

    for (const { source } of dreiFiles()) {
      for (const element of createElementNames({ source })) {
        used.add(threeClass({ element }) ?? '')
      }
    }

    expect(R3F_CATALOGUE.filter((name) => !used.has(name))).toEqual([])
  })
})

describe('catalogueExtendCall', () => {
  test('names each class off the namespace import', () => {
    expect(catalogueExtendCall({ classes: ['Group', 'Mesh'] })).toBe('extend({ Group: THREE.Group, Mesh: THREE.Mesh })')
  })
})
