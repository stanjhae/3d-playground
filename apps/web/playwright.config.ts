import { type PlaywrightTestConfig, defineConfig, devices } from '@playwright/test'

/**
 * Browser journey tests (Q04 #189). Local by default: starts the dev
 * server with sign-in required against the local Supabase stack. Point
 * `E2E_BASE_URL` at a deployed environment to run the same suite there.
 *
 * `E2E_SERVER=preview` tests the production build instead (`pnpm build`,
 * then `pnpm preview`), as CI does. A dev server still starts beside it
 * for the few tests that drive the app's own modules (`@dev-server`).
 * `E2E_WEBKIT=1` adds the WebKit smoke project. See docs/e2e.md.
 */

// Each checkout can pick its own port; a server already on it is never
// reused, so a run can't silently test another worktree's code.
const PORT = Number(process.env.E2E_PORT ?? 5199)
const DEV_PORT = PORT + 1
const PREVIEW = process.env.E2E_SERVER === 'preview' && !process.env.E2E_BASE_URL
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`
const devURL = `http://localhost:${DEV_PORT}`

// Tests tagged `@dev-server` import `/src/...` in the page, which only the
// Vite dev server serves. With a preview build they move to `dev-modules`.
const DEV_ONLY = /@dev-server/

// Touch and iPad cover input and layout, not every journey (A6, A7).
// One per line, in alphabetical order, so two branches adding a spec don't collide.
const TOUCH_SPECS = [
  'avatar-panel.spec.ts',
  'blend.spec.ts',
  'colour-palette.spec.ts',
  'dark-theme.spec.ts',
  'figure-drape.spec.ts',
  'gradient.spec.ts',
  'hoodie-print.spec.ts',
  'landing-demo.spec.ts',
  'mixed-print.spec.ts',
  'patterns-step.spec.ts',
  'phone-stage.spec.ts',
  'publish-step.spec.ts',
  'save-exit.spec.ts',
  'selection-frame.spec.ts',
  'centre-snap.spec.ts',
  'sketch-editor.spec.ts',
  'smoke.spec.ts',
  'suit-print.spec.ts',
  'tailored-print.spec.ts',
  'tee-print.spec.ts',
  'touch.spec.ts',
  'trim-pick-3d.spec.ts',
  'zip-jacket.spec.ts',
]

/** Hints start hidden, as after "Hide all hints": they would sit over the controls a test drives. `signIn({ hints: true })` brings them back. */
/**
 * Hints dismissed, the option groups open, and the Layers dock held open: opening Graphics folds it
 * the first time (collaborator, 5 Dec), which would hide the layer rows most
 * specs read. `studio-chrome.spec.ts` starts from a fresh device instead.
 */
function storageFor({ url }: { url: string }) {
  return {
    cookies: [],
    origins: [
      {
        origin: new URL(url).origin,
        localStorage: [
          { name: 'flp-hints-dismissed', value: '["all"]' },
          { name: 'flv.studio.layersDock', value: 'open' },
          // Every option group open (client mockups, 11 Dec), as the dock is: most specs drive their controls.
          // `option-groups.spec.ts` starts from a fresh device to check what a first visit sees.
          { name: 'flv.studio.optionGroups', value: '{"*":true}' },
        ],
      },
    ],
  }
}

// Shape sliders beyond the tee, the M6 fabrics, fabric import, the mood board (a pro tool), the virtual shoot (a pilot), the AI suggestion and the community (comments, follows) are off in production until the owner
// turns them on; the suite drives them (the AI route itself is mocked in the browser, so no request leaves for
// Anthropic). FLP_COMMUNITY turns the community routes on in the dev API.
/** Every feature flag the app reads, with the browser and server halves listed separately where both exist. */
const FLAG_KEYS = [
  'VITE_SHAPE_ALL_GARMENTS',
  'VITE_AI_ASSIST',
  'VITE_COMMUNITY',
  'FLP_COMMUNITY',
  'VITE_MORE_FABRICS',
  'VITE_FABRIC_IMPORT',
  'VITE_FLP_MOOD_BOARD',
  'VITE_FLP_TRIMS',
  'VITE_FLP_SKETCH',
  'VITE_FLP_PAPER_CAPTURE',
  'VITE_FLP_MATCHUPS',
  'VITE_FLP_PATTERN_BUILD',
  'VITE_FLP_PATTERN_IMPORT',
  'VITE_FLP_SHOOT',
  // On unless set to false (round drape body, engine 3): `off` drapes on the
  // flat body (engine 2), so a flag-off run still covers it.
  'VITE_FLP_ROUND_DRAPE',
  // Taken away on beta (client review, 17 Dec): see HELD_BACK below.
  'VITE_FLP_LANDING_DEMO',
  'VITE_FLP_STRAIN_MAP',
  'VITE_FLP_FIGURE_DRAPE',
] as const
type FlagKey = (typeof FLAG_KEYS)[number]

/** Every flag set explicitly, so nothing leaks in from the shell or an .env file. */
function flagsOn(on: readonly FlagKey[]) {
  return Object.fromEntries(FLAG_KEYS.map((key) => [key, on.includes(key) ? 'true' : 'false'])) as Record<FlagKey, string>
}

/**
 * What beta runs with today (docs/decisions.md): shape sliders beyond
 * the tee, community, fabric import, Draw a garment with paper capture, This or that, the
 * virtual shoot, trims, and Pattern build with pattern import on;
 * the AI suggestion off. Update this
 * when the owner changes a flag in Vercel Production, and record it there too.
 */
const BETA_FLAGS_ON: readonly FlagKey[] = [
  'VITE_SHAPE_ALL_GARMENTS',
  'VITE_COMMUNITY',
  'FLP_COMMUNITY',
  'VITE_FABRIC_IMPORT',
  'VITE_FLP_SKETCH',
  'VITE_FLP_MATCHUPS',
  'VITE_FLP_SHOOT',
  'VITE_FLP_TRIMS',
  'VITE_FLP_PAPER_CAPTURE',
  'VITE_FLP_PATTERN_BUILD',
  'VITE_FLP_PATTERN_IMPORT',
  // Unset on beta, which is on since the 14 Dec default.
  'VITE_FLP_ROUND_DRAPE',
  // Unset on beta, which is on since the 20 Dec default.
  'VITE_FLP_FIGURE_DRAPE',
]

/**
 * `E2E_FLAGS` picks the flags the app under test is built with: `all` (the
 * default, so the suite can drive every feature but those held back),
 * `every` (those too), `beta` (what beta ships), or `off` (a fresh
 * deployment). All come from FLAG_KEYS, so a new flag can't be left out of
 * one.
 */
/**
 * Features the owner turned off on beta to take them away, not features
 * still to switch on (client review, 17 Dec: the landing's Live Demo, the
 * strain map). The default run leaves them off, as beta does, so the suite
 * by default proves what beta shows rather than passing with them on; their
 * own specs skip, saying so.
 * `E2E_FLAGS=every` turns them all on, to run those specs.
 */
const HELD_BACK: readonly FlagKey[] = ['VITE_FLP_LANDING_DEMO', 'VITE_FLP_STRAIN_MAP']

const FLAG_PROFILES: Record<string, Record<FlagKey, string>> = {
  all: flagsOn(FLAG_KEYS.filter((key) => !HELD_BACK.includes(key))),
  every: flagsOn(FLAG_KEYS),
  beta: flagsOn(BETA_FLAGS_ON),
  off: flagsOn([]),
}
const flagProfile = process.env.E2E_FLAGS ?? 'all'

if (!FLAG_PROFILES[flagProfile]) {
  throw new Error(`E2E_FLAGS must be one of ${Object.keys(FLAG_PROFILES).join(', ')}`)
}

// Specs gate on these too (e.g. `sketch.spec.ts` skips when Draw a garment
// is off), so they see what the app under test was built with, not the shell.
Object.assign(process.env, FLAG_PROFILES[flagProfile])

const appEnv = {
  VITE_FLP_REQUIRE_AUTH: 'true',
  VITE_FLP_CONTACT_EMAIL: 'alpha@example.test',
  // Concept-only features stay off in every profile (docs/claims-audit.md).
  VITE_FLP_CONCEPT: 'false',
  // The buying questions after a vote stay off, as in the consumer version (growth-loop.spec.ts checks it).
  VITE_FLP_BUY_INTENT: 'false',
  ...FLAG_PROFILES[flagProfile],
}

const devServer = ({ port }: { port: number }) => ({
  command: `pnpm dev --port ${port} --strictPort`,
  url: `http://localhost:${port}`,
  env: appEnv,
  reuseExistingServer: false,
  timeout: 120_000,
})

function webServer(): PlaywrightTestConfig['webServer'] {
  if (process.env.E2E_BASE_URL) {
    return undefined
  }

  if (!PREVIEW) {
    return devServer({ port: PORT })
  }

  return [
    {
      // The build reads the same VITE_* values the dev server would.
      command: `pnpm build && pnpm preview --port ${PORT} --strictPort`,
      url: baseURL,
      env: appEnv,
      reuseExistingServer: false,
      timeout: 300_000,
    },
    devServer({ port: DEV_PORT }),
  ]
}

const projects: PlaywrightTestConfig['projects'] = [
  {
    name: 'chromium',
    testIgnore: ['touch.spec.ts'],
    grepInvert: PREVIEW ? DEV_ONLY : undefined,
    use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
  },
  {
    // A touch phone-sized Chromium: CDP touch emulation, coarse pointer.
    name: 'chromium-touch',
    testMatch: TOUCH_SPECS,
    grepInvert: PREVIEW ? DEV_ONLY : undefined,
    use: { ...devices['Pixel 7'] },
  },
  {
    // iPad Pro 11 size and touch in Chromium (WebKit's own run is the smoke below).
    name: 'ipad',
    testMatch: TOUCH_SPECS,
    grepInvert: PREVIEW ? DEV_ONLY : undefined,
    use: {
      ...devices['Desktop Chrome'],
      viewport: devices['iPad Pro 11'].viewport,
      deviceScaleFactor: devices['iPad Pro 11'].deviceScaleFactor,
      userAgent: devices['iPad Pro 11'].userAgent,
      isMobile: true,
      hasTouch: true,
    },
  },
]

if (PREVIEW) {
  projects.push({
    name: 'dev-modules',
    grep: DEV_ONLY,
    testIgnore: ['touch.spec.ts'],
    use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, baseURL: devURL, storageState: storageFor({ url: devURL }) },
  })
  projects.push({
    // The touch specs' own `@dev-server` tests, on the phone.
    name: 'dev-modules-touch',
    grep: DEV_ONLY,
    testMatch: TOUCH_SPECS,
    use: { ...devices['Pixel 7'], baseURL: devURL, storageState: storageFor({ url: devURL }) },
  })
}

if (process.env.E2E_WEBKIT) {
  // Non-blocking in CI until WebGL2 is proven in WebKit on Linux.
  projects.push({ name: 'webkit-smoke', testMatch: ['smoke.spec.ts'], use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 } } })
}

export default defineConfig({
  testDir: 'e2e',
  // One account per test; tests in a file share nothing but the server.
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  // Baselines per OS: CI's are Linux; a Mac run writes its own beside them.
  snapshotPathTemplate: '{testDir}/__screenshots__/{platform}/{projectName}/{testFilePath}/{arg}{ext}',
  use: {
    baseURL,
    // `signIn({ pro: false })` and `guided.spec.ts` cover Guided.
    storageState: storageFor({ url: baseURL }),
    trace: 'retain-on-failure',
    viewport: { width: 1280, height: 800 },
  },
  projects,
  webServer: webServer(),
})
