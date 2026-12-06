/**
 * Stills of every garment on each styled figure, from a running dev server
 * (evidence for a review, not a check: the cover itself is tested in
 * avatar-cover.test.ts).
 *
 *   node scripts/avatars/capture-stills.mjs http://localhost:5188 <out dir> [garment,…] [avatar,…] [view,…]
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import puppeteer from 'puppeteer-core'

const [base = 'http://localhost:5188', out = 'stills', garmentArg, avatarArg, viewArg] = process.argv.slice(2)
const GARMENTS = garmentArg ? garmentArg.split(',') : ['tee', 'gown', 'slip', 'mixed', 'coat', 'suit', 'hoodie', 'overall', 'tailored', 'vest', 'crop', 'dress', 'trousers', 'jacket']
const AVATARS = avatarArg ? avatarArg.split(',') : ['atelier-tall', 'atelier-tall-female']
const VIEWS = viewArg ? viewArg.split(',') : ['Front', '3/4', 'Back', 'Right sleeve']
const display = process.env.AVATAR_DISPLAY ?? 'figure'

mkdirSync(out, { recursive: true })
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
})
const page = await browser.newPage()
await page.setViewport({ width: 1366, height: 768, deviceScaleFactor: 2 })
page.on('pageerror', (error) => console.error('page error:', error.message))
await page.goto(`${base}/create?step=share`, { waitUntil: 'networkidle2' })
await page.waitForSelector('canvas', { timeout: 30000 })

const settle = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

for (const garmentId of GARMENTS) {
  for (const avatarId of AVATARS) {
    const state = await page.evaluate(
      async ({ garmentId, avatarId, display }) => {
        const { useEditorStore } = await import('/src/lib/editor-store.ts')
        const { isTryOn } = await import('/src/lib/try-on.ts')
        const store = useEditorStore.getState()
        if (store.garmentId !== garmentId) store.setGarmentId({ garmentId })
        useEditorStore.getState().setCreateStep({ createStep: 'share' })
        useEditorStore.getState().setAvatarId({ avatarId })
        // Through the Avatar rail's own control (the store's module may be a newer copy after an edit).
        const label = display === 'ghost' ? 'Ghost' : 'Figure'
        ;[...document.querySelectorAll('[role=radiogroup][aria-label=Mannequin] [role=radio]')].find((entry) => entry.textContent.trim() === label)?.click()
        const now = useEditorStore.getState()
        return { garment: now.garmentId, step: now.createStep, tryOn: isTryOn(now), model: now.document.modelSrc ?? null }
      },
      { garmentId, avatarId, display },
    )
    console.log(garmentId, avatarId, JSON.stringify(state))
    await settle(1500)

    for (const view of VIEWS) {
      await page.evaluate((view) => {
        const radio = [...document.querySelectorAll('[role=radiogroup][aria-label=Camera] [role=radio]')].find((entry) => entry.textContent.trim() === view)
        radio?.click()
      }, view)
      await settle(2600)
      const canvas = await page.$('canvas[data-engine]')
      const box = await canvas.boundingBox()
      const clip = { x: box.x + box.width * 0.2, y: box.y, width: box.width * 0.6, height: box.height - 80 }
      const name = `${garmentId}-${avatarId.replace('atelier-', '')}-${view.replace(/\W+/g, '').toLowerCase()}${display === 'ghost' ? '-ghost' : ''}.png`
      await page.screenshot({ clip, path: join(out, name) })
    }
  }
}

await browser.close()
