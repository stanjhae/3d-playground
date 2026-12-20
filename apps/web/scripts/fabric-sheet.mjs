// Photographs every Fabric and every Surface on one garment, on a phone and a
// desktop stage, and lays them out as labelled sheets (evidence for "fabrics
// look like themselves", client 17 Dec). The dev server's own studio, as a
// guest, as `bake-garment-thumbs.mjs` does. It drives a browser, so on a
// shared laptop run it through .claude/e2e-lock.sh:
//   node scripts/fabric-sheet.mjs <out-dir> <name> [--colour=#7d95ad] [--garment=tee] [--only=chiffon,satin] [--view=threeQuarter] [--print]
//   [--near] (the camera's own glide to the cloth) [--raw] (each picture whole, as a PNG)
// Writes <out-dir>/<name>-<phone|desktop>-<fabrics|surfaces>.webp.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import puppeteer from 'puppeteer-core'

const root = fileURLToPath(new URL('../', import.meta.url))
const args = process.argv.slice(2)
const [outDir, name] = args.filter((arg) => !arg.startsWith('--'))
const option = (key, fallback) => args.find((arg) => arg.startsWith(`--${key}=`))?.slice(key.length + 3) ?? fallback
const colour = option('colour', '#7d95ad')
const garment = option('garment', '')
const only = option('only', '').split(',').filter(Boolean)
const view = option('view', 'threeQuarter')
const stages = option('stages', 'phone,desktop').split(',')
const printed = args.includes('--print')
const near = args.includes('--near')
const raw = args.includes('--raw')
const port = Number(option('port', '5196'))

const VIEWPORTS = {
  phone: { width: 392, height: 850, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true },
  desktop: { width: 1366, height: 768, deviceScaleFactor: 1 },
}

if (!outDir || !name) {
  console.error('Usage: node scripts/fabric-sheet.mjs <out-dir> <name>')
  process.exit(1)
}

const chrome = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((path) => path && existsSync(path))

if (!chrome) {
  console.error('No Chrome found. Set CHROME_PATH.')
  process.exit(1)
}

function startVite() {
  const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NO_COLOR: '1', VITE_FLP_REQUIRE_AUTH: 'false', VITE_MORE_FABRICS: 'true', VITE_FLP_PATTERN_BUILD: 'true' },
  })

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      reject(new Error('The dev server did not start'))
    }, 60000)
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

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const vite = await startVite()
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--use-angle=metal', '--enable-webgl', '--enable-webgl2', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] })

try {
  mkdirSync(outDir, { recursive: true })

  // Both stages at once: the wait is mostly loading and settling.
  await Promise.all(stages.map(async (stage) => {
    const page = await browser.newPage()
    page.on('pageerror', (error) => console.warn(`page: ${error.message}`))
    page.on('console', (message) => message.type() === 'error' && console.warn(`console: ${message.text().slice(0, 600)}`))
    page.setDefaultTimeout(90000)
    await page.setViewport(VIEWPORTS[stage])
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: near ? 'no-preference' : 'reduce' }])
    await page.evaluateOnNewDocument(() => localStorage.setItem('flp-hints-dismissed', '["all"]'))
    await page.goto(`http://127.0.0.1:${port}/create?step=select`, { waitUntil: 'networkidle0', timeout: 120000 })
    await page.waitForSelector('canvas[data-engine]')

    const lists = await page.evaluate(
      async ({ garment, colour, view, printed }) => {
        const { useEditorStore } = await import('/src/lib/editor-store.ts')
        const { FABRICS_BY_WEIGHT } = await import('/src/lib/fabrics.ts')
        const { SURFACE_CHOICES } = await import('/src/lib/fabric-detail.ts')
        const store = useEditorStore.getState()

        if (garment) {
          store.setGarmentId({ garmentId: garment })
        }

        useEditorStore.getState().applyBaseColor({ color: colour })

        if (printed) {
          useEditorStore.getState().setBasePattern({ patternId: 'chevron' })
        }

        useEditorStore.getState().setCameraPreset({ cameraPreset: view })
        return { fabrics: [...FABRICS_BY_WEIGHT], surfaces: [...SURFACE_CHOICES] }
      },
      { garment, colour, view, printed },
    )
    await page.waitForNetworkIdle({ idleTime: 800, timeout: 60000 }).catch(() => {})
    await wait(2000)

    if (near) {
      await page.evaluate(async (preset) => {
        const { glideToCloth } = await import('/src/lib/studio-camera-glide.ts')
        glideToCloth({ preset })
      }, view)
      await wait(2000)
    }

    for (const kind of ['fabrics', 'surfaces']) {
      const ids = lists[kind].filter((id) => only.length === 0 || only.includes(id))

      if (ids.length === 0) {
        continue
      }

      const shots = []

      for (const id of ids) {
        await page.evaluate(
          async ({ kind, id }) => {
            const { useEditorStore } = await import('/src/lib/editor-store.ts')
            const store = useEditorStore.getState()
            store.setBaseFabric({ fabricId: kind === 'fabrics' ? id : 'cotton' })
            store.setSurface({ surface: kind === 'fabrics' ? 'preset' : id })
          },
          { kind, id },
        )
        await page.waitForNetworkIdle({ idleTime: 150, timeout: 20000 }).catch(() => {})
        await wait(500)
        const canvas = await page.$('canvas[data-engine]')
        const png = await canvas.screenshot({ type: 'png', encoding: 'base64' })
        shots.push({ id, png })

        if (raw) {
          writeFileSync(`${outDir}/${name}-${stage}-${id}.png`, Buffer.from(png, 'base64'))
        }
      }

      const sheet = await page.evaluate(
        async ({ shots, columns, title }) => {
          const images = await Promise.all(
            shots.map(async ({ png }) => {
              const image = new Image()
              image.src = `data:image/png;base64,${png}`
              await image.decode()
              return image
            }),
          )
          // The middle of each stage, where the garment is.
          const side = Math.min(images[0].width, images[0].height)
          const cell = Math.min(440, side)
          const label = 30
          const rows = Math.ceil(images.length / columns)
          const canvas = document.createElement('canvas')
          canvas.width = columns * cell
          canvas.height = rows * (cell + label) + 40
          const context = canvas.getContext('2d')
          context.fillStyle = '#ffffff'
          context.fillRect(0, 0, canvas.width, canvas.height)
          context.fillStyle = '#111111'
          context.font = '600 22px sans-serif'
          context.fillText(title, 12, 28)
          context.font = '20px sans-serif'
          context.imageSmoothingQuality = 'high'
          images.forEach((image, index) => {
            const x = (index % columns) * cell
            const y = Math.floor(index / columns) * (cell + label) + 40
            context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, x, y, cell - 4, cell - 4)
            context.fillText(shots[index].id, x + 8, y + cell + 20)
          })
          return canvas.toDataURL('image/webp', 0.86).split(',')[1]
        },
        { shots, columns: Math.min(4, ids.length), title: `${name}: ${kind}, ${stage} ${VIEWPORTS[stage].width} px` },
      )
      const file = `${outDir}/${name}-${stage}-${kind}.webp`
      writeFileSync(file, Buffer.from(sheet, 'base64'))
      console.log(`wrote ${file}`)
    }

    await page.close()
  }))
} finally {
  await browser.close()
  vite.kill('SIGTERM')
}
