/**
 * Stills of every garment on each styled figure, from a running dev server
 * (evidence for a review, not a check: the cover itself is tested in
 * avatar-cover.test.ts).
 *
 *   node scripts/avatars/capture-stills.mjs http://localhost:5188 <out dir> [garment,…] [avatar,…] [view,…]
 *
 * A view is a Camera rail label (Front, 3/4, Back, …) or a camera preset's id
 * (front, threeQuarter, back, left, right: `left` and `right` are the side views).
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import puppeteer from 'puppeteer-core'

const [base = 'http://localhost:5188', out = 'stills', garmentArg, avatarArg, viewArg] = process.argv.slice(2)
const GARMENTS = garmentArg ? garmentArg.split(',') : ['tee', 'gown', 'slip', 'mixed', 'coat', 'suit', 'hoodie', 'overall', 'tailored', 'vest', 'crop', 'dress', 'trousers', 'jacket', 'bomber', 'trucker', 'field']
const AVATARS = avatarArg ? avatarArg.split(',') : ['atelier-tall', 'atelier-tall-female']
const VIEWS = viewArg ? viewArg.split(',') : ['Front', '3/4', 'Back', 'Right sleeve']
const display = process.env.AVATAR_DISPLAY ?? 'figure'
// AVATAR_SCALE=4: device pixels per CSS pixel (default 2), for close-ups cropped from the still.
const scale = Number(process.env.AVATAR_SCALE ?? 2)

mkdirSync(out, { recursive: true })
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
})
const page = await browser.newPage()
// No turntable: the views stay where they are put.
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
await page.setViewport({ width: 1366, height: 768, deviceScaleFactor: scale })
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
        // Through the Avatar rail's own control where it shows, else its store.
        const label = display === 'ghost' ? 'Ghost' : 'Figure'
        const radio = [...document.querySelectorAll('[role=radiogroup][aria-label=Mannequin] [role=radio]')].find((entry) => entry.textContent.trim() === label)
        if (radio) radio.click()
        else (await import('/src/lib/avatar-display.ts')).useAvatarDisplay.getState().setDisplay(display)
        const now = useEditorStore.getState()
        return { garment: now.garmentId, step: now.createStep, tryOn: isTryOn(now), model: now.document.modelSrc ?? null }
      },
      { garmentId, avatarId, display },
    )
    console.log(garmentId, avatarId, JSON.stringify(state))
    await settle(1500)

    for (const view of VIEWS) {
      await page.evaluate(async (view) => {
        // A camera preset's id (front, threeQuarter, back, left, right) through the store; else the Camera rail's label.
        if (['front', 'threeQuarter', 'back', 'left', 'right', 'side'].includes(view)) {
          const { useEditorStore } = await import('/src/lib/editor-store.ts')
          useEditorStore.getState().setCameraPreset({ cameraPreset: view === 'side' ? 'front' : view })
          return
        }
        const radio = [...document.querySelectorAll('[role=radiogroup][aria-label=Camera] [role=radio]')].find((entry) => entry.textContent.trim() === view)
        radio?.click()
      }, view)
      await settle(2600)
      const canvas = await page.$('canvas[data-engine]')
      const box = await canvas.boundingBox()
      if (view === 'side') {
        // No preset looks square from the side: turn the camera a quarter round
        // from the front (the orbit turns a full circle per 2π × the canvas's height).
        const y = box.y + box.height * 0.5
        const x = box.x + box.width * 0.5
        await page.mouse.move(x, y)
        await page.mouse.down()
        for (let step = 1; step <= 10; step += 1) await page.mouse.move(x - (box.height / 4) * (step / 10), y)
        await page.mouse.up()
        await settle(1200)
      }
      const clip = { x: box.x + box.width * 0.2, y: box.y, width: box.width * 0.6, height: box.height - 80 }
      const name = `${garmentId}-${avatarId.replace('atelier-', '')}-${view.replace(/\W+/g, '').toLowerCase()}${display === 'ghost' ? '-ghost' : ''}.png`
      await page.screenshot({ clip, path: join(out, name) })
    }
  }
}

await browser.close()
