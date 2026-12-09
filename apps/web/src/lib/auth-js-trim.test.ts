// The files vite.config.ts transforms, as installed.
import ADMIN from '@supabase/auth-js/dist/module/GoTrueAdminApi.js?raw'
import CLIENT from '@supabase/auth-js/dist/module/GoTrueClient.js?raw'
import { describe, expect, test } from 'vitest'

import { GOTRUE_ADMIN_UNUSED_METHODS, GOTRUE_UNUSED_METHODS, stubAuthMethods } from './auth-js-trim'

/**
 * The auth-js methods vite.config.ts leaves out of the browser build (see
 * auth-js-trim.ts): each must exist once in the installed auth-js, nothing
 * kept may call one, and no browser code may call one.
 */

/** Every non-test source file, without the Node-only integration harness (supabase-js on the server). */
const SOURCES = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}', '!../**/integration-harness.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

/** Calls into a stubbed method left in code that runs, ignoring comments and the constructor's `.bind(this)`. */
function callsLeft({ code, methods }: { code: string; methods: readonly string[] }) {
  const found: string[] = []

  for (const line of code.split('\n')) {
    const trimmed = line.trim()

    if (trimmed.startsWith('*') || trimmed.startsWith('/*') || trimmed.startsWith('//') || line.includes('.bind(this)')) {
      continue
    }

    for (const method of methods) {
      if (new RegExp(`\\.${method}\\b`).test(line) && !new RegExp(`^\\s*(async )?${method}\\(\\) \\{ flvLeftOut`).test(line)) {
        found.push(`${method}: ${trimmed}`)
      }
    }
  }

  return found
}

describe('auth-js trim', () => {
  test('every method left out exists once, and the stubbed classes keep no call into one', () => {
    const client = stubAuthMethods({ code: CLIENT, file: 'GoTrueClient', methods: GOTRUE_UNUSED_METHODS })
    const admin = stubAuthMethods({ code: ADMIN, file: 'GoTrueAdminApi', methods: GOTRUE_ADMIN_UNUSED_METHODS })

    expect(callsLeft({ code: client, methods: GOTRUE_UNUSED_METHODS })).toEqual([])
    expect(callsLeft({ code: admin, methods: GOTRUE_ADMIN_UNUSED_METHODS })).toEqual([])
    // What the site does call stays whole.
    for (const kept of ['signInWithOtp', 'verifyOtp', 'getSession', 'onAuthStateChange', 'refreshSession', 'signOut', '_initialize']) {
      expect(client).toMatch(new RegExp(`^    (async )?${kept}\\(.*\\{\\s*$`, 'm'))
    }
    expect(admin).toMatch(/^ {4}async signOut\(jwt/m)
  })

  test('a method that moved fails loudly', () => {
    expect(() => stubAuthMethods({ code: CLIENT, file: 'GoTrueClient', methods: ['noSuchMethod'] })).toThrow(/0 methods named noSuchMethod/)
  })

  test('browser code calls no auth method left out', () => {
    const left = new Set<string>(GOTRUE_UNUSED_METHODS)
    const calls: string[] = []

    for (const [path, source] of Object.entries(SOURCES)) {
      for (const match of source.matchAll(/\.auth\.(?!admin\.)(\w+)\(/g)) {
        if (left.has(match[1]!)) {
          calls.push(`${path}: ${match[1]}`)
        }
      }
    }

    expect(calls).toEqual([])
  })
})
