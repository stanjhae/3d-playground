import { type Browser, type BrowserContextOptions, type Page, expect, test } from '@playwright/test'

import { deleteAccounts, expectSaved, newEmail, publishWithPlaceholders, signIn } from './helpers'

/**
 * Page speed on a phone (P4, 6 Dec): LCP, CLS, TBT, INP and bytes over the
 * wire for the landing, Vote, a share page and the studio, each from a
 * cold cache in the production build. Throttling is Lighthouse's mobile
 * preset applied by DevTools: a 412×823 phone, 150 ms round trips,
 * 1.6 Mbit/s down, 750 kbit/s up, and the CPU slowed 4×.
 *
 * - LCP and CLS come from the Performance API (largest-contentful-paint,
 *   layout-shift), read after the page has been quiet for a few seconds.
 *   CLS is the largest session window, as web-vitals counts it.
 * - TBT adds up each long task's time over 50 ms from first contentful
 *   paint until then, as Lighthouse does to its interactive time.
 * - INP is the slowest Event Timing entry for one tap on the page's
 *   heading (or its middle) after load.
 *
 * A measurement, not a check: it runs only with `E2E_PERF=1` and prints a
 * table for a PR. `E2E_PAGE_SPEED_BUDGET=1` asserts the targets: LCP under 2.5 s
 * and CLS under 0.1 on the public pages (/, /vote, /s/<slug>). Each page
 * loads `E2E_PERF_RUNS` times (default 3) and the median is reported.
 */

test.skip(!process.env.E2E_PERF, 'set E2E_PERF=1 to measure')
test.skip(
  process.env.E2E_SERVER !== 'preview' && !process.env.E2E_BASE_URL,
  'Needs the production build: E2E_SERVER=preview, or E2E_BASE_URL',
)

const RUNS = Number(process.env.E2E_PERF_RUNS ?? 3)

/** Lighthouse's mobile defaults (moto g power, Slow 4G, 4× CPU). */
const PHONE: BrowserContextOptions = {
  viewport: { width: 412, height: 823 },
  deviceScaleFactor: 1.75,
  isMobile: true,
  hasTouch: true,
  userAgent:
    'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
}
const NETWORK = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 }
const CPU_SLOWDOWN = 4
/** How long a page must go without a new long task, layout shift or request before it's read. */
const QUIET_MS = 3_000

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

type Vitals = { lcp: number; lcpElement: string; cls: number; tbt: number; fcp: number; inp: number; kib: number; requests: number }

/** Installed before any page script: buffers the entries the vitals are read from. */
function observeVitals() {
  const store = {
    lcp: 0,
    lcpElement: '',
    fcp: 0,
    shifts: [] as Array<{ time: number; value: number }>,
    longTasks: [] as Array<{ start: number; duration: number }>,
    events: [] as number[],
    lastActivity: 0,
  }
  Object.assign(window, { __vitals: store })
  const watch = (type: string, onEntry: (entry: PerformanceEntry) => void, extra: Record<string, unknown> = {}) => {
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          onEntry(entry)
        }
      }).observe({ type, buffered: true, ...extra })
    } catch {
      // Not supported in this browser.
    }
  }
  watch('largest-contentful-paint', (entry) => {
    const lcp = entry as PerformanceEntry & { element?: Element | null }
    store.lcp = lcp.startTime
    const element = lcp.element
    store.lcpElement = element
      ? `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}${element.getAttribute('data-testid') ? `[${element.getAttribute('data-testid')}]` : ''} "${(element.textContent ?? element.getAttribute('src') ?? '').trim().slice(0, 40)}"`
      : ''
    store.lastActivity = performance.now()
  })
  watch('paint', (entry) => {
    if (entry.name === 'first-contentful-paint') {
      store.fcp = entry.startTime
    }
  })
  watch('layout-shift', (entry) => {
    const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean }
    if (!shift.hadRecentInput) {
      store.shifts.push({ time: shift.startTime, value: shift.value })
      store.lastActivity = performance.now()
    }
  })
  watch('longtask', (entry) => {
    store.longTasks.push({ start: entry.startTime, duration: entry.duration })
    store.lastActivity = performance.now()
  })
  watch(
    'event',
    (entry) => {
      if ((entry as PerformanceEntry & { interactionId?: number }).interactionId) {
        store.events.push(entry.duration)
      }
    },
    { durationThreshold: 16 },
  )
}

type VitalsStore = {
  lcp: number
  lcpElement: string
  fcp: number
  shifts: Array<{ time: number; value: number }>
  longTasks: Array<{ start: number; duration: number }>
  events: number[]
  lastActivity: number
}

/** CLS as web-vitals counts it: the largest burst of shifts less than 1 s apart, within 5 s. */
function largestSessionWindow({ shifts }: { shifts: Array<{ time: number; value: number }> }) {
  let best = 0
  let current = 0
  let first = 0
  let last = 0

  for (const shift of shifts) {
    if (current > 0 && shift.time - last < 1_000 && shift.time - first < 5_000) {
      current += shift.value
    } else {
      current = shift.value
      first = shift.time
    }
    last = shift.time
    best = Math.max(best, current)
  }

  return best
}

/** Loads `path` cold on a throttled phone and reads its vitals. */
async function measure({
  browser,
  path,
  storageState,
  ready,
}: {
  browser: Browser
  path: string
  storageState?: BrowserContextOptions['storageState']
  ready: (page: Page) => Promise<void>
}): Promise<Vitals> {
  const context = await browser.newContext({ ...PHONE, storageState })
  const page = await context.newPage()
  await page.addInitScript(observeVitals)
  const cdp = await context.newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp.send('Network.emulateNetworkConditions', NETWORK)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN })
  let bytes = 0
  let requests = 0
  let lastNetwork = Date.now()
  cdp.on('Network.loadingFinished', ({ encodedDataLength }) => {
    bytes += encodedDataLength
    requests += 1
    lastNetwork = Date.now()
  })

  await page.goto(path, { waitUntil: 'load', timeout: 60_000 })
  await ready(page)

  // Quiet: no request, long task, shift or new LCP candidate for QUIET_MS.
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    const sinceActivity = await page.evaluate(() => performance.now() - (window as unknown as { __vitals: VitalsStore }).__vitals.lastActivity)
    if (sinceActivity > QUIET_MS && Date.now() - lastNetwork > QUIET_MS) {
      break
    }
    await page.waitForTimeout(500)
  }

  const kib = bytes / 1024
  const requestCount = requests

  // One tap after load, for INP.
  const heading = page.getByRole('heading', { level: 1 }).first()
  const target = (await heading.isVisible().catch(() => false)) ? await heading.boundingBox() : null
  const viewport = page.viewportSize()!
  await page.touchscreen.tap(target ? target.x + Math.min(20, target.width / 2) : viewport.width / 2, target ? target.y + target.height / 2 : viewport.height / 2)
  await page.waitForTimeout(1_000)

  const store = await page.evaluate(() => (window as unknown as { __vitals: VitalsStore }).__vitals)

  // `E2E_PERF_TRACE=1`: when each request started and finished, to find what holds up LCP.
  if (process.env.E2E_PERF_TRACE) {
    const timeline = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map((entry) => `${Math.round(entry.startTime).toString().padStart(6)} → ${Math.round(entry.responseEnd).toString().padStart(6)} ms  ${entry.name.replace(location.origin, '')}`)
        .join('\n'),
    )
    console.log(`${path} (LCP ${Math.round(store.lcp)} ms, FCP ${Math.round(store.fcp)} ms):\n${timeline}`)
  }

  await context.close()

  return {
    lcp: store.lcp,
    lcpElement: store.lcpElement,
    fcp: store.fcp,
    cls: largestSessionWindow({ shifts: store.shifts }),
    tbt: store.longTasks.filter((task) => task.start >= store.fcp).reduce((sum, task) => sum + Math.max(0, task.duration - 50), 0),
    inp: Math.max(0, ...store.events),
    kib,
    requests: requestCount,
  }
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]!
}

/** A still as the studio publishes it: 480×600, JPEG at 0.72 (capture-still.ts), from a real look. */
async function realisticStill({ page }: { page: Page }) {
  return page.evaluate(async () => {
    const image = new Image()
    image.src = '/stills/look-midnight-silk.png'
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 480
    canvas.height = 600
    const context = canvas.getContext('2d')!
    context.fillStyle = '#f4f1ea'
    context.fillRect(0, 0, 480, 600)
    const scale = Math.min(480 / image.width, 600 / image.height)
    context.drawImage(image, (480 - image.width * scale) / 2, (600 - image.height * scale) / 2, image.width * scale, image.height * scale)
    const url = canvas.toDataURL('image/jpeg', 0.72)
    return url.slice(url.indexOf(',') + 1)
  })
}

test('public pages load fast on a throttled phone', async ({ page, browser }) => {
  test.setTimeout(30 * 60_000)
  const email = newEmail({ label: 'pagespeed' })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expect(page).toHaveURL(/\/create\?cloud=/)
  const title = page.getByRole('textbox', { name: 'Design name' })
  await title.fill('Page speed tee')
  await title.press('Enter')
  await expectSaved({ page })
  const createUrl = new URL(page.url())
  const still = await realisticStill({ page })
  const slug = await publishWithPlaceholders({ page, still })
  const signedIn = await page.context().storageState()

  const pages: Array<{ name: string; path: string; budget: boolean; signedIn?: boolean; ready: (page: Page) => Promise<void> }> = [
    {
      name: 'Landing /',
      path: '/',
      budget: true,
      ready: async (landing) => {
        await expect(landing.getByRole('heading', { level: 1 })).toBeVisible()
      },
    },
    {
      name: 'Vote /vote',
      path: '/vote',
      budget: true,
      ready: async (vote) => {
        await expect(vote.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30_000 })
      },
    },
    {
      name: 'Share /s/<slug>',
      path: `/s/${slug}`,
      budget: true,
      ready: async (share) => {
        await expect(share.getByRole('heading', { name: 'Page speed tee' })).toBeVisible({ timeout: 30_000 })
      },
    },
    {
      name: 'Studio /create',
      path: `${createUrl.pathname}${createUrl.search}`,
      budget: false,
      signedIn: true,
      ready: async (studio) => {
        await expect(studio.locator('canvas[data-engine]')).toBeVisible({ timeout: 60_000 })
      },
    },
  ]

  const rows: string[] = []
  const results: Array<{ name: string; budget: boolean; vitals: Vitals }> = []

  for (const entry of pages) {
    const runs: Vitals[] = []

    for (let run = 0; run < RUNS; run += 1) {
      runs.push(await measure({ browser, path: entry.path, storageState: entry.signedIn ? signedIn : undefined, ready: entry.ready }))
    }

    const vitals: Vitals = {
      lcp: median(runs.map((r) => r.lcp)),
      lcpElement: runs[0]!.lcpElement,
      fcp: median(runs.map((r) => r.fcp)),
      cls: median(runs.map((r) => r.cls)),
      tbt: median(runs.map((r) => r.tbt)),
      inp: median(runs.map((r) => r.inp)),
      kib: median(runs.map((r) => r.kib)),
      requests: median(runs.map((r) => r.requests)),
    }
    results.push({ name: entry.name, budget: entry.budget, vitals })
    rows.push(
      `| ${entry.name} | ${(vitals.fcp / 1000).toFixed(2)} s | ${(vitals.lcp / 1000).toFixed(2)} s | ${vitals.cls.toFixed(3)} | ${Math.round(vitals.tbt)} ms | ${Math.round(vitals.inp)} ms | ${Math.round(vitals.kib)} KiB / ${vitals.requests} | ${vitals.lcpElement.replaceAll('|', '/')} |`,
    )
    console.log(`${entry.name}: ${JSON.stringify(runs.map((r) => ({ lcp: Math.round(r.lcp), cls: Number(r.cls.toFixed(3)), tbt: Math.round(r.tbt), kib: Math.round(r.kib) })))}`)
  }

  const table = [
    `Median of ${RUNS} cold loads, 412×823 phone, 150 ms RTT, 1.6 Mbit/s, 4× CPU:`,
    '',
    '| Page | FCP | LCP | CLS | TBT | INP (one tap) | Transfer / requests | LCP element |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n')
  console.log(table)
  test.info().annotations.push({ type: 'page-speed', description: table })

  if (process.env.E2E_PAGE_SPEED_BUDGET) {
    for (const { name, budget, vitals } of results.filter((result) => result.budget)) {
      expect.soft(vitals.lcp, `${name} LCP, ms`).toBeLessThan(2_500)
      expect.soft(vitals.cls, `${name} CLS`).toBeLessThan(0.1)
      expect(budget).toBe(true)
    }
  }
})
