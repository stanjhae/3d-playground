import { type Locator, type Page, expect, test } from '@playwright/test'

import { publishTee, settle } from './a11y'
import { createTee } from './garment-step'
import { deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/**
 * Reduced motion (WCAG 2.3.3, workstream K, 6 Dec): with the setting on,
 * the landing's turntable stays still, the studio's 3D view and a figure
 * tried on in it hold still, and no CSS animation or transition keeps
 * running anywhere. The share page's Runway is covered in share-3d.spec.ts
 * (Next view replaces it).
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test.use({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' })

/**
 * Animations and transitions that still move under reduced motion: any
 * running animation longer than a frame (scroll-driven ones follow the
 * reader's own scrolling and are left out), and any element whose
 * transition takes longer than a frame.
 */
async function stillMoving({ page }: { page: Page }) {
  await settle({ page })
  return page.evaluate(() => {
    const moving: string[] = []
    const label = (element: Element | null) =>
      element ? `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}.${[...element.classList].slice(0, 3).join('.')}` : 'document'

    for (const animation of document.getAnimations()) {
      const timing = animation.effect?.getComputedTiming()
      const target = (animation.effect as KeyframeEffect | null)?.target ?? null

      if (animation.timeline !== document.timeline || animation.playState !== 'running') {
        continue
      }

      if (Number(timing?.duration ?? 0) > 16 || timing?.iterations === Infinity) {
        moving.push(`animation on ${label(target)}`)
      }
    }

    for (const element of document.querySelectorAll('body *')) {
      const durations = getComputedStyle(element).transitionDuration.split(',').map((value) => Number.parseFloat(value) * (value.trim().endsWith('ms') ? 1 : 1000))

      if (durations.some((ms) => ms > 16)) {
        moving.push(`transition on ${label(element)}`)
      }
    }

    return [...new Set(moving)]
  })
}

/** True if the canvas draws the same picture over `ms`. */
async function holdsStill({ page, canvas, ms = 1_500 }: { page: Page; canvas: Locator; ms?: number }) {
  const before = await canvas.screenshot()
  await page.waitForTimeout(ms)
  const after = await canvas.screenshot()
  return before.equals(after)
}

test('the landing’s turntable stays still and nothing animates on the public pages', async ({ page, request }) => {
  test.setTimeout(180_000)
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const cloth = page.locator('canvas[data-engine="landing"]')

  if (await cloth.count()) {
    await expect(cloth).toHaveAttribute('data-camera-azimuth', /.+/, { timeout: 30_000 })
    const start = await cloth.getAttribute('data-camera-azimuth')
    await page.waitForTimeout(2_500)
    expect(await cloth.getAttribute('data-camera-azimuth'), 'the landing tee does not spin by itself').toBe(start)
  }

  expect(await stillMoving({ page }), 'landing').toEqual([])

  const email = newEmail({ label: 'motion-public' })
  emails.push(email)
  await signIn({ page, email })
  const { slug } = await publishTee({ page, request })

  for (const path of ['/studio', `/s/${slug}`, '/vote', '/ranking']) {
    await page.goto(path)
    await expect(page.locator('main').first()).toBeVisible()
    expect(await stillMoving({ page }), path).toEqual([])
  }
})

test('the studio’s 3D view and a figure tried on hold still, and its controls don’t animate', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'motion-studio' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })
  // No intro swing: the view is already settled.
  const scene = page.getByRole('img', { name: /^3D preview: / })
  await expect(scene).toBeVisible()
  // A new design opens on Garment (11 Dec), so picking Draw brings the flat
  // sides in and the stage re-seats once, in one step, as the layout
  // settles. Once still, it must stay still: no swing, no drift.
  // A swing or a glide changes frame after frame; a re-seat changes once.
  const frames: Buffer[] = []
  for (let n = 0; n < 12; n += 1) {
    frames.push(await scene.screenshot())
    await page.waitForTimeout(100)
  }
  const changes = frames.filter((frame, n) => n > 0 && !frame.equals(frames[n - 1]!)).length
  expect(changes, 'the studio 3D view moves at most once, in one step, as it opens').toBeLessThanOrEqual(1)
  expect(await holdsStill({ page, canvas: scene }), 'studio 3D view').toBe(true)
  expect(await stillMoving({ page }), 'studio').toEqual([])

  const designId = new URL(page.url()).searchParams.get('cloud')!
  await page.goto(`/create?cloud=${designId}&step=preview`)
  await expectSaved({ page })
  const figure = page.getByRole('button', { name: 'Tall · Male', exact: true })

  if (await figure.isVisible()) {
    if ((await figure.getAttribute('aria-pressed')) !== 'true') {
      await figure.click()
    }

    await expect(figure).toHaveAttribute('aria-pressed', 'true')
    // The figure loads, then should stand still.
    await page.waitForTimeout(3_000)
    expect(await holdsStill({ page, canvas: scene }), 'figure tried on').toBe(true)
  }

  expect(await stillMoving({ page }), 'preview').toEqual([])
})
