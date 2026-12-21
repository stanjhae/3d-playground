import { type Page, expect, test } from '@playwright/test'

import { tabTo } from './a11y'
import { deleteAccounts, expectSaved, latestCode, newEmail } from './helpers'

/**
 * The whole journey with no mouse at all (workstream K, 6 Dec): sign in,
 * make a tee, add a word, move it and resize it from the keyboard, change
 * the cloth colour, publish, and vote for it from another account. Every
 * press is a key; `page.goto` stands in only for following a shared link.
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test.use({ viewport: { width: 1366, height: 768 } })

/** Signs in and accepts the terms with the keyboard alone. */
async function signInByKeyboard({ page, email }: { page: Page; email: string }) {
  await page.goto('/sign-in?returnTo=%2Fstudio')
  await tabTo({ page, target: page.getByRole('textbox', { name: 'Email' }) })
  await page.keyboard.type(email)
  const requested = Date.now() - 2_000
  await tabTo({ page, target: page.getByRole('button', { name: 'Email me a code' }) })
  await page.keyboard.press('Enter')
  const code = await latestCode({ email, after: requested })
  await tabTo({ page, target: page.getByRole('textbox', { name: '6-digit code' }) })
  await page.keyboard.type(code)
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/studio$/)
  const accept = page.getByRole('button', { name: 'Accept and continue' })
  const studio = page.getByRole('heading', { name: 'Your designs', level: 1 })
  await accept.or(studio).first().waitFor({ timeout: 30_000 })

  if (await accept.isVisible()) {
    await tabTo({ page, target: accept })
    await page.keyboard.press('Enter')
  }

  await expect(studio).toBeVisible()
}

/** The studio's live region, where keys say what they did. */
const said = ({ page, text }: { page: Page; text: string | RegExp }) => page.getByRole('status').filter({ hasText: text })

/**
 * Presses that count as one quick burst, however slow the machine is. Presses
 * less than `NUDGE_MERGE_MS` (800 ms) apart are one undo step, and a busy
 * machine can take longer than that between two: the page's `Date.now` holds
 * still until the burst ends. The window itself is `editor-keyboard.test.ts`'s.
 */
async function inOneBurst({ page, presses }: { page: Page; presses: () => Promise<void> }) {
  await page.evaluate(() => {
    const at = Date.now()
    Date.now = () => at
  })
  await presses()
  // Running again (`new Date` was never held).
  await page.evaluate(() => {
    Date.now = () => new Date().getTime()
  })
}

test('sign in, make a tee, place, move and resize a word, colour it, publish and vote: keyboard only', async ({ page, browser }) => {
  test.setTimeout(300_000)
  const email = newEmail({ label: 'keys-journey' })
  emails.push(email)
  await signInByKeyboard({ page, email })

  await tabTo({ page, target: page.getByRole('link', { name: 'Create a design' }) })
  await page.keyboard.press('Enter')
  await tabTo({ page, target: page.locator('[data-garment-tile="tee"]') })
  await page.keyboard.press('Enter')
  // A draft: the first change below makes it a design in the account.
  await expect(page).toHaveURL(/\/create\?.*garment=tee/)
  await expect(page.locator('[data-studio-part="tools"]')).toBeVisible({ timeout: 30_000 })

  // Text: the tools are one radio group; arrows choose within it.
  await tabTo({ page, target: page.getByRole('radio', { name: 'Patterns', exact: true }) })
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'Draw', exact: true })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'Text', exact: true })).toHaveAttribute('aria-checked', 'true')
  await tabTo({ page, target: page.getByPlaceholder('Your text') })
  await page.keyboard.type('KEYS')
  await page.keyboard.press('Enter')
  await expectSaved({ page })

  const x = page.getByLabel('Position X, percent of panel')
  const size = page.getByLabel('Size, percent')
  // The fields may show a tenth; the live region says whole percents.
  const startX = Number(await x.inputValue())
  const startSize = Number(await size.inputValue())

  // Off the type field (its arrows move the caret) onto the front side,
  // which keeps the word picked, then arrows move it.
  await tabTo({ page, target: page.locator('canvas[aria-label^="Design panel Front"]') })
  await expect(page.locator('canvas[aria-label^="Design panel Front"]')).toHaveAccessibleDescription(/On the front: “KEYS”\./)
  await inOneBurst({
    page,
    presses: async () => {
      for (let press = 0; press < 3; press += 1) {
        await page.keyboard.press('ArrowRight')
      }
    },
  })
  await expect.poll(async () => Number(await x.inputValue())).toBeCloseTo(startX + 3, 0)
  const y = Math.round(Number(await page.getByLabel('Position Y, percent of panel').inputValue()))
  await expect(said({ page, text: `KEYS: position X ${Math.round(startX + 3)}%, Y ${y}%.` })).toBeAttached()

  // ⌘/Ctrl + arrow resizes; Shift goes in fives.
  await inOneBurst({
    page,
    presses: async () => {
      await page.keyboard.press('ControlOrMeta+ArrowUp')
      await page.keyboard.press('ControlOrMeta+Shift+ArrowUp')
    },
  })
  await expect.poll(async () => Number(await size.inputValue())).toBeCloseTo(startSize + 6, 0)
  await expect(said({ page, text: /^KEYS: width \d+%, height \d+%\.$/ })).toBeAttached()
  await expectSaved({ page })

  // Undo takes the resize back as one step, then the nudges as another, as a drag would.
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(async () => Number(await size.inputValue())).toBeCloseTo(startSize, 0)
  await expect.poll(async () => Number(await x.inputValue())).toBeCloseTo(startX + 3, 0)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(async () => Number(await x.inputValue())).toBeCloseTo(startX, 0)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect.poll(async () => Number(await x.inputValue())).toBeCloseTo(startX + 3, 0)
  await expect.poll(async () => Number(await size.inputValue())).toBeCloseTo(startSize + 6, 0)
  await expectSaved({ page })

  // The cloth colour, from Materials.
  await tabTo({ page, target: page.getByRole('navigation', { name: 'Studio' }).getByRole('button', { name: 'Colour & fabric', exact: true }) })
  await page.keyboard.press('Enter')
  const colourTab = page.getByRole('tablist', { name: 'Materials' }).getByRole('tab', { name: 'Colour', exact: true })
  await tabTo({ page, target: page.getByRole('tablist', { name: 'Materials' }).locator('[aria-selected="true"]') })

  if ((await colourTab.getAttribute('aria-selected')) !== 'true') {
    await page.keyboard.press('Home')
  }

  await expect(colourTab).toHaveAttribute('aria-selected', 'true')
  const navy = page.getByRole('button', { name: 'Navy', exact: true })
  // The palette is one tab stop, on the colour in use; the arrow keys, Home and End move inside it.
  await tabTo({ page, target: page.getByRole('grid').locator('button[tabindex="0"]') })
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('End')
  await expect(navy).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(navy).toHaveAttribute('aria-pressed', 'true')
  // The 3D view's name follows the cloth.
  await expect(page.getByRole('img', { name: /^3D preview: navy tee/ })).toBeAttached()
  await expectSaved({ page })

  // Publish.
  await tabTo({ page, target: page.locator('[data-studio-part="header"]').getByRole('button', { name: 'Publish', exact: true }) })
  await page.keyboard.press('Enter')
  await tabTo({ page, target: page.getByRole('button', { name: 'Publish…' }) })
  await page.keyboard.press('Enter')
  // A first publish starts link-only; the arrow keys move it to Everyone, so it can take votes.
  await tabTo({ page, target: page.getByRole('radio', { name: /^Just people I send it to — they can look, but can’t vote/ }) })
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('radio', { name: /^Everyone — it goes into Vote and Ranking/ })).toBeChecked()
  await tabTo({ page, target: page.getByRole('button', { name: 'Confirm publish' }) })
  await page.keyboard.press('Enter')
  const link = page.getByRole('link', { name: /\/s\/(?:[a-f0-9]{16}|[a-z0-9-]+-[a-z0-9]{4})$/ })
  await expect(link).toBeVisible({ timeout: 120_000 })
  const path = new URL((await link.getAttribute('href'))!).pathname

  // Someone else votes for it, also by keyboard.
  const voterEmail = newEmail({ label: 'keys-voter' })
  emails.push(voterEmail)
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } })
  const voter = await context.newPage()
  await signInByKeyboard({ page: voter, email: voterEmail })
  await voter.goto(path)
  const vote = voter.getByRole('button', { name: 'Vote', exact: true })
  await tabTo({ page: voter, target: vote })
  await voter.keyboard.press('Enter')
  const accept = voter.getByRole('button', { name: 'Accept and vote' })
  const voted = voter.getByRole('button', { name: 'Voted', exact: true })
  await voted.or(accept).first().waitFor()

  if (await accept.isVisible()) {
    await tabTo({ page: voter, target: accept })
    await voter.keyboard.press('Enter')
  }

  await expect(voted).toHaveAttribute('aria-pressed', 'true')
  // The status line says what happened: thanks, and for a new account when it counts.
  await expect(voter.getByRole('status').filter({ hasText: /^Voted, thanks!/ })).toBeAttached()
  await context.close()
})
