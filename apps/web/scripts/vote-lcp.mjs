// Measures /vote's largest contentful paint on a throttled phone and says
// where its time goes (docs/evidence/vote-lcp-2026-12-15.md).
//
//   node apps/web/scripts/vote-lcp.mjs https://beta.fashionleadervote.com 5
//   node apps/web/scripts/vote-lcp.mjs http://localhost:4173 5
//
// The profile is the page-speed spec's (e2e/page-speed.spec.ts): Lighthouse's
// mobile preset, a 412×823 phone at 1.75×, 150 ms round trips, 1.6 Mbit/s
// down, 750 kbit/s up, the CPU slowed 4×, a cold cache, signed out. Each run
// prints the LCP element and its phases as web.dev splits them: TTFB, load
// delay (document's first byte → the picture's request), load time (the
// picture's request → its last byte) and render delay (→ the paint), plus
// when the feed request and the entry script started and finished.
// `--json` prints one JSON line per run instead of the table; `--no-boot`
// blocks vote.html's boot script (src/lib/vote-boot-feed.ts), for the page
// as it loaded before it, from the same build.
import { chromium } from '@playwright/test'

const [base = 'http://localhost:4173', runsArg = '5', ...flags] = process.argv.slice(2)
const RUNS = Number(runsArg)
const JSON_OUT = flags.includes('--json')
const NO_BOOT = flags.includes('--no-boot')

const PHONE = {
  viewport: { width: 412, height: 823 },
  deviceScaleFactor: 1.75,
  isMobile: true,
  hasTouch: true,
  userAgent:
    'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
}
const NETWORK = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 }

function observe() {
  const store = { lcp: 0, element: '', url: '', fcp: 0, last: 0 }
  Object.assign(window, { __lcp: store })
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      store.lcp = entry.startTime
      store.url = entry.url ?? ''
      const el = entry.element
      store.element = el ? `${el.tagName.toLowerCase()}${el.getAttribute('fetchpriority') ? `[fetchpriority=${el.getAttribute('fetchpriority')}]` : ''}` : ''
      store.last = performance.now()
    }
  }).observe({ type: 'largest-contentful-paint', buffered: true })
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) if (entry.name === 'first-contentful-paint') store.fcp = entry.startTime
  }).observe({ type: 'paint', buffered: true })
}

async function run(browser) {
  const context = await browser.newContext(PHONE)
  const page = await context.newPage()
  await page.addInitScript(observe)
  if (NO_BOOT) await page.route(/\/assets\/vote-boot-[\w-]+\.js$/, (route) => route.abort())
  const cdp = await context.newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp.send('Network.emulateNetworkConditions', NETWORK)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await page.goto(`${base}/vote`, { waitUntil: 'load', timeout: 60_000 })
  // Settled: no new candidate for 3 s.
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    const since = await page.evaluate(() => performance.now() - window.__lcp.last)
    if (since > 3_000 && (await page.evaluate(() => window.__lcp.lcp)) > 0) break
    await page.waitForTimeout(500)
  }
  const data = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0]
    const resources = performance.getEntriesByType('resource')
    const find = (test) => resources.find((r) => test(r.name))
    const pick = (r) => (r ? { start: Math.round(r.startTime), firstByte: Math.round(r.responseStart), end: Math.round(r.responseEnd) } : null)
    const store = window.__lcp
    const image = store.url ? resources.find((r) => r.name === store.url) : null
    return {
      ttfb: Math.round(nav.responseStart),
      html: Math.round(nav.responseEnd),
      fcp: Math.round(store.fcp),
      lcp: Math.round(store.lcp),
      element: store.element,
      url: store.url.replace(location.origin, ''),
      image: pick(image),
      feed: pick(find((n) => n.includes('/api/flp/public/feed'))),
      entry: pick(find((n) => /\/assets\/index-[\w-]+\.js$/.test(n))),
      css: pick(find((n) => /\/assets\/index-[\w-]+\.css$/.test(n))),
    }
  })
  await context.close()
  return data
}

const browser = await chromium.launch()
const results = []
for (let i = 0; i < RUNS; i += 1) {
  const r = await run(browser)
  results.push(r)
  if (JSON_OUT) {
    console.log(JSON.stringify(r))
    continue
  }
  const img = r.image
  const phases = img
    ? `TTFB ${r.ttfb} | load delay ${img.start - r.ttfb} | load ${img.end - img.start} (first byte ${img.firstByte - img.start}) | render delay ${r.lcp - img.end}`
    : `TTFB ${r.ttfb} | (not an image)`
  console.log(
    `run ${i + 1}: LCP ${r.lcp} ms, FCP ${r.fcp} | ${r.element} ${r.url.slice(0, 60)}\n  ${phases}\n  entry js ${JSON.stringify(r.entry)} css ${JSON.stringify(r.css)} feed ${JSON.stringify(r.feed)}`,
  )
}
await browser.close()
const sorted = results.map((r) => r.lcp).sort((a, b) => a - b)
console.log(`LCP runs: ${results.map((r) => r.lcp).join(', ')} ms; median ${sorted[Math.floor(sorted.length / 2)]} ms`)
