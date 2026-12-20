import { type Page, expect, test } from '@playwright/test'

import { avatarBodyMesh } from '../src/lib/avatar-body-mesh'
import { avatarMeasurementsFor } from '../src/lib/avatars'
import { patternTemplateFor } from '../src/lib/pattern/templates'
import { loadFigureScene } from '../src/lib/styled-figure.fixtures'

import { createTee, deleteAccounts, newEmail, signIn } from './helpers'

/**
 * The figures wearing a Pattern design, each draped on its own body
 * (`VITE_FLP_FIGURE_DRAPE`), and a ready model at its true size: on two
 * bodies the same garment has a different outline and says a different fit
 * (client, 19 Dec: "the result remains identical regardless of the selected
 * body size").
 *
 * `FIGURE_SHOTS=<dir>` saves its pictures. `DRAPE_PERF=1` also runs the
 * timings, which print a table: the body's grid and the solve on the page's
 * own thread, so the CPU throttle (4× in a touch project) surely applies.
 */
test.skip(process.env.VITE_FLP_FIGURE_DRAPE !== 'true', 'Figures wearing Pattern designs are off (VITE_FLP_FIGURE_DRAPE)')

const SHOTS = process.env.FIGURE_SHOTS
const FIGURES = [
  { label: 'Long line · Female', id: 'atelier-long', build: 'female' },
  { label: 'Standard · Unisex', id: 'atelier-house', build: 'neutral' },
  { label: 'Broad · Male', id: 'atelier-broad', build: 'male' },
] as const
const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

async function goToStep({ page, step }: { page: Page; step: 'select' | 'share' }) {
  const url = new URL(page.url())
  url.searchParams.set('step', step)
  await page.goto(url.toString())
  await expect(page.getByRole('status').filter({ hasText: 'Saved at' })).toBeVisible({ timeout: 90_000 })
}

async function turnPatternOn({ page }: { page: Page }) {
  await goToStep({ page, step: 'select' })
  const pattern = page.getByRole('switch', { name: 'Pattern', exact: true })
  await pattern.scrollIntoViewIfNeeded()
  await pattern.click()
  await expect(page.getByTestId('pattern-drape-state')).toHaveAttribute('data-state', 'ready', { timeout: 120_000 })
}

type Measure = { ms: number; body: string | null; settled: boolean }

/** The drapes this page has made on figures' own bodies. */
function drapes({ page }: { page: Page }) {
  return page.evaluate(() =>
    (performance.getEntriesByName('pattern-drape') as PerformanceMeasure[])
      .map((entry) => ({ ms: entry.duration, ...entry.detail }) as Measure)
      .filter((entry) => entry.body !== null),
  )
}

async function pickFigure({ page, label }: { page: Page; label: string }) {
  const tile = page.getByRole('button', { name: label, exact: true })
  await tile.scrollIntoViewIfNeeded()

  if ((await tile.getAttribute('aria-pressed')) !== 'true') {
    await tile.click()
  }

  await expect(tile).toHaveAttribute('aria-pressed', 'true')
}

async function pickMannequin({ page, display }: { page: Page; display: 'Figure' | 'Ghost' }) {
  await page.getByRole('radiogroup', { name: 'Mannequin' }).getByRole('radio', { name: display, exact: true }).click()
  await page.waitForTimeout(1_500)
}

/** The stage's middle, less its view buttons. */
async function stageShot({ page, name }: { page: Page; name: string }) {
  await page.evaluate(() => window.scrollTo(0, 0))
  const box = (await page.locator('canvas[data-engine]').boundingBox())!
  const width = Math.min(box.width, box.height)
  return page.screenshot({
    clip: { x: box.x + (box.width - width) / 2, y: box.y, width, height: box.height - 64 },
    path: SHOTS ? `${SHOTS}/${name}.png` : undefined,
  })
}

/** The picture's skin share, and the width over height of what stands out from its backdrop, down to the floor's shadow. */
function read({ page, shot }: { page: Page; shot: Buffer }) {
  return page.evaluate(async (data) => {
    const image = new Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { width, height } = image
    const pixels = context.getImageData(0, 0, width, height).data
    let skin = 0
    const [box, bottom] = [{ left: width, right: -1, top: height, bottom: -1 }, Math.floor(height * 0.7)]

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const p = (y * width + x) * 4
        const edge = y * width * 4
        const [r, g, b] = [pixels[p]!, pixels[p + 1]!, pixels[p + 2]!]
        if (r > 90 && r - b > 22 && r >= g) skin += 1

        if (y < bottom && Math.abs(r - pixels[edge]!) + Math.abs(g - pixels[edge + 1]!) + Math.abs(b - pixels[edge + 2]!) > 24) {
          box.left = Math.min(box.left, x)
          box.right = Math.max(box.right, x)
          box.top = Math.min(box.top, y)
          box.bottom = Math.max(box.bottom, y)
        }
      }
    }

    return { skin: skin / (width * height), width: box.right - box.left, height: box.bottom - box.top }
  }, shot.toString('base64'))
}

/** The panel's sentence on how the garment fits, once it has been measured on this figure. */
async function fitSummary({ page }: { page: Page }) {
  const summary = page.getByTestId('fit-summary')
  await expect(summary).toHaveText(/(Tight|Comfortable|Loose) (at|all over)/, { timeout: 60_000 })
  return (await summary.textContent())!
}

/** A change of figure must move the outline's shape by more than a picture's own wobble. */
const OUTLINE_CHANGE = 0.04

/** Frame times over two seconds, milliseconds. */
function frames({ page }: { page: Page }) {
  return page.evaluate(
    () =>
      new Promise<{ median: number; p95: number }>((resolve) => {
        const times: number[] = []
        const started = performance.now()
        let last = started
        const tick = (now: number) => {
          times.push(now - last)
          last = now
          if (now - started < 2_000) return requestAnimationFrame(tick)
          times.sort((a, b) => a - b)
          resolve({ median: times[Math.floor(times.length / 2)]!, p95: times[Math.floor(times.length * 0.95)]! })
        }
        requestAnimationFrame(tick)
      }),
  )
}

test('a Pattern tee is worn by three figures, and hangs differently on a slim and a broad one', async ({ page, hasTouch }) => {
  test.setTimeout(300_000)
  const email = newEmail({ label: 'figure-drape' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await turnPatternOn({ page })
  await goToStep({ page, step: 'share' })

  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: process.env.DRAPE_PERF === '1' && hasTouch ? 4 : 1 })
  const cloth: { width: number; height: number }[] = []
  const fits: string[] = []
  const rows: string[] = []

  for (const figure of FIGURES) {
    const before = (await drapes({ page })).length
    await pickFigure({ page, label: figure.label })
    const moving = await frames({ page })
    await expect.poll(async () => (await drapes({ page })).length, { timeout: 90_000 }).toBe(before + 1)
    const drape = (await drapes({ page })).at(-1)!
    expect(drape.settled).toBe(true)
    expect(drape.body).toContain(figure.build === 'female' ? ':female:' : ':male:')
    await expect(page.getByTestId('pattern-drape')).toHaveCount(0)
    await page.waitForTimeout(2_000)
    const still = await frames({ page })
    rows.push(`| ${figure.label} | ${Math.round(drape.ms)} | ${moving.median.toFixed(0)} / ${moving.p95.toFixed(0)} | ${still.median.toFixed(0)} / ${still.p95.toFixed(0)} |`)

    fits.push(await fitSummary({ page }))
    // The figure is on the stage, in the tee.
    const worn = await read({ page, shot: await stageShot({ page, name: `${figure.id}-worn` }) })
    expect(worn.skin).toBeGreaterThan(0.01)
    // The cloth alone, from the same camera: its own outline.
    await pickMannequin({ page, display: 'Ghost' })
    cloth.push(await read({ page, shot: await stageShot({ page, name: `${figure.id}-cloth` }) }))
    await pickMannequin({ page, display: 'Figure' })
  }

  console.log(['| figure | drape ms (worker) | frame ms while draping, median / p95 | frame ms after |', '|---|---|---|---|', ...rows].join('\n'), JSON.stringify({ cloth, fits }))
  const [slim, , broad] = cloth.map(({ width, height }) => width / height)
  expect(Math.abs(slim! - broad!) / broad!).toBeGreaterThan(OUTLINE_CHANGE)

  expect(fits[0]).not.toBe(fits[2])

  // Trying the first on again runs no drape: each figure's is kept.
  const ran = (await drapes({ page })).length
  await pickFigure({ page, label: FIGURES[0].label })
  await page.waitForTimeout(2_000)
  expect((await drapes({ page })).length).toBe(ran)
})

test('a picture asked for mid-drape waits for the cloth to settle on the new figure', async ({ page }) => {
  test.setTimeout(300_000)
  const email = newEmail({ label: 'figure-still' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await turnPatternOn({ page })
  await goToStep({ page, step: 'share' })
  await pickFigure({ page, label: FIGURES[0].label })
  await expect.poll(async () => (await drapes({ page })).length, { timeout: 90_000 }).toBe(1)

  const image = page.waitForEvent('download', { timeout: 90_000 })
  await pickFigure({ page, label: FIGURES[2].label })
  expect(await drapes({ page })).toHaveLength(1)
  await page.getByRole('button', { name: 'Download PNG' }).click()
  await image
  const made = await drapes({ page })
  expect(made).toHaveLength(2)
  expect(made[1]).toMatchObject({ settled: true, body: expect.stringContaining(':male:') })
})

test('a ready hoodie keeps its own size: the two bodies wear it differently', async ({ page }) => {
  test.setTimeout(300_000)
  const email = newEmail({ label: 'figure-hoodie' })
  emails.push(email)
  await signIn({ page, email })
  await page.goto('/studio?new=1')
  await page.getByRole('radiogroup', { name: 'Garment' }).getByRole('radio', { name: /^Hoodie/ }).click()
  await page.getByRole('button', { name: 'Create a hoodie' }).click()
  await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+&step=select/)
  await goToStep({ page, step: 'share' })
  const cloth: { width: number; height: number }[] = []
  const fits: string[] = []

  for (const figure of FIGURES) {
    await pickFigure({ page, label: figure.label })
    // The garment is refitted and measured again a moment after the figure is up.
    await page.waitForTimeout(2_500)
    fits.push(await fitSummary({ page }))
    const worn = await read({ page, shot: await stageShot({ page, name: `hoodie-${figure.id}-worn` }) })
    expect(worn.skin).toBeGreaterThan(0.005)
    await pickMannequin({ page, display: 'Ghost' })
    cloth.push(await read({ page, shot: await stageShot({ page, name: `hoodie-${figure.id}-cloth` }) }))
    await pickMannequin({ page, display: 'Figure' })
  }

  console.log(JSON.stringify({ cloth, fits }))
  const [slim, , broad] = cloth.map(({ width, height }) => width / height)
  expect(Math.abs(slim! - broad!) / broad!).toBeGreaterThan(OUTLINE_CHANGE)
  expect(fits[0]).not.toBe(fits[2])
})

test('drape timings @dev-server', async ({ page, hasTouch }) => {
  test.skip(process.env.DRAPE_PERF !== '1', 'A measurement: set DRAPE_PERF=1')
  test.setTimeout(300_000)
  await page.goto('/')
  const cdp = await page.context().newCDPSession(page)
  const rate = hasTouch ? 4 : 1
  await cdp.send('Emulation.setCPUThrottlingRate', { rate })
  const { pattern } = patternTemplateFor({ templateId: 'tee-crew-short', templateVersion: 7 })!
  const rows: string[] = []

  for (const figure of FIGURES) {
    const body = avatarBodyMesh({ scene: await loadFigureScene({ build: figure.build }), measurements: avatarMeasurementsFor({ avatarId: figure.id })! })!
    const result = await page.evaluate(
      async ({ pattern, body }) => {
        const { runDrapeJob } = await import('/src/lib/cloth/drape-job.ts')
        const { buildBodyField } = await import('/src/lib/cloth/body-field.ts')
        const mesh = { ...body, positions: Float32Array.from(body.positions), index: Uint32Array.from(body.index) }
        const best = { field: Infinity, solve: Infinity, settled: false }

        for (let round = 0; round < 2; round += 1) {
          const started = performance.now()
          const field = buildBodyField(mesh)
          const built = performance.now()
          runDrapeJob(
            { type: 'drape', job: round, pattern, body: mesh },
            (message: { type: string; mesh?: { settled: boolean } }) => {
              if (message.type === 'done') best.settled = message.mesh!.settled
            },
            field,
          )
          best.field = Math.min(best.field, built - started)
          best.solve = Math.min(best.solve, performance.now() - built)
        }

        return best
      },
      { pattern, body: { ...body, positions: Array.from(body.positions), index: Array.from(body.index) } },
    )
    expect(result.settled).toBe(true)
    rows.push(`| ${figure.label} | ${Math.round(result.field)} | ${Math.round(result.solve)} |`)
  }

  console.log([`CPU ${rate}x slower`, '| figure | grid ms | solve ms |', '|---|---|---|', ...rows].join('\n'))
})
