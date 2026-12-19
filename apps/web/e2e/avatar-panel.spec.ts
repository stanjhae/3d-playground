import { type Page, expect, test } from '@playwright/test'

import { TRY_ON_UNAVAILABLE_NOTE } from '../src/lib/try-on'

import { createTee, deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/**
 * The Avatar panel on a phone (client on a 392 px Samsung, 19 Dec): a
 * Pattern design is never worn on a figure (`isTryOnAvailable`), so the
 * panel says so and offers no figure or size; a figure picked before is
 * kept. On the tee, a picked figure wears it. Runs in `chromium-touch`.
 *
 * `AVATAR_EVIDENCE=before|after` also runs the evidence test, which saves
 * 392 px pictures of a tee, a crop top (a real model) and a Pattern design
 * on two figures to `docs/evidence/2026-12-19-avatar-panel/`:
 *
 *   AVATAR_EVIDENCE=after pnpm e2e --project=chromium-touch avatar-panel
 */

const PHONE = { width: 392, height: 850 }
const EVIDENCE = process.env.AVATAR_EVIDENCE
const EVIDENCE_DIR = '../../docs/evidence/2026-12-19-avatar-panel'
const emails: string[] = []

test.beforeEach(async ({ page, browserName, hasTouch }) => {
  // A phone's taps: the touch projects only (the desktop `chromium` one matches every spec).
  test.skip(browserName !== 'chromium' || !hasTouch, 'CDP touch emulation: Chromium with hasTouch')
  await page.setViewportSize(PHONE)
})

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

// Opening the studio compiles the 3D stage: on a busy machine that outlasts `expectSaved`'s wait.
async function expectOpened({ page }: { page: Page }) {
  await expect(page.getByRole('status').filter({ hasText: 'Saved at' })).toBeVisible({ timeout: 90_000 })
}

async function goToStep({ page, step }: { page: Page; step: 'select' | 'share' }) {
  const url = new URL(page.url())
  url.searchParams.set('step', step)
  await page.goto(url.toString())
  await expectOpened({ page })
}

async function savedAvatar({ page }: { page: Page }) {
  const designId = new URL(page.url()).searchParams.get('cloud')!
  return page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
    return ((await response.json()).head.content.avatar?.id as string | undefined) ?? null
  }, designId)
}

function figureTile({ page, label }: { page: Page; label: string }) {
  return page.getByRole('button', { name: label, exact: true })
}

async function pickFigure({ page, label }: { page: Page; label: string }) {
  const tile = figureTile({ page, label })
  await tile.scrollIntoViewIfNeeded()

  if ((await tile.getAttribute('aria-pressed')) !== 'true') {
    await tile.tap()
  }

  await expect(tile).toHaveAttribute('aria-pressed', 'true')
}

async function turnPatternOn({ page }: { page: Page }) {
  await goToStep({ page, step: 'select' })
  const pattern = page.getByRole('switch', { name: 'Pattern', exact: true })
  await pattern.scrollIntoViewIfNeeded()
  await pattern.click()
  await expect(page.getByTestId('pattern-drape-state')).toHaveAttribute('data-state', 'ready', { timeout: 120_000 })
}

/** The stage, less its view buttons, scrolled to the top. */
async function stageShot({ page }: { page: Page }) {
  await page.evaluate(() => window.scrollTo(0, 0))
  const box = (await page.locator('canvas[data-engine]').boundingBox())!
  return page.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: box.height - 64 } })
}

/** Waits out a camera move and the figure loading. */
async function settle({ page }: { page: Page }) {
  await page.waitForTimeout(2_500)
  await expect(page.getByRole('status').filter({ hasText: /Loading artwork/ })).toHaveCount(0, { timeout: 20_000 })
}

/** The share of a picture's pixels that are skin (warm: red well over blue), as `fit-evidence.spec.ts` reads it. */
function skinShare({ page, shot }: { page: Page; shot: Buffer }) {
  return page.evaluate(async (data) => {
    const image = new Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const pixels = context.getImageData(0, 0, image.width, image.height).data
    let skin = 0

    for (let p = 0; p < pixels.length; p += 4) {
      const [r, g, b] = [pixels[p]!, pixels[p + 1]!, pixels[p + 2]!]
      if (r > 90 && r - b > 22 && r >= g) skin += 1
    }

    return skin / (pixels.length / 4)
  }, shot.toString('base64'))
}

/** The Feedback tab sits over the page's right edge; it isn't the studio. */
async function hideFeedback({ page }: { page: Page }) {
  await page.evaluate(() => document.querySelectorAll<HTMLElement>('[data-feedback-button]').forEach((element) => (element.style.visibility = 'hidden')))
}

async function evidenceShot({ page, name }: { page: Page; name: string }) {
  await hideFeedback({ page })
  await page.screenshot({ path: `${EVIDENCE_DIR}/${name}-${EVIDENCE}.png` })
}

test('a Pattern design: the Avatar panel says why there is no figure, offers none, and keeps the one saved', async ({ page }) => {
  test.setTimeout(300_000)
  const email = newEmail({ label: 'avatar-pattern' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectOpened({ page })

  // A figure picked while it was a plain tee, saved with the design.
  await goToStep({ page, step: 'share' })
  await pickFigure({ page, label: 'Tall · Male' })
  await expect.poll(() => savedAvatar({ page }), { timeout: 20_000 }).toBe('atelier-tall')
  await expectSaved({ page })

  await turnPatternOn({ page })
  await goToStep({ page, step: 'share' })

  const panel = page.locator('#studio-avatar')
  const note = panel.getByTestId('avatar-unavailable-note')
  await expect(note).toHaveText(TRY_ON_UNAVAILABLE_NOTE)
  // Said, not only shown: the figures are one disabled group the sentence describes.
  const figures = panel.getByRole('group', { name: 'Figures' })
  await expect(figures).toHaveAttribute('disabled', '')
  await expect(figures).toHaveAccessibleDescription(TRY_ON_UNAVAILABLE_NOTE)
  const tall = figureTile({ page, label: 'Tall · Male' })
  await expect(tall).toBeDisabled()
  await expect(tall).toHaveAttribute('aria-pressed', 'true')
  // No sizes or Figure / Ghost to pick: neither would change anything.
  await expect(page.getByRole('radiogroup', { name: 'Garment size' })).toHaveCount(0)
  await expect(page.getByRole('radiogroup', { name: 'Mannequin' })).toHaveCount(0)

  // A tap on a figure changes nothing, and the saved one stays.
  await figureTile({ page, label: 'Broad · Male' }).tap({ force: true })
  await expect(tall).toHaveAttribute('aria-pressed', 'true')
  expect(await savedAvatar({ page })).toBe('atelier-tall')

  // And no figure is drawn.
  await settle({ page })
  expect(await skinShare({ page, shot: await stageShot({ page }) })).toBe(0)

  // Every target is at least 44 px tall.
  for (const target of await panel.locator('button').filter({ visible: true }).all()) {
    expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }
})

test('a plain tee: the panel is as it was, and a picked figure wears the tee', async ({ page }) => {
  test.setTimeout(240_000)
  const email = newEmail({ label: 'avatar-tee' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectOpened({ page })
  await goToStep({ page, step: 'share' })

  await expect(page.getByTestId('avatar-unavailable-note')).toHaveCount(0)
  await settle({ page })
  expect(await skinShare({ page, shot: await stageShot({ page }) })).toBeLessThan(0.002)

  await pickFigure({ page, label: 'Tall · Male' })
  await expect(page.getByRole('radiogroup', { name: 'Garment size' })).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: 'Mannequin' })).toBeVisible()
  // The figure is drawn: its skin shows on the stage.
  await expect.poll(async () => {
    await settle({ page })
    return skinShare({ page, shot: await stageShot({ page }) })
  }, { timeout: 60_000 }).toBeGreaterThan(0.01)
})

test('the three cases on two figures (evidence)', async ({ page }) => {
  test.skip(!EVIDENCE, 'evidence only: set AVATAR_EVIDENCE=before|after')
  test.setTimeout(600_000)
  const email = newEmail({ label: 'avatar-evidence' })
  emails.push(email)
  await signIn({ page, email })

  const onFigures = async ({ prefix }: { prefix: string }) => {
    for (const [label, file] of [
      ['Compact · Male', 'compact-male'],
      ['Broad · Male', 'broad-male'],
    ] as const) {
      const tile = figureTile({ page, label })

      if (await tile.isEnabled()) {
        await pickFigure({ page, label })
      }

      await settle({ page })
      await page.evaluate(() => window.scrollTo(0, 0))
      await evidenceShot({ page, name: `${prefix}-${file}` })
    }

    // The panel itself, as a phone shows it.
    await page.locator('#studio-avatar').scrollIntoViewIfNeeded()
    await evidenceShot({ page, name: `${prefix}-panel` })
  }

  await createTee({ page })
  await expectOpened({ page })
  await goToStep({ page, step: 'share' })
  await onFigures({ prefix: 'tee' })

  await page.goto('/studio?new=1')
  await page.getByRole('radiogroup', { name: 'Garment' }).getByRole('radio', { name: /^Crop top/ }).click()
  await page.getByRole('button', { name: 'Create a crop top' }).click()
  await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+&step=select/)
  await expectOpened({ page })
  await goToStep({ page, step: 'share' })
  await onFigures({ prefix: 'crop' })

  await page.goto('/studio')
  await createTee({ page })
  await expectOpened({ page })
  await turnPatternOn({ page })
  await goToStep({ page, step: 'share' })
  await onFigures({ prefix: 'pattern' })
})
