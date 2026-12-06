import AxeBuilder from '@axe-core/playwright'
import { type APIRequestContext, type Locator, type Page, expect } from '@playwright/test'

import { TINY_JPEG } from '../src/lib/image-fixtures'
import { PUBLIC_RENDER_KINDS } from '../src/lib/flp-api/render-kinds.mjs'
import { expectSaved } from './helpers'

/**
 * Shared accessibility checks: an axe scan against WCAG 2.2 A and AA (which
 * includes 2.5.8, 24×24 targets), and the helpers the a11y specs share.
 */

export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** The two sizes every page is held to: the collaborator's laptop, and a phone. */
export const A11Y_VIEWPORTS = [
  { width: 1366, height: 768 },
  { width: 375, height: 812 },
] as const

/**
 * Waits for time-based animations to finish, so axe measures what people
 * see once the page settles, not a fade-in's first frame. Scroll-driven
 * reveals run on a scroll timeline and never finish, so only time-based
 * ones are awaited.
 */
export async function settle({ page }: { page: Page }) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.timeline === document.timeline && animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  )
}

/**
 * Every WCAG 2.2 A/AA violation on the page, whatever its impact, as one
 * line each. The only exclusion is the WebGL canvas itself: axe can't read
 * pixels, and its wrapper carries the text alternative (`role="img"`).
 */
export async function wcagViolations({ page, name }: { page: Page; name: string }) {
  await settle({ page })
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).exclude('canvas[data-engine]').analyze()

  return results.violations.map(
    (violation) =>
      `${name}: ${violation.impact} ${violation.id} — ${violation.nodes
        .slice(0, 6)
        .map((node) => node.target.join(' '))
        .join(', ')}${violation.nodes.length > 6 ? ` (+${violation.nodes.length - 6})` : ''}`,
  )
}

/** Fails on any WCAG 2.2 A/AA violation. */
export async function expectWcag({ page, name }: { page: Page; name: string }) {
  expect(await wcagViolations({ page, name })).toEqual([])
}

/** A signed-in owner's new tee, published through the API with tiny renders. Returns its slug. */
export async function publishTee({ page, request }: { page: Page; request: APIRequestContext }) {
  await page.goto('/studio')
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })
  const designId = new URL(page.url()).searchParams.get('cloud')!
  const { token, seq } = await page.evaluate(async (id) => {
    const accessToken = JSON.parse(localStorage.getItem('flp-auth')!).access_token as string
    const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${accessToken}` } })
    return { token: accessToken, seq: (await response.json()).headSeq as number }
  }, designId)
  const headers = { Authorization: `Bearer ${token}` }
  const data = Buffer.from(TINY_JPEG).toString('base64')
  const renders = PUBLIC_RENDER_KINDS.map((kind: string) => ({ kind, data }))
  expect((await request.post(`/api/flp/designs/${designId}/renders`, { headers, data: { seq, renders } })).status()).toBeLessThan(300)
  const published = await request.post(`/api/flp/designs/${designId}/publication`, { headers, data: { seq } })
  expect(published.status()).toBeLessThan(300)
  return { slug: ((await published.json()) as { slug: string }).slug, token }
}

/** Tabs to `target` the way a keyboard user would, and fails if it can't be reached. */
export async function tabTo({ page, target }: { page: Page; target: Locator }) {
  await expect(target).toBeVisible()

  for (let presses = 0; presses < 200; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      return
    }

    await page.keyboard.press('Tab')
  }

  throw new Error(`Tab never reached ${target}`)
}

/** Tabs through the page, noting anything focused with no visible mark or out of sight. */
export async function walkFocus({ page, name, problems }: { page: Page; name: string; problems: string[] }) {
  await page.evaluate(() => {
    ;(window as { focusSeen?: WeakSet<Element> }).focusSeen = new WeakSet()
  })
  let reached = 0

  for (let presses = 0; presses < 250; presses += 1) {
    await page.keyboard.press('Tab')
    const focused = await page.evaluate(() => {
      const element = document.activeElement as HTMLElement | null

      if (!element || element === document.body) {
        return null
      }

      const seen = (window as unknown as { focusSeen: WeakSet<Element> }).focusSeen
      const repeat = seen.has(element)
      seen.add(element)
      const style = getComputedStyle(element)
      const box = element.getBoundingClientRect()
      // An SVG edge (the pattern editor's) is a thin line: its box's middle
      // may be off it, so look at the middle of the line itself.
      const along = (() => {
        if (!(element instanceof SVGGeometryElement)) {
          return null
        }

        const point = element.getPointAtLength(element.getTotalLength() / 2)
        const matrix = element.getScreenCTM()
        return matrix ? new DOMPoint(point.x, point.y).matrixTransform(matrix) : null
      })()
      const middle = along
        ? document.elementFromPoint(along.x, along.y)
        : document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      const visibleColor = (color: string) => !/transparent|rgba\(.*, 0\)$|\/ 0\)$/.test(color)
      return {
        repeat,
        id: `${element.tagName} ${element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 30) ?? ''} ${element.getAttribute('placeholder') ?? ''}`.trim(),
        marked:
          style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0 && visibleColor(style.outlineColor),
        inSight:
          // A straight vertical or level edge has no width or no height.
          (box.width > 0 || box.height > 0) &&
          box.bottom > 0 &&
          box.top < window.innerHeight &&
          Boolean(middle && (element === middle || element.contains(middle) || middle.contains(element))),
      }
    })

    // Past the last control focus leaves the page, then wraps to the first.
    if (!focused) {
      continue
    }

    if (focused.repeat) {
      break
    }

    reached += 1

    if (!focused.marked) {
      problems.push(`${name}: no focus mark on ${focused.id}`)
    }

    if (!focused.inSight) {
      problems.push(`${name}: focus hidden on ${focused.id}`)
    }
  }

  console.log(`[focus] ${name}: ${reached} controls`)
  expect(reached, `${name}: Tab reached something`).toBeGreaterThan(0)
}

