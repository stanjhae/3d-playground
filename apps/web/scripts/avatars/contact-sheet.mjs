/**
 * Lays stills out in a grid, one row per line of the spec, and saves it as a
 * JPEG (for evidence a reviewer can take in at a glance).
 *
 *   node scripts/avatars/contact-sheet.mjs <out.jpg> <cell width> "<label>:a.png,b.png" "<label>:c.png,d.png" …
 *
 * Paths are absolute or relative to the working directory. A file may name a
 * crop of itself in its own pixels: `a.png@400_300_350_500` (left_top_width_height).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import puppeteer from 'puppeteer-core'

const [out, cellArg, ...rows] = process.argv.slice(2)
const cell = Number(cellArg) || 260
const parsed = rows.map((row) => {
  const at = row.indexOf(':')
  return { label: row.slice(0, at), files: row.slice(at + 1).split(',').filter(Boolean) }
})
const columns = Math.max(...parsed.map((row) => row.files.length))
const dataUrl = (file) => `data:image/png;base64,${readFileSync(resolve(file)).toString('base64')}`
/** A file, whole or cropped (`@left_top_width_height`, pixels), `cell` pixels wide. */
function picture(spec) {
  const [file, crop] = spec.split('@')
  if (!crop) return `<img src="${dataUrl(file)}" style="width:${cell}px;display:block">`
  const [, , width, height] = crop.split('_').map(Number)
  return `<canvas width="${cell}" height="${Math.round((height * cell) / width)}" data-src="${dataUrl(file)}" data-crop="${crop}"></canvas>`
}
const html = `<!doctype html><body style="margin:0;background:#fff;font:14px system-ui">${parsed
  .map(
    (row) =>
      `<div style="display:flex;align-items:center"><div style="width:120px;padding:6px">${row.label}</div>${row.files.map(picture).join('')}</div>`,
  )
  .join('')}</body>`

const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
const page = await browser.newPage()
await page.setViewport({ width: 120 + columns * cell, height: 200, deviceScaleFactor: 1 })
await page.setContent(html, { waitUntil: 'load' })
await page.evaluate(async () => {
  for (const canvas of document.querySelectorAll('canvas[data-crop]')) {
    const image = new Image()
    image.src = canvas.dataset.src
    await image.decode()
    const [left, top, width, height] = canvas.dataset.crop.split('_').map(Number)
    canvas.getContext('2d').drawImage(image, left, top, width, height, 0, 0, canvas.width, canvas.height)
  }
})
await page.screenshot({ path: out, fullPage: true, type: 'jpeg', quality: 82 })
await browser.close()
