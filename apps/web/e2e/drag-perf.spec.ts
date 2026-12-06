import { type Page, expect, test } from '@playwright/test'

import { chooseTool, deleteAccounts, expectSaved, graphicTile, newEmail, panelCanvas, signIn } from './helpers'

/**
 * How long the 3D view takes to show a graphic being dragged on its 2D
 * panel (collaborator feedback, 5 Dec: the garment lagged behind 2D moves
 * on a mid-range laptop). Each pointer move is timed to the end of the
 * next frame the studio draws, the `edit_render` measure (a drag never
 * bumps the revision, so the probe itself skips it). Chrome runs at 4× CPU
 * throttle, about that laptop.
 *
 * A measurement, not a check: it runs only with `E2E_PERF=1` and prints
 * p50/p95 for a PR. `E2E_PERF_BUDGET` (ms) makes p95 an assertion.
 * `E2E_PERF_PROFILE=<file>` saves a CPU profile of the timed drag.
 */

test.skip(!process.env.E2E_PERF, 'set E2E_PERF=1 to measure')
// Installed Chrome, with its GPU: a software renderer would be the bottleneck instead.
test.use({ channel: 'chrome' })

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

const STAGE = 'canvas[aria-describedby="studio-scene-description"]'
const THROTTLE = Number(process.env.E2E_PERF_THROTTLE ?? 4)

type Probe = { result: () => Promise<number> }

/** Times each pointer move on the page to the end of the 3D frame drawn after it. */
async function installProbe({ page }: { page: Page }) {
  return page.locator(STAGE).evaluate((canvas: HTMLCanvasElement) => {
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGL2RenderingContext
    let movedAt: number | null = null
    let done: Promise<number> = Promise.resolve(Number.NaN)
    let finish: ((ms: number) => void) | null = null
    const draw = gl.drawElements.bind(gl)

    window.addEventListener(
      'pointermove',
      () => {
        if (movedAt === null) {
          movedAt = performance.now()
          done = new Promise((resolve) => {
            finish = resolve
          })
        }
      },
      { capture: true },
    )
    // The first draw call after a move is the frame that shows it; the
    // frame's task ends when a timeout queued from inside it runs.
    gl.drawElements = (...args: Parameters<typeof gl.drawElements>) => {
      if (movedAt !== null && finish) {
        const from = movedAt
        const resolve = finish
        movedAt = null
        finish = null
        setTimeout(() => resolve(performance.now() - from), 0)
      }
      return draw(...args)
    }

    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    ;(window as unknown as { dragProbe: Probe }).dragProbe = {
      result: () => Promise.race([done, new Promise<number>((resolve) => setTimeout(() => resolve(Number.NaN), 3000))]),
    }
    return debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : 'unknown'
  })
}

/** Drags the graphic from the panel's middle round a circle, one move per frame. */
async function drag({ page, steps }: { page: Page; steps: number }) {
  const box = (await panelCanvas({ page, panel: 'Front' }).boundingBox())!
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const radius = Math.min(box.width, box.height) * 0.12
  const times: number[] = []

  await page.mouse.move(centre.x, centre.y)
  await page.mouse.down()

  for (let step = 1; step <= steps; step += 1) {
    const turn = (step / steps) * Math.PI * 2
    await page.mouse.move(centre.x + Math.sin(turn) * radius, centre.y - radius + Math.cos(turn) * radius)
    times.push(await page.evaluate(() => (window as unknown as { dragProbe: Probe }).dragProbe.result()))
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))))
  }

  await page.mouse.up()
  return times.filter((value) => Number.isFinite(value))
}

function percentile({ values, p }: { values: number[]; p: number }) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!
}

test('a graphic dragged in 2D reaches the 3D view within a frame budget', async ({ page }) => {
  test.setTimeout(240_000)
  const email = newEmail({ label: 'dragperf' })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })
  await chooseTool({ page, tool: 'Graphics' })
  await graphicTile({ page, label: 'Simple Cross' }).click()
  await expectSaved({ page })
  await expect(page.locator(STAGE)).toBeVisible()
  // Let the model, fonts and images settle before timing.
  await page.waitForTimeout(3000)
  const renderer = await installProbe({ page })

  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
  await drag({ page, steps: 10 })
  await expectSaved({ page })

  if (process.env.E2E_PERF_PROFILE) {
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.start')
  }

  const times = await drag({ page, steps: 60 })

  if (process.env.E2E_PERF_PROFILE) {
    const { profile } = await cdp.send('Profiler.stop')
    ;(await import('node:fs')).writeFileSync(process.env.E2E_PERF_PROFILE, JSON.stringify(profile))
  }

  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })

  const p50 = percentile({ values: times, p: 50 })
  const p95 = percentile({ values: times, p: 95 })
  console.log(`drag edit_render at ${THROTTLE}× throttle (${renderer}), ${times.length} moves: p50 ${p50.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms`)
  expect(times.length).toBeGreaterThan(50)

  if (process.env.E2E_PERF_BUDGET) {
    expect(p95).toBeLessThanOrEqual(Number(process.env.E2E_PERF_BUDGET))
  }
})
