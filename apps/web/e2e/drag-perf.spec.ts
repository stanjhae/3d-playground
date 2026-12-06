import { type CDPSession, type Page, expect, test } from '@playwright/test'

import { chooseTool, deleteAccounts, expectSaved, graphicTile, newEmail, panelCanvas, signIn } from './helpers'

/**
 * How long the 3D view takes to show a graphic being dragged on its 2D
 * panel (collaborator feedback, 5 Dec: the garment lagged behind 2D moves
 * on a mid-range laptop). Each pointer move is timed to the end of the
 * next frame the studio draws, the `edit_render` measure (a drag never
 * bumps the revision, so the probe itself skips it). Chrome runs at 4× CPU
 * throttle, about that laptop.
 *
 * A phone (375×812) shows the flat sides or the 3D garment, one at a time,
 * so there the drag that matters is a finger on the garment itself: the
 * phone test drags the graphic on the 3D view by touch, the way a phone
 * sends it, timed the same way (P4, 6 Dec).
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

/** A pointer that drags: the mouse, or one finger sent through CDP as a phone sends touches. */
type Pointer = {
  down: (point: { x: number; y: number }) => Promise<void>
  move: (point: { x: number; y: number }) => Promise<void>
  up: () => Promise<void>
}

function mousePointer({ page }: { page: Page }): Pointer {
  return {
    down: async ({ x, y }) => {
      await page.mouse.move(x, y)
      await page.mouse.down()
    },
    move: ({ x, y }) => page.mouse.move(x, y),
    up: () => page.mouse.up(),
  }
}

function touchPointer({ cdp }: { cdp: CDPSession }): Pointer {
  return {
    down: async ({ x, y }) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    },
    move: async ({ x, y }) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] })
    },
    up: async () => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    },
  }
}

type Spot = { x: number; y: number }
/** Where a drag starts and how far round it goes, in screen pixels. */
type DragPath = { centre: Spot; radius: number }

/** The graphic on the 2D front panel: it lands in the middle. */
async function panelPath({ page }: { page: Page }): Promise<DragPath> {
  const box = (await panelCanvas({ page, panel: 'Front' }).boundingBox())!
  return { centre: { x: box.x + box.width / 2, y: box.y + box.height / 2 }, radius: Math.min(box.width, box.height) * 0.12 }
}

/** The graphic on the 3D garment: the screen point over its place on the front, through the canvas's own lookup. */
async function clothPath({ page }: { page: Page }): Promise<DragPath> {
  await expectSaved({ page })
  const designId = new URL(page.url()).searchParams.get('cloud')!
  const layer = await page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token as string
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    const head = (await response.json()).head as { content: { panels: { front: { layers: Array<{ kind: string; x: number; y: number }> } } } }
    return head.content.panels.front.layers.find((entry) => entry.kind === 'image')!
  }, designId)
  const found = await page.locator(STAGE).evaluate((node, want) => {
    type Lookup = (clientX: number, clientY: number) => { panel: string; x: number; y: number } | null
    const lookup = (node as HTMLCanvasElement & { flvPanelPointAt?: Lookup }).flvPanelPointAt
    const rect = node.getBoundingClientRect()
    let best: { x: number; y: number; distance: number } | null = null

    for (let row = 0; row <= 64 && lookup; row += 1) {
      for (let column = 0; column <= 64; column += 1) {
        const x = rect.left + (rect.width * column) / 64
        const y = rect.top + (rect.height * row) / 64
        const point = lookup(x, y)

        if (point?.panel === 'front') {
          const distance = Math.hypot(point.x - want.x, point.y - want.y)

          if (!best || distance < best.distance) {
            best = { x, y, distance }
          }
        }
      }
    }

    return best ? { x: best.x, y: best.y, width: rect.width, height: rect.height } : null
  }, layer)
  expect(found, 'the graphic on the 3D view').not.toBeNull()
  // A small circle: the mark stays on the front while it goes round.
  return { centre: { x: found!.x, y: found!.y }, radius: Math.min(found!.width, found!.height) * 0.05 }
}

/** Drags the graphic round a circle from its place, one move per frame. */
async function drag({ page, steps, pointer, path }: { page: Page; steps: number; pointer: Pointer; path: DragPath }) {
  const { centre, radius } = path
  const times: number[] = []

  await pointer.down(centre)

  for (let step = 1; step <= steps; step += 1) {
    const turn = (step / steps) * Math.PI * 2
    await pointer.move({ x: centre.x + Math.sin(turn) * radius, y: centre.y - radius + Math.cos(turn) * radius })
    times.push(await page.evaluate(() => (window as unknown as { dragProbe: Probe }).dragProbe.result()))
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))))
  }

  await pointer.up()
  return times.filter((value) => Number.isFinite(value))
}

function percentile({ values, p }: { values: number[]; p: number }) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!
}

/** Opens a new tee with one graphic on the front, ready to drag. */
async function graphicOnTheFront({ page }: { page: Page }) {
  const email = newEmail({ label: 'dragperf' })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })
  await chooseTool({ page, tool: 'Graphics' })
  await graphicTile({ page, label: 'Simple Cross' }).click()
  await expectSaved({ page })
  // Attached, not visible: a phone shows the flat sides here, with the garment a tap away.
  await expect(page.locator(STAGE)).toBeAttached()
  // Let the model, fonts and images settle before timing.
  await page.waitForTimeout(3000)
}

/** Warms up, then times a 60-move drag at THROTTLE and prints p50/p95. */
async function timeDrag({ page, label, touch, path }: { page: Page; label: string; touch: boolean; path: DragPath }) {
  const renderer = await installProbe({ page })
  const cdp = await page.context().newCDPSession(page)
  const pointer = touch ? touchPointer({ cdp }) : mousePointer({ page })
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
  await drag({ page, steps: 10, pointer, path })
  await expectSaved({ page })

  if (process.env.E2E_PERF_PROFILE) {
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.start')
  }

  const times = await drag({ page, steps: 60, pointer, path })

  if (process.env.E2E_PERF_PROFILE) {
    const { profile } = await cdp.send('Profiler.stop')
    ;(await import('node:fs')).writeFileSync(process.env.E2E_PERF_PROFILE, JSON.stringify(profile))
  }

  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })

  const p50 = percentile({ values: times, p: 50 })
  const p95 = percentile({ values: times, p: 95 })
  console.log(`${label}: drag edit_render at ${THROTTLE}× throttle (${renderer}), ${times.length} moves: p50 ${p50.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms`)
  expect(times.length).toBeGreaterThan(50)

  if (process.env.E2E_PERF_BUDGET) {
    expect(p95).toBeLessThanOrEqual(Number(process.env.E2E_PERF_BUDGET))
  }
}

test('a graphic dragged in 2D reaches the 3D view within a frame budget', async ({ page }) => {
  test.setTimeout(240_000)
  await graphicOnTheFront({ page })
  await timeDrag({ page, label: 'Desktop 1280×800', touch: false, path: await panelPath({ page }) })
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })

  test('a graphic dragged with a finger reaches the 3D view within a frame budget', async ({ page }) => {
    test.setTimeout(240_000)
    await graphicOnTheFront({ page })
    const garment = page.getByRole('radio', { name: '3D garment' })
    await garment.click()
    await expect(garment).toHaveAttribute('aria-checked', 'true')
    await expect(page.locator(STAGE)).toBeVisible()
    await page.waitForTimeout(2000)
    await timeDrag({ page, label: 'Phone 375×812, on the 3D garment', touch: true, path: await clothPath({ page }) })
  })
})
