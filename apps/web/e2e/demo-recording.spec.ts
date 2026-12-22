import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { type Page, expect, test } from '@playwright/test'

import TRAILER from '../src/components/landing/trailer-cut.json' with { type: 'json' }
import {
  chooseTool,
  deleteAccounts,
  drawStroke,
  expectSaved,
  focusSide,
  graphicTile,
  latestCode,
  materialsTab,
  newEmail,
  openPanel,
  panelCanvas,
  passTermsGate,
  signIn,
  STUDIO_STAGE,
} from './helpers'

/**
 * Recorded fallback for the 1 Dec demo (#201). Plays docs/demo.md's
 * five-minute script against the preview build, slowly enough to watch,
 * and saves the video as `demo-fallback.webm` in the repo root (ignored
 * by git). Runs only on request, after `node scripts/demo-reset.mjs`:
 *
 *   RECORD=1 E2E_BASE_URL=http://localhost:4173 pnpm e2e demo-recording
 */

const EMAIL = 'demo@example.test'
const SIZE = { width: 1440, height: 900 }
const OUTPUT = fileURLToPath(new URL('../demo-fallback.webm', import.meta.url))


/** A pause so a viewer can follow what just happened. */
function beat({ page, ms = 1_200 }: { page: Page; ms?: number }) {
  return page.waitForTimeout(ms)
}

test('demo fallback recording', async ({ browser }) => {
  test.skip(process.env.RECORD !== '1', 'Set RECORD=1 to record the demo fallback video')
  const page = await browser.newPage({ viewport: SIZE, recordVideo: { dir: fileURLToPath(new URL('../test-results/', import.meta.url)), size: SIZE } })
  test.setTimeout(300_000)

  // Sign in with the code from Mailpit.
  await page.goto('/sign-in?returnTo=%2Fstudio')
  await beat({ page })
  const requested = Date.now() - 2_000
  await page.getByRole('textbox', { name: 'Email' }).pressSequentially(EMAIL, { delay: 60 })
  await page.getByRole('button', { name: 'Email me a code' }).click()
  const code = await latestCode({ email: EMAIL, after: requested })
  await beat({ page })
  await page.getByRole('textbox', { name: '6-digit code' }).pressSequentially(code, { delay: 120 })
  await page.getByRole('button', { name: 'Sign in' }).click()

  // My Studio → the draft.
  await expect(page).toHaveURL(/\/studio$/)
  await passTermsGate({ page })
  await expect(page.getByRole('link', { name: 'Studio draft' })).toBeVisible()
  await beat({ page, ms: 2_500 })
  await page.getByRole('link', { name: 'Studio draft' }).click()
  await expect(panelCanvas({ page, panel: 'Front' })).toBeVisible()
  await expectSaved({ page })
  await beat({ page, ms: 2_500 })

  // Draw on the front, type on the back, mark a sleeve.
  await drawStroke({ page, panel: 'Front' })
  await beat({ page })
  await chooseTool({ page, tool: 'Text' })
  await focusSide({ page, panel: 'Back' })
  await page.getByPlaceholder('Your text').pressSequentially('HELLO', { delay: 100 })
  const back = await panelCanvas({ page, panel: 'Back' }).boundingBox()
  await page.mouse.click(back!.x + back!.width / 2, back!.y + back!.height / 4)
  await beat({ page })
  await chooseTool({ page, tool: 'Draw' })
  // The tool, not the Brush option group's title (Phase 2), which has the same name.
  await page.getByRole('button', { name: 'Brush', exact: true }).and(page.locator('[aria-pressed]')).click()
  await drawStroke({ page, panel: 'Right sleeve' })
  await expectSaved({ page })
  await beat({ page, ms: 2_500 })

  // A named checkpoint, then restore the seeded "First pass".
  const history = page.getByRole('complementary', { name: 'Version history' })
  await history.getByRole('button', { name: 'Show' }).click()
  await beat({ page })
  await history.getByRole('button', { name: 'Save checkpoint' }).click()
  await page.getByLabel('Checkpoint name').pressSequentially('Live demo', { delay: 80 })
  await history.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(history.getByRole('listitem').filter({ hasText: 'Live demo' })).toBeVisible()
  await beat({ page, ms: 2_000 })
  const firstPass = history.getByRole('listitem').filter({ hasText: 'First pass' })
  await firstPass.scrollIntoViewIfNeeded()
  await beat({ page })
  await firstPass.getByRole('button', { name: 'Restore', exact: true }).click()
  await beat({ page })
  await history.getByRole('dialog', { name: /^Restore version/ }).getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(history.getByRole('listitem').first()).toContainText(/restore/i)
  await expectSaved({ page })
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }))
  await beat({ page, ms: 2_500 })

  // Publish the restored version.
  await openPanel({ page, name: 'Publish' })
  await expect(page).toHaveURL(/step=share/)
  await expectSaved({ page })
  await beat({ page })
  await page.getByRole('button', { name: 'Publish…' }).click()
  await beat({ page })
  await page.getByRole('button', { name: 'Confirm publish' }).click()
  const link = page.getByRole('link', { name: /\/s\/(?:[a-f0-9]{16}|[a-z0-9-]+-[a-z0-9]{4})$/ })
  await expect(link).toBeVisible({ timeout: 120_000 })
  await beat({ page, ms: 2_500 })
  const shareUrl = (await link.getAttribute('href'))!
  const studioUrl = page.url()

  // The public page. One tab keeps the recording in one file; the page is
  // the same signed in or out.
  await page.goto(shareUrl)
  await expect(page.getByRole('heading', { name: 'Studio draft' })).toBeVisible()
  await expect(page.getByRole('img')).toHaveCount(5)
  await beat({ page, ms: 4_000 })

  // Unpublish: the link is gone at once.
  await page.goto(studioUrl)
  await expect(page.getByRole('button', { name: 'Unpublish', exact: true })).toBeVisible()
  await beat({ page })
  await page.getByRole('button', { name: 'Unpublish', exact: true }).click()
  await page.getByRole('button', { name: 'Yes, unpublish' }).click()
  await expect(page.getByRole('button', { name: 'Publish…' })).toBeVisible()
  await beat({ page, ms: 2_000 })
  await page.goto(shareUrl)
  await expect(page.getByRole('heading', { name: 'This design is not available' })).toBeVisible()
  await beat({ page, ms: 3_000 })

  await page.close()
  await page.video()!.saveAs(OUTPUT)
})


/* ------------------------------------------------------------ the trailer */

/**
 * The landing hero's trailer (`HeroTrailer`): the real studio, step by step,
 * from picking a garment to a vote, plus the finished design it opens on.
 * Recorded with the browser's own screencast (JPEG frames as they are drawn,
 * sharper and smoother than Playwright's video), each step marked so
 * `scripts/bake-landing-clip.mjs` can cut it to its length in
 * `src/components/landing/trailer-cut.json`. One command does both:
 *
 *   node scripts/bake-landing-clip.mjs --record
 *
 * which runs this against a fresh dev server and local Supabase (sign-in by
 * Mailpit code, as the suite does), leaves the frames in `trailer-frames/`
 * (ignored by git), then bakes `public/landing/trailer-*.{mp4,webp}`.
 */
const STAGE = { width: 768, height: 960 }
const SCALE = 1.25
const FRAMES = fileURLToPath(new URL('../trailer-frames/', import.meta.url))
const SHOTS = process.env.TRAILER_SHOTS

type Frame = { file: string; t: number; reel: string }

/** The screencast: every frame a page draws, with when it was drawn. */
class Reel {
  frames: Frame[] = []
  cuts: Record<string, { reel: string; from: number; to: number }> = {}
  private count = 0

  async film({ page, reel }: { page: Page; reel: string }) {
    const cdp = await page.context().newCDPSession(page)
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      const file = `${reel}-${String(this.count++).padStart(5, '0')}.jpg`
      writeFileSync(`${FRAMES}${file}`, Buffer.from(data, 'base64'))
      this.frames.push({ file, reel, t: metadata.timestamp ?? Date.now() / 1000 })
      void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => undefined)
    })
    await cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 92,
      maxWidth: Math.round(STAGE.width * SCALE),
      maxHeight: Math.round(STAGE.height * SCALE),
      everyNthFrame: 1,
    })
    return async () => {
      await cdp.send('Page.stopScreencast').catch(() => undefined)
    }
  }

  /** Marks one step: what `run` does on `page`, ending on a beat so its result is seen. */
  async cut({ id, page, reel, hold = 900, run }: { id: string; page: Page; reel: string; hold?: number; run: () => Promise<void> }) {
    const from = Date.now() / 1000
    await run()
    await page.waitForTimeout(hold)
    this.cuts[id] = { reel, from, to: Date.now() / 1000 }

    if (SHOTS) {
      await page.screenshot({ path: `${SHOTS}/${id}.png` })
    }
  }
}

/**
 * A pointer the viewer can follow: a soft dot where the mouse is and a ring
 * where it presses (the screencast draws no cursor).
 */
async function showPointer({ page }: { page: Page }) {
  await page.addInitScript(() => {
    const style = `
      #flv-reel-pointer { position: fixed; z-index: 2147483647; width: 26px; height: 26px; margin: -13px 0 0 -13px; border-radius: 50%;
        background: rgb(11 13 18 / 0.28); border: 2px solid rgb(255 255 255 / 0.9); box-shadow: 0 2px 8px rgb(0 0 0 / 0.25);
        pointer-events: none; transition: transform 120ms ease-out; left: -40px; top: -40px; }
      #flv-reel-pointer.down { transform: scale(0.7); background: rgb(224 20 31 / 0.45); }
      .flv-reel-ring { position: fixed; z-index: 2147483646; width: 56px; height: 56px; margin: -28px 0 0 -28px; border-radius: 50%;
        border: 3px solid rgb(224 20 31 / 0.85); pointer-events: none; animation: flv-reel-ring 520ms ease-out forwards; }
      @keyframes flv-reel-ring { from { transform: scale(0.3); opacity: 1 } to { transform: scale(1.1); opacity: 0 } }`
    const mount = () => {
      if (document.getElementById('flv-reel-pointer')) return
      const sheet = document.createElement('style')
      sheet.textContent = style
      document.head.append(sheet)
      const dot = document.createElement('div')
      dot.id = 'flv-reel-pointer'
      document.body.append(dot)
      const at = (event: PointerEvent) => {
        dot.style.left = `${event.clientX}px`
        dot.style.top = `${event.clientY}px`
      }
      window.addEventListener('pointermove', at, true)
      window.addEventListener('pointerdown', (event) => {
        at(event)
        dot.classList.add('down')
        const ring = document.createElement('div')
        ring.className = 'flv-reel-ring'
        ring.style.left = `${event.clientX}px`
        ring.style.top = `${event.clientY}px`
        document.body.append(ring)
        window.setTimeout(() => ring.remove(), 600)
      }, true)
      window.addEventListener('pointerup', () => dot.classList.remove('down'), true)
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount)
    else mount()
  })
}

/** Moves the pointer to `target` in a visible glide, then clicks it. */
async function press({ page, target, force = false }: { page: Page; target: import('@playwright/test').Locator; force?: boolean }) {
  await glideTo({ page, target, force })
  await target.click({ force })
}

/** Moves the pointer onto `target`, as a hand would, without pressing. */
async function glideTo({ page, target, force = false }: { page: Page; target: import('@playwright/test').Locator; force?: boolean }) {
  if (force) {
    await target.evaluate((element) => element.scrollIntoView({ block: 'nearest' }))
  } else {
    await target.scrollIntoViewIfNeeded()
  }

  const box = (await target.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 10 })
  await page.waitForTimeout(120)
}

/** Folds the flat sides away again, so the 3D garment has the stage. */
async function hideFlatSides({ page }: { page: Page }) {
  const hide = page.getByRole('button', { name: 'Hide flat sides', exact: true })

  if (await hide.isVisible()) {
    await press({ page, target: hide })
  }
}

/** Puts the layer just added at (`x`, `y`) on its side, 0–1 from its bottom left. */
async function moveSelected({ page, x, y }: { page: Page; x: number; y: number }) {
  await page.evaluate(
    async ({ x, y }) => {
      const { useEditorStore } = await import('/src/lib/editor-store.ts')
      const state = useEditorStore.getState()

      if (state.selectedLayerId) {
        state.updateLayer({ layerId: state.selectedLayerId, patch: { x, y } as never })
      }
    },
    { x, y },
  )
}

/** One editor store action, for what has no single control to press (dev server only). */
function store({ page, action, args }: { page: Page; action: string; args: Record<string, unknown> }) {
  return page.evaluate(
    async ({ action, args }) => {
      const { useEditorStore } = await import('/src/lib/editor-store.ts')
      const state = useEditorStore.getState() as unknown as Record<string, (input: unknown) => unknown>
      return state[action]!(args)
    },
    { action, args },
  )
}

test('landing trailer', async ({ browser }) => {
  test.skip(process.env.RECORD !== 'trailer', 'Set RECORD=trailer (or run scripts/bake-landing-clip.mjs --record) to record the trailer')
  test.setTimeout(600_000)
  rmSync(FRAMES, { recursive: true, force: true })
  mkdirSync(FRAMES, { recursive: true })
  if (SHOTS) mkdirSync(SHOTS, { recursive: true })
  const reel = new Reel()
  const designer = newEmail({ label: 'trailer' })
  const voter = newEmail({ label: 'trailer-voter' })
  const emails = [designer, voter]

  try {
    const context = await browser.newContext({ viewport: STAGE, deviceScaleFactor: SCALE })
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    await showPointer({ page })
    await signIn({ page, email: designer })
    await page.goto('/studio?new=true')
    const garments = page.getByRole('list', { name: 'Garments' })
    await expect(garments).toBeVisible()
    await page.waitForTimeout(1_500)
    const stop = await reel.film({ page, reel: 'studio' })

    // Pick a garment: a look along the gallery, then the tee.
    const scene = page.getByRole('img', { name: /^3D preview: / })
    await reel.cut({
      id: 'garment',
      page,
      reel: 'studio',
      hold: 500,
      run: async () => {
        // A press opens the studio, so the look along ends resting on the tee.
        for (const garment of ['hoodie', 'coat', 'tee']) {
          await glideTo({ page, target: garments.locator(`[data-garment-tile="${garment}"]`) })
          await page.waitForTimeout(250)
        }
      },
    })
    // Pressed off camera: the page that opens the design is blank for a moment.
    await garments.locator('[data-garment-tile="tee"]').click()
    await expect(scene).toBeVisible({ timeout: 60_000 })
    await page.waitForTimeout(2_000)

    // Colour and fabric.
    await openPanel({ page, name: 'Colour & fabric' })
    await reel.cut({
      id: 'colour',
      page,
      reel: 'studio',
      run: async () => {
        await materialsTab({ page, name: 'Colour' })
        await press({ page, target: page.getByRole('button', { name: 'Navy', exact: true }) })
      },
    })
    // Its first change made the draft a design, which can be named (off camera).
    await expect(page).toHaveURL(/\/create\?.*cloud=[0-9a-f-]+/, { timeout: 30_000 })
    const name = page.getByRole('textbox', { name: 'Design name' })
    await name.fill('Sunday Club')
    await name.press('Enter')
    await reel.cut({
      id: 'fabric',
      page,
      reel: 'studio',
      run: async () => {
        await press({ page, target: page.getByRole('tablist', { name: 'Materials' }).getByRole('tab', { name: 'Fabric', exact: true }) })
        await press({ page, target: page.getByRole('button', { name: 'Linen Medium', exact: true }) })
      },
    })
    // The Patterns step: two colours blended, then patterns in the garment's own colours.
    const patterns = page.getByRole('region', { name: 'Patterns', exact: true }).filter({ visible: true })
    await reel.cut({
      id: 'gradient',
      page,
      reel: 'studio',
      run: async () => {
        await press({ page, target: page.locator('[data-rail-entry="patterns"]').filter({ visible: true }).first() })
        await press({ page, target: patterns.getByRole('tab', { name: /^Patterns in your colours/ }) })
        await press({ page, target: patterns.getByRole('button', { name: 'Gradient', exact: true }) })
      },
    })
    await reel.cut({
      id: 'pattern',
      page,
      reel: 'studio',
      run: async () => {
        await press({ page, target: patterns.getByRole('button', { name: 'Houndstooth', exact: true }) })
        await page.waitForTimeout(700)
        await press({ page, target: patterns.getByRole('button', { name: 'Stripe', exact: true }) })
        // Navy on ivory, as its pattern settings would set it.
        await store({ page, action: 'setBaseStyle', args: { colors: ['#1f2a44', '#f3efe6'] } })
      },
    })

    // Draw on the garment itself, in 3D, facing it.
    await chooseTool({ page, tool: 'Draw' })
    await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: 'Front', exact: true }).click()
    await page.waitForTimeout(1_200)
    await reel.cut({
      id: 'draw',
      page,
      reel: 'studio',
      run: async () => {
        await store({ page, action: 'setPaintColor', args: { paintColor: '#e0141f' } })
        await store({ page, action: 'setPaintWidth', args: { paintWidth: 0.008 } })
        const stage = (await page.locator(STUDIO_STAGE).boundingBox())!
        // Two waves across the hem, drawn as a hand would.
        for (const row of [0.6, 0.62]) {
          const wave = Array.from({ length: 25 }, (_, step) => {
            const t = step / 24
            return [stage.x + stage.width * (0.32 + 0.3 * t), stage.y + stage.height * (row + 0.006 * Math.sin(t * Math.PI * 4))] as const
          })
          await page.mouse.move(...wave[0]!, { steps: 6 })
          await page.mouse.down()

          for (const point of wave.slice(1)) {
            await page.mouse.move(...point, { steps: 2 })
          }

          await page.mouse.up()
        }
      },
    })

    // Words.
    await reel.cut({
      id: 'text',
      page,
      reel: 'studio',
      run: async () => {
        await chooseTool({ page, tool: 'Text' })
        await store({ page, action: 'setTextColor', args: { textColor: '#e0141f' } })
        const field = page.getByPlaceholder('Your text')
        await press({ page, target: field })
        await page.keyboard.type('SUNDAY CLUB', { delay: 40 })
        // Placed for you high on the chest, as two lines in one group.
        await page.keyboard.press('Enter')
      },
    })

    // A graphic from the library.
    await reel.cut({
      id: 'graphics',
      page,
      reel: 'studio',
      run: async () => {
        await chooseTool({ page, tool: 'Graphics' })
        // The library shows its first page: the wreath is found by name.
        const search = page.getByRole('textbox', { name: /^Search/ }).or(page.getByPlaceholder(/^Search: /)).first()
        await press({ page, target: search })
        await page.keyboard.type('laurel', { delay: 60 })
        await press({ page, target: graphicTile({ page, label: 'Laurel Wreath' }) })
        await moveSelected({ page, x: 0.4, y: 0.42 })
        await hideFlatSides({ page })
      },
    })

    // Pockets and buttons, sewn on in 3D.
    await reel.cut({
      id: 'trims',
      page,
      reel: 'studio',
      hold: 1_500,
      run: async () => {
        await chooseTool({ page, tool: 'Pockets & buttons' })
        const trims = page.getByTestId('garment-trims')
        const stage = (await page.locator(STUDIO_STAGE).boundingBox())!
        // Pressed, then the spot on the cloth: beside the crest, clear of the words.
        for (const [name, x, y] of [['Add pocket', 0.6, 0.52], ['Add button', 0.6, 0.49]] as const) {
          await press({ page, target: trims.getByRole('button', { name }) })
          await page.mouse.move(stage.x + stage.width * x, stage.y + stage.height * y, { steps: 10 })
          await page.mouse.down()
          await page.mouse.up()
          await page.waitForTimeout(600)
        }
        await expect(page.getByText('Nothing sewn on yet')).toHaveCount(0)
        // Let go of the button just sewn on, so its toolbar doesn't cover the garment.
        // Without hovering it: once nothing is picked, its tooltip would stay up ("Select an item first").
        await page.getByRole('button', { name: 'Deselect', exact: true }).dispatchEvent('click')
        await hideFlatSides({ page })
      },
    })

    // Turned round in 3D.
    await reel.cut({
      id: 'turn',
      page,
      reel: 'studio',
      hold: 300,
      run: async () => {
        for (const view of ['3/4', 'Back', 'Front']) {
          await press({ page, target: page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: view, exact: true }) })
          await page.waitForTimeout(900)
        }
      },
    })

    // On a model, in a setting: the Publish step's photoshoot.
    await openPanel({ page, name: 'Publish' })
    await reel.cut({
      id: 'shoot',
      page,
      reel: 'studio',
      hold: 1_500,
      run: async () => {
        await press({ page, target: page.getByRole('button', { name: 'Broad · Male', exact: true }) })
        await page.waitForTimeout(1_000)
        await press({ page, target: page.getByRole('radiogroup', { name: 'Background' }).getByRole('radio', { name: 'Beach', exact: true }) })
      },
    })

    // The finished design the trailer opens on, turning.
    await reel.cut({
      id: 'finished',
      page,
      reel: 'studio',
      hold: 200,
      run: async () => {
        await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: 'Orbit', exact: true }).click()
        await page.waitForTimeout(2_800)
      },
    })
    await page.getByRole('radiogroup', { name: 'Camera' }).getByRole('radio', { name: 'Front', exact: true }).click()
    await expectSaved({ page })

    // Published, then its page.
    await reel.cut({
      id: 'publish',
      page,
      reel: 'studio',
      hold: 1_200,
      run: async () => {
        await press({ page, target: page.getByRole('button', { name: 'Publish…' }) })
        // Everyone: into Vote, where people can vote on it.
        await press({ page, target: page.getByRole('group', { name: 'Who can vote on it' }).getByRole('radio', { name: /^Everyone/ }) })
        await press({ page, target: page.getByRole('button', { name: 'Confirm publish' }) })
        await expect(page.getByRole('link', { name: /\/s\/[a-z0-9-]+$/ })).toBeVisible({ timeout: 120_000 })
      },
    })
    const shareUrl = (await page.getByRole('link', { name: /\/s\/[a-z0-9-]+$/ }).getAttribute('href'))!
    await stop()

    // Someone else votes for it.
    const visitor = await browser.newContext({ viewport: STAGE, deviceScaleFactor: SCALE })
    const other = await visitor.newPage()
    other.setDefaultTimeout(20_000)
    await showPointer({ page: other })
    // Through My Studio, which asks a new account to accept the terms: without
    // that the first vote opens the terms card and isn't cast.
    await signIn({ page: other, email: voter })
    await other.goto(new URL(shareUrl).pathname)
    await expect(other.getByRole('heading', { name: 'Sunday Club' })).toBeVisible()
    await other.waitForTimeout(1_500)
    const stopVoter = await reel.film({ page: other, reel: 'voter' })
    await reel.cut({
      id: 'vote',
      page: other,
      reel: 'voter',
      // Long, since this cut is sped up: the cast vote is what the trailer ends on.
      hold: 5_000,
      run: async () => {
        // The Vote button breathes, so it is never "stable": press it as it is.
        await press({ page: other, target: other.getByRole('button', { name: 'Vote', exact: true }).first(), force: true })
        await expect(other.getByRole('button', { name: 'Voted', exact: true }).first()).toBeVisible()
      },
    })
    await stopVoter()
    // Kept by the server, not only shown for a moment while it was asked.
    await expect(other.getByText('Before your first vote')).toHaveCount(0)
    await other.reload()
    await expect(other.getByRole('button', { name: 'Voted', exact: true }).first()).toBeVisible({ timeout: 30_000 })

    const missing = TRAILER.cuts.map((cut) => cut.id).filter((id) => !reel.cuts[id])
    expect(missing, 'every cut in trailer-cut.json is recorded').toEqual([])
    writeFileSync(`${FRAMES}reel.json`, JSON.stringify({ scale: SCALE, stage: STAGE, frames: reel.frames, cuts: reel.cuts }, null, 1))
  } finally {
    await deleteAccounts({ emails })
  }
})
