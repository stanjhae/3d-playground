/**
 * The bare styled figures from the avatar lab page (`scripts/avatars/lab.html`),
 * whole and close up at the joints, from a running dev server (evidence for a
 * review, not a check).
 *
 *   node scripts/avatars/capture-lab.mjs http://localhost:5188 <out dir> [shot,…]
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import puppeteer from 'puppeteer-core'

const [base = 'http://localhost:5188', out = 'lab-stills', only] = process.argv.slice(2)

/** Each shot: the lab's query (height to centre on, metres shown top to bottom). */
const SHOTS = {
  whole: 'focus=0.92&span=2.0',
  upper: 'focus=1.32&span=0.75',
  arms: 'focus=1.0&span=0.95',
  hips: 'focus=0.85&span=0.6',
  knees: 'focus=0.45&span=0.6',
  feet: 'focus=0.1&span=0.35',
  // Close-ups off the midline (the figure's left), and the side with a plumb line through the ankle.
  pits: 'focus=1.33&span=0.32&pan=0.17',
  ankles: 'focus=0.12&span=0.3&pan=0.09',
  plumb: 'focus=0.92&span=2.0&plumb=1',
}

mkdirSync(out, { recursive: true })
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
})
const page = await browser.newPage()
page.on('pageerror', (error) => console.error('page error:', error.message))

for (const [name, query] of Object.entries(SHOTS).filter(([name]) => !only || only.split(',').includes(name))) {
  await page.setViewport({ width: 4 * 380, height: 2 * Math.round(380 * 1.4), deviceScaleFactor: 1 })
  await page.goto(`${base}/scripts/avatars/lab.html?size=380&${query}`, { waitUntil: 'networkidle2' })
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60000 })
  await page.screenshot({ path: join(out, `bare-${name}.png`), fullPage: true })
  console.log('captured', name)
}

await browser.close()
