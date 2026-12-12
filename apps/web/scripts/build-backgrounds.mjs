// Draws the Forest and Beach backgrounds (client clip 14, 11 Dec) as
// blurred pictures: no photo, nothing from a third party, only shapes and
// gradients drawn on a canvas in Chrome, blurred so they read as a soft
// backdrop behind the garment, and encoded as WebP by the browser.
// Writes public/backgrounds/forest.webp and beach.webp; `src/lib/backgrounds.ts`
// lists them with their stage light. Re-run (`pnpm backgrounds`) after a
// change here; the output is the same each time (a seeded random).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'

import puppeteer from 'puppeteer-core'

const outDir = new URL('../public/backgrounds/', import.meta.url)
const SIZE = { width: 1280, height: 1280 }
const QUALITY = 0.72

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

/** Runs in the page: draws one background and returns it as WebP base64. */
function draw({ kind, width, height, quality }) {
  // A small seeded random, so the pictures come out the same on every run.
  let seed = kind === 'forest' ? 11 : 29
  const random = () => {
    seed = (seed * 16807) % 2147483647
    return (seed - 1) / 2147483646
  }

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  const sharp = document.createElement('canvas')
  sharp.width = width
  sharp.height = height
  const scene = sharp.getContext('2d')

  if (kind === 'beach') {
    // Blue sky at the top, a band of sea, yellow sand at the bottom.
    const sky = scene.createLinearGradient(0, 0, 0, height * 0.52)
    sky.addColorStop(0, '#3f86c8')
    sky.addColorStop(1, '#a8d1ee')
    scene.fillStyle = sky
    scene.fillRect(0, 0, width, height * 0.52)

    for (let i = 0; i < 7; i += 1) {
      const x = random() * width
      const y = height * (0.08 + random() * 0.3)
      const r = width * (0.06 + random() * 0.08)
      scene.fillStyle = 'rgba(255, 255, 255, 0.55)'
      scene.beginPath()
      scene.ellipse(x, y, r * 1.8, r * 0.6, 0, 0, Math.PI * 2)
      scene.fill()
    }

    const sea = scene.createLinearGradient(0, height * 0.5, 0, height * 0.62)
    sea.addColorStop(0, '#2f7fa6')
    sea.addColorStop(1, '#6cc0cc')
    scene.fillStyle = sea
    scene.fillRect(0, height * 0.5, width, height * 0.12)
    // Surf where the sea meets the sand.
    scene.fillStyle = 'rgba(255, 255, 255, 0.75)'
    scene.fillRect(0, height * 0.615, width, height * 0.012)

    const sand = scene.createLinearGradient(0, height * 0.62, 0, height)
    sand.addColorStop(0, '#f3dc96')
    sand.addColorStop(1, '#e2bd62')
    scene.fillStyle = sand
    scene.fillRect(0, height * 0.62, width, height * 0.38)
  } else {
    // A forest: deep green light, trunks, leaves and a mossy floor.
    const air = scene.createLinearGradient(0, 0, 0, height)
    air.addColorStop(0, '#9cc58a')
    air.addColorStop(0.45, '#4f7a45')
    air.addColorStop(1, '#2c4426')
    scene.fillStyle = air
    scene.fillRect(0, 0, width, height)

    for (let i = 0; i < 14; i += 1) {
      const x = random() * width
      const w = width * (0.02 + random() * 0.05)
      const shade = 28 + Math.round(random() * 30)
      scene.fillStyle = `rgb(${shade + 12}, ${shade + 8}, ${shade - 4})`
      scene.fillRect(x - w / 2, 0, w, height * (0.78 + random() * 0.2))
    }

    const greens = ['#3e6b35', '#5d8c46', '#2f5a2c', '#7aa65a', '#4c7d3b']
    for (let i = 0; i < 70; i += 1) {
      const x = random() * width
      const y = random() * height * 0.7
      const r = width * (0.03 + random() * 0.07)
      scene.fillStyle = greens[Math.floor(random() * greens.length)]
      scene.globalAlpha = 0.55 + random() * 0.4
      scene.beginPath()
      scene.arc(x, y, r, 0, Math.PI * 2)
      scene.fill()
    }

    scene.globalAlpha = 1
    // Light coming down through the leaves.
    for (let i = 0; i < 4; i += 1) {
      const x = width * (0.15 + random() * 0.7)
      const shaft = scene.createLinearGradient(x, 0, x + width * 0.1, height)
      shaft.addColorStop(0, 'rgba(255, 250, 210, 0.28)')
      shaft.addColorStop(1, 'rgba(255, 250, 210, 0)')
      scene.fillStyle = shaft
      scene.beginPath()
      scene.moveTo(x, 0)
      scene.lineTo(x + width * 0.06, 0)
      scene.lineTo(x + width * 0.22, height)
      scene.lineTo(x + width * 0.08, height)
      scene.fill()
    }

    const floor = scene.createLinearGradient(0, height * 0.8, 0, height)
    floor.addColorStop(0, 'rgba(58, 82, 40, 0)')
    floor.addColorStop(1, 'rgba(58, 82, 40, 0.95)')
    scene.fillStyle = floor
    scene.fillRect(0, height * 0.8, width, height * 0.2)
  }

  // Blurred, as a photographer's background out of focus. Drawn larger than
  // the frame so the blur has no soft edge.
  context.filter = `blur(${Math.round(width * 0.018)}px)`
  context.drawImage(sharp, -width * 0.05, -height * 0.05, width * 1.1, height * 1.1)
  return canvas.toDataURL('image/webp', quality).split(',')[1]
}

const chrome = findChrome()
if (!chrome) {
  console.error('No Chrome found. Set CHROME_PATH.')
  process.exit(1)
}

const browser = await puppeteer.launch({ executablePath: chrome, headless: true })

try {
  const page = await browser.newPage()
  await page.setContent('<!doctype html><title>backgrounds</title>')
  mkdirSync(outDir, { recursive: true })

  for (const kind of ['forest', 'beach']) {
    const data = await page.evaluate(draw, { kind, ...SIZE, quality: QUALITY })
    const bytes = Buffer.from(data, 'base64')
    writeFileSync(new URL(`${kind}.webp`, outDir), bytes)
    console.log(`wrote public/backgrounds/${kind}.webp (${Math.round(bytes.length / 1024)} KiB)`)
  }
} finally {
  await browser.close()
}
