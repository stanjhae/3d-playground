// Bakes a picture of each garment (public/garments/<id>.webp) for the
// garment pickers (client photo 2, 11 Dec: "real garment silhouettes"):
// the new-design page in My Studio and the Garment step. Modelled on
// `bake-landing-poster.mjs`: the dev server's own studio, as a guest, each
// garment put on the stage, turned to the front, photographed and encoded
// by the browser. Writes `src/lib/garment-thumbs.gen.ts`, the list of
// garments that have a picture; any other keeps its drawn `FormGlyph`.
// Re-run (`pnpm garment-thumbs`) when a garment's model changes. Chrome
// comes from CHROME_PATH or the usual install locations.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import puppeteer from 'puppeteer-core'

const root = fileURLToPath(new URL('../', import.meta.url))
const outDir = new URL('../public/garments/', import.meta.url)
const listFile = new URL('../src/lib/garment-thumbs.gen.ts', import.meta.url)
const port = 5197
// The picture's size: a 4:5 tile, twice the size it is shown at.
const OUT = { width: 240, height: 300, quality: 0.8 }
const only = process.argv.slice(2)

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ]
  return candidates.find((path) => path && existsSync(path)) ?? ''
}

function startVite() {
  // Vite itself, not through pnpm, so stopping it really stops it. As a
  // guest, so the studio opens without an account. With trims, as beta is
  // built: the jackets start with a collar, pockets, buttons or a zip.
  const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NO_COLOR: '1', VITE_FLP_REQUIRE_AUTH: 'false', VITE_FLP_TRIMS: 'true' },
  })

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      reject(new Error('The dev server did not start'))
    }, 30000)
    const onChunk = (chunk) => {
      if (String(chunk).includes('Local')) {
        clearTimeout(timer)
        resolve(child)
      }
    }
    child.stdout.on('data', onChunk)
    child.stderr.on('data', onChunk)
  })
}

const chrome = findChrome()
if (!chrome) {
  console.error('No Chrome found. Set CHROME_PATH.')
  process.exit(1)
}

const vite = await startVite()
const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  args: ['--use-angle=metal', '--enable-webgl', '--enable-webgl2', '--ignore-gpu-blocklist'],
})
const baked = []

try {
  const page = await browser.newPage()
  page.setDefaultTimeout(60000)
  // A phone-shaped page: the stage is one tall box with nothing beside it.
  await page.setViewport({ width: 600, height: 1000, deviceScaleFactor: 2 })
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('flp-hints-dismissed', '["all"]')
  })
  await page.goto(`http://127.0.0.1:${port}/create?step=select`, { waitUntil: 'networkidle0', timeout: 90000 })
  await page.waitForSelector('canvas')

  const ids = await page.evaluate(async () => {
    const { listRailGarments } = await import('/src/lib/garments.ts')
    const { templateForGarment } = await import('/src/lib/template-manifest.ts')
    return listRailGarments()
      .filter((garment) => templateForGarment({ garmentId: garment.id }))
      .map((garment) => garment.id)
  })

  mkdirSync(outDir, { recursive: true })

  for (const id of ids) {
    if (only.length && !only.includes(id)) {
      baked.push(id)
      continue
    }

    await page.evaluate(async (garmentId) => {
      const { useEditorStore } = await import('/src/lib/editor-store.ts')
      const store = useEditorStore.getState()
      store.setGarmentId({ garmentId })
    }, id)
    // The model loads and settles; then the camera eases to the front.
    await page.waitForNetworkIdle({ idleTime: 800, timeout: 60000 }).catch(() => {})
    await new Promise((resolve) => setTimeout(resolve, 2000))
    await page.evaluate(async () => {
      const { useEditorStore } = await import('/src/lib/editor-store.ts')
      useEditorStore.getState().setCameraPreset({ cameraPreset: 'front' })
    })
    await new Promise((resolve) => setTimeout(resolve, 2500))

    const canvas = await page.$('canvas')
    const png = await canvas.screenshot({ type: 'png', encoding: 'base64' })

    // Cropped to the garment (anything unlike the backdrop's corner), set on
    // the page's paper colour and encoded as WebP by the browser.
    const data = await page.evaluate(
      async ({ png, out }) => {
        const image = new Image()
        image.src = `data:image/png;base64,${png}`
        await image.decode()
        const scan = document.createElement('canvas')
        scan.width = image.width
        scan.height = image.height
        const context = scan.getContext('2d', { willReadFrequently: true })
        context.drawImage(image, 0, 0)
        const { data: pixels, width, height } = context.getImageData(0, 0, scan.width, scan.height)
        const corner = [pixels[0], pixels[1], pixels[2]]
        // The backdrop is a gradient: each row is compared with its own left edge.
        let left = width
        let right = 0
        let top = height
        let bottom = 0

        for (let y = 0; y < height; y += 2) {
          for (let x = 0; x < width; x += 2) {
            const at = (y * width + x) * 4
            const edge = (y * width + 1) * 4
            const off = Math.abs(pixels[at] - pixels[edge]) + Math.abs(pixels[at + 1] - pixels[edge + 1]) + Math.abs(pixels[at + 2] - pixels[edge + 2])

            if (off > 36) {
              left = Math.min(left, x)
              right = Math.max(right, x)
              top = Math.min(top, y)
              bottom = Math.max(bottom, y)
            }
          }
        }

        if (right <= left || bottom <= top) {
          return null
        }

        // A 4:5 box round the garment, with a little room.
        const boxH = Math.max(bottom - top, ((right - left) * out.height) / out.width) * 1.08
        const boxW = (boxH * out.width) / out.height
        const cx = (left + right) / 2
        const cy = (top + bottom) / 2
        const target = document.createElement('canvas')
        target.width = out.width
        target.height = out.height
        const draw = target.getContext('2d')
        draw.fillStyle = `rgb(${corner.join(',')})`
        draw.fillRect(0, 0, out.width, out.height)
        draw.imageSmoothingQuality = 'high'
        draw.drawImage(scan, cx - boxW / 2, cy - boxH / 2, boxW, boxH, 0, 0, out.width, out.height)
        return target.toDataURL('image/webp', out.quality).split(',')[1]
      },
      { png, out: OUT },
    )

    if (!data) {
      console.warn(`no garment seen for ${id}; it keeps its drawn glyph`)
      continue
    }

    const bytes = Buffer.from(data, 'base64')
    writeFileSync(new URL(`${id}.webp`, outDir), bytes)
    baked.push(id)
    console.log(`wrote public/garments/${id}.webp (${Math.round(bytes.length / 1024)} KiB)`)
  }
} finally {
  await browser.close()
  vite.kill('SIGTERM')
}

writeFileSync(
  listFile,
  `// Written by scripts/bake-garment-thumbs.mjs. Do not edit.\n// Garments with a baked picture in public/garments/<id>.webp; any other shows its drawn FormGlyph.\nexport const GARMENT_THUMBS: readonly string[] = ${JSON.stringify(baked.sort())}\n`,
)
console.log(`wrote src/lib/garment-thumbs.gen.ts (${baked.length} garments)`)
