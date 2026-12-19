import { type Page, expect, test } from '@playwright/test'

import { createTee } from './garment-step'
import { chooseTool, deleteAccounts, drawStroke, expectSaved, newEmail, openPanel, signIn } from './helpers'

/**
 * "Publish…" opens the publish review every time. Twice on 1 Nov a click
 * landed and nothing opened: the 3D canvas started during the click, the
 * "Publishing needs the 3D preview…" line under the button went away, and
 * the bottom-anchored panel moved the button out from under the pointer.
 *
 * The loop repeats the path that flaked (PUBLISH_REVIEW_LOOPS, default 5);
 * the second test makes the canvas start mid-press, every time.
 */

const LOOPS = Number(process.env.PUBLISH_REVIEW_LOOPS ?? 5)
const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

async function createSavedDesign({ page, label }: { page: Page; label: string }) {
  const email = newEmail({ label })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+&step=design/)
  const designId = new URL(page.url()).searchParams.get('cloud')!
  await drawStroke({ page, panel: 'Front' })
  await expectSaved({ page })
  return designId
}

test(`"Publish…" opens the review (${LOOPS}×)`, async ({ page }) => {
  test.setTimeout(60_000 + LOOPS * 30_000)
  const designId = await createSavedDesign({ page, label: 'publish-review' })
  const failures: number[] = []

  for (let i = 0; i < LOOPS; i += 1) {
    await page.goto(`/create?cloud=${designId}&step=share`)
    await expectSaved({ page })
    await page.getByRole('button', { name: 'Publish…' }).click()

    try {
      await expect(page.getByRole('button', { name: 'Confirm publish' })).toBeVisible({ timeout: 5_000 })
    } catch {
      failures.push(i)
    }
  }

  console.log(`publish review: ${failures.length}/${LOOPS} failed`)
  expect(failures, 'runs where the review did not open').toEqual([])
})

test('"Publish…" opens the review when the 3D preview starts mid-click', async ({ page }) => {
  const designId = await createSavedDesign({ page, label: 'publish-review-late' })

  // Hold back every ResizeObserver report, so the R3F canvas (which waits for
  // its container's size) has not started, then let them through on the
  // first pointerdown: the canvas becomes ready while the press is down, as
  // it did on a busy machine.
  await page.addInitScript(() => {
    let held: Array<() => void> | null = []
    const Native = window.ResizeObserver
    window.ResizeObserver = class extends Native {
      constructor(callback: ResizeObserverCallback) {
        super((entries, observer) => {
          if (held) {
            held.push(() => callback(entries, observer))
          } else {
            callback(entries, observer)
          }
        })
      }
    }
    window.addEventListener(
      'pointerdown',
      () => {
        const waiting = held ?? []
        held = null
        waiting.forEach((run) => run())
      },
      { capture: true, once: true },
    )
  })

  await page.goto(`/create?cloud=${designId}&step=share`)
  await expectSaved({ page })
  const open = page.getByRole('button', { name: 'Publish…' })
  // The canvas has not started: publishing explains it is waiting for it.
  await expect(page.getByRole('status').filter({ hasText: 'Starting the 3D preview' })).toBeVisible()
  // Publishing follows the step's options (11 Dec), so it may be below the fold.
  await open.scrollIntoViewIfNeeded()
  const box = (await open.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await expect(page.getByRole('status').filter({ hasText: 'Starting the 3D preview' })).toBeHidden()
  await page.mouse.up()
  await expect(page.getByRole('button', { name: 'Confirm publish' })).toBeVisible({ timeout: 5_000 })
})

test('moving to Publish keeps the 3D canvas and never reports the preview as gone', async ({ page }) => {
  await createSavedDesign({ page, label: 'publish-same-canvas' })
  // The 3D view: not a flat side, nor a side's thumbnail (hidden from assistive tech).
  const scene = page.locator('canvas:not([aria-label^="Design panel"]):not([aria-hidden="true"])')
  await expect(scene).toBeVisible()
  await scene.evaluate((canvas) => {
    ;(window as unknown as { __flpScene?: Element }).__flpScene = canvas
  })

  // Every status line from here on, however briefly it showed.
  await page.evaluate(() => {
    const seen: string[] = []
    ;(window as unknown as { __flpStatuses?: string[] }).__flpStatuses = seen
    new MutationObserver(() => {
      document.querySelectorAll('[role="status"]').forEach((line) => seen.push(line.textContent ?? ''))
    }).observe(document.body, { subtree: true, childList: true, characterData: true })
  })

  await openPanel({ page, name: 'Publish' })
  await expect(page.getByRole('button', { name: 'Publish…' })).toBeVisible()
  await expectSaved({ page })

  expect(
    await scene.evaluate((canvas) => (window as unknown as { __flpScene?: Element }).__flpScene === canvas),
    'the canvas element after moving to Publish is the one from Design',
  ).toBe(true)
  const statuses = await page.evaluate(() => (window as unknown as { __flpStatuses?: string[] }).__flpStatuses ?? [])
  expect(statuses.filter((line) => line.includes('Publishing needs the 3D preview'))).toEqual([])
  await page.getByRole('button', { name: 'Publish…' }).click()
  await expect(page.getByRole('button', { name: 'Confirm publish' })).toBeEnabled()
  // It has a stroke on it, so no blank warning.
  await expect(page.getByText('This has nothing on it yet')).toHaveCount(0)
})

test('a blank garment warns and publishes only after a deliberate tick (audit)', async ({ page }) => {
  const email = newEmail({ label: 'publish-blank' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })
  await openPanel({ page, name: 'Publish' })
  await page.getByRole('button', { name: 'Publish…' }).click()

  await expect(page.getByText('This has nothing on it yet')).toBeVisible()
  const confirm = page.getByRole('button', { name: 'Confirm publish' })
  await expect(confirm).toBeDisabled()
  await page.getByRole('checkbox', { name: 'Publish it with nothing on it' }).check()
  await expect(confirm).toBeEnabled()

  // Into Vote it says where a blank design would go, and asks again (beta audit, 10 Dec).
  await page.getByRole('radio', { name: /^Everyone/ }).check()
  await expect(page.getByText('It would go into Vote and Ranking as plain cloth')).toBeVisible()
  await expect(confirm).toBeDisabled()
  // Nothing to name it from: "Untitled tee" in Vote is nudged away from.
  await expect(page.getByTestId('publish-name-nudge')).toHaveText('Give it a name people will remember.')
  await page.getByLabel('Name your design').fill('Plain white')
  await expect(page.getByTestId('publish-name-nudge')).toHaveCount(0)
  await page.getByRole('checkbox', { name: 'Put it in Vote with nothing on it' }).check()
  await expect(confirm).toBeEnabled()
})

test('the review says who can vote, and a link-only publish says it takes no votes until put in Vote (beta audit)', async ({ page }) => {
  test.setTimeout(240_000)
  const email = newEmail({ label: 'publish-payoff' })
  emails.push(email)
  await signIn({ page, email, hints: true })
  await createTee({ page })
  await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+&step=design/)
  await chooseTool({ page, tool: 'Text' })
  await page.getByPlaceholder('Your text').fill('QUEEN')
  await page.getByPlaceholder('Your text').press('Enter')
  await expectSaved({ page })
  await openPanel({ page, name: 'Publish' })
  await expect(page.locator('[data-hint-for="publish"]')).toBeVisible()
  await page.getByRole('button', { name: 'Publish…' }).click()

  // Named from its own words, not "Untitled tee".
  await expect(page.getByLabel('Name your design')).toHaveAttribute('placeholder', 'Queen tee')
  const audience = page.getByRole('group', { name: 'Who can vote on it' })
  await expect(audience.getByRole('radio', { name: 'Just people I send it to — they can look, but can’t vote or comment' })).toBeChecked()
  await expect(audience.getByRole('radio', { name: 'Everyone — it goes into Vote and Ranking, and people can vote and comment' })).not.toBeChecked()
  await page.getByRole('button', { name: 'Confirm publish' }).click()

  const live = page.getByTestId('publication-live')
  await expect(live).toHaveAttribute('data-audience', 'link', { timeout: 120_000 })
  await expect(live.getByRole('heading', { name: 'It’s live!' })).toBeVisible()
  await expect(live.getByTestId('publish-live-audience')).toHaveText('Only people with the link can see it. It’s not in Vote, so it can’t get votes.')
  await expect(live.getByTestId('publish-success-preview')).toHaveJSProperty('complete', true)
  expect(await live.getByTestId('publish-success-preview').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
  await expect(live.getByRole('button', { name: 'Share', exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Design name' })).toHaveValue('Queen tee')
  // Published, so "Private until you publish" has gone.
  await expect(page.locator('[data-hint-for="publish"]')).toHaveCount(0)

  await live.getByRole('button', { name: 'Put it in Vote' }).click()
  await expect(live).toHaveAttribute('data-audience', 'public')
  await expect(live.getByTestId('publish-live-audience')).toHaveText('It’s in Vote now, where people can vote and comment, and under Yours there. It joins Ranking with its first counted vote or matchup.')
  await expect(live.getByText('Send it to 3 friends')).toBeVisible()
  await expect(live.getByRole('button', { name: 'Make it link-only' })).toBeVisible()

  // Share copies the link where the browser has no share sheet of its own.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const href = (await live.getByRole('link', { name: /\/s\// }).getAttribute('href'))!
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'share', { value: undefined, configurable: true })
  })
  await page.reload()
  await page.getByTestId('publish-share').click()
  await expect(page.getByTestId('publish-share')).toHaveText('Link copied')
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(href)
})
