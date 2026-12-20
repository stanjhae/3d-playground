// Bakes the draped close-ups beside every Fabric and Surface choice
// (public/fabrics/swatches/<id>.webp, shown by `ClothSwatch.tsx`) from the
// studio's own materials, on the dev-only page scripts/cloth-swatches.html.
// Re-run (`pnpm cloth-swatches`) after changing a fabric's look, map or
// relief. Drives a browser: on a shared laptop run it through
// .claude/e2e-lock.sh. Chrome comes from CHROME_PATH or the usual places.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import puppeteer from 'puppeteer-core'
import { createServer } from 'vite'

const outDir = new URL('../public/fabrics/swatches/', import.meta.url)
const chrome = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((path) => path && existsSync(path))

if (!chrome) {
  console.error('No Chrome found. Set CHROME_PATH.')
  process.exit(1)
}

const server = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), server: { host: '127.0.0.1', port: 5195, strictPort: true }, logLevel: 'error' })
await server.listen()
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist'] })

try {
  const page = await browser.newPage()
  page.on('pageerror', (error) => console.error(error.message))
  page.on('console', (message) => message.type() === 'error' && console.error(message.text().slice(0, 800)))
  await page.goto('http://127.0.0.1:5195/scripts/cloth-swatches.html')
  await page.waitForFunction(() => Array.isArray(window.swatchIds), { timeout: 60000 })
  mkdirSync(outDir, { recursive: true })
  let total = 0

  for (const id of await page.evaluate(() => window.swatchIds)) {
    const bytes = Buffer.from(await page.evaluate((name) => window.swatch(name), id), 'base64')
    writeFileSync(new URL(`${id}.webp`, outDir), bytes)
    total += bytes.length
  }

  console.log(`wrote public/fabrics/swatches (${Math.round(total / 1024)} KiB)`)
} finally {
  await browser.close()
  await server.close()
}
