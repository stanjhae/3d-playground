// SPIKE (spike/pattern-trims): screenshots and a screen recording of the trims demo.
// Run with the dev server up: node scripts/spike-trims-capture.mjs [shots|video]
import { chromium } from '@playwright/test'

const BASE = process.env.BASE ?? 'http://localhost:5177'
const OUT = new URL('../../../notes/tuesday/', import.meta.url).pathname
const mode = process.argv[2] ?? 'shots'

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu'] })
const context = await browser.newContext({
  viewport: { width: 1366, height: 768 },
  deviceScaleFactor: mode === 'video' ? 1 : 2,
  ...(mode === 'video' ? { recordVideo: { dir: `${OUT}raw`, size: { width: 1366, height: 768 } } } : {}),
})
const page = await context.newPage()
const pause = (ms) => page.waitForTimeout(ms)
const stage = { x: 860, y: 400 }

async function orbit(dx, dy = 0, steps = 40) {
  await page.mouse.move(stage.x, stage.y)
  await page.mouse.down()
  await page.mouse.move(stage.x + dx, stage.y + dy, { steps })
  await page.mouse.up()
}

async function zoom(ticks, delta = -120) {
  await page.mouse.move(stage.x, stage.y - 60)
  for (let k = 0; k < ticks; k += 1) {
    await page.mouse.wheel(0, delta)
    await pause(60)
  }
}

async function shot(name) {
  await pause(900)
  await page.screenshot({ path: `${OUT}${name}.png` })
  console.log('saved', name)
}

await page.goto(`${BASE}/create?trims=1`)
await page.waitForSelector('[data-testid=pattern-switch]')
await pause(1500)
if (mode === 'shots') await shot('00-tee-before-pattern')
await page.locator('[data-testid=pattern-switch] label').click()
await page.getByText('Draped', { exact: true }).waitFor({ timeout: 60000 })
await pause(1500)
if (mode === 'video') await pause(2500)
if (mode === 'shots') await shot('01-pattern-on-white')

await page.getByRole('button', { name: 'Colour' }).first().click()
await pause(600)
await page.locator('button[aria-label*="Navy" i], [title*="Navy" i]').first().click()
await pause(1500)
if (mode === 'shots') await shot('02-navy-full')

if (mode === 'video') {
  await pause(1500)
  await zoom(14)
  await pause(2500)
  await orbit(-160, 0, 120)
  await pause(2000)
  await orbit(320, 0, 160)
  await pause(2000)
  await orbit(-160, 40, 100)
  await pause(1500)
  // Another colour: trims follow the garment colour, thread contrasts.
  await page.locator('button[aria-label*="Ivory" i]').first().click()
  await pause(2500)
  await page.locator('button[aria-label*="Oxblood" i], [title*="Oxblood" i]').first().click().catch(() => {})
  await pause(2500)
  await zoom(10, 120)
  await pause(1500)
  await orbit(500, 0, 300)
  await pause(2000)
} else {
  await zoom(14)
  await shot('03-navy-closeup-front')
  await orbit(-140)
  await shot('04-navy-closeup-three-quarter')
  await orbit(140)
  await orbit(0, 60)
  await shot('05-navy-closeup-collar-from-above')
}

await context.close()
await browser.close()
