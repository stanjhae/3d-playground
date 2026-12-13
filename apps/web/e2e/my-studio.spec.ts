import { expect, test } from '@playwright/test'

import { deleteAccounts, expectSaved, newEmail, publishWithPlaceholders, signIn, createTee } from './helpers'

/** My Studio cards: pictures, search, sort and copies (P3). */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test('a retried example after a lost response makes one design, not two', async ({ page }) => {
  const email = newEmail({ label: 'example-retry' })
  emails.push(email)
  await signIn({ page, email })

  // The first create reaches the server, but its answer never arrives.
  let lost = false
  await page.route('**/api/flp/designs', async (route) => {
    if (route.request().method() === 'POST' && !lost) {
      lost = true
      await route.fetch()
      await route.abort('connectionreset')
      return
    }
    await route.continue()
  })

  const example = page.getByRole('button', { name: 'Start from an example' })
  await example.click()
  await expect(page.getByRole('status').filter({ hasText: 'The example could not open' })).toBeVisible()
  await example.click()
  await expect(page).toHaveURL(/\/create\?/)
  await expectSaved({ page })

  await page.goto('/studio')
  await expect(page.getByRole('link', { name: 'Example design' })).toHaveCount(1)
})

test('cards show the design, and can be searched, sorted and copied', async ({ page }) => {
  test.setTimeout(120_000)
  const email = newEmail({ label: 'studio-list' })
  emails.push(email)
  await signIn({ page, email })

  await page.getByRole('button', { name: 'Start from an example' }).click()
  await expectSaved({ page })
  await page.goto('/studio')

  // A private design's picture is of its latest saved version: its 3D still
  // once the studio has stored one, else drawn flat (collaborator point 13).
  const card = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'Example design' }) })
  await expect(card.locator('[data-thumbnail]')).toHaveAttribute('data-thumbnail', /^(draft|still)$/)

  await card.getByRole('button', { name: /^More actions for / }).click()
  await card.getByRole('button', { name: 'Duplicate Example design' }).click()
  await expect(page.getByRole('link', { name: 'Example design copy' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Copied as Example design copy.' })).toBeAttached()

  // The copy is its own design with the same content.
  const ids = await page.getByRole('list').getByRole('link').evaluateAll((links) =>
    links.map((link) => new URL((link as HTMLAnchorElement).href).searchParams.get('cloud')),
  )
  expect(new Set(ids).size).toBe(2)
  const content = (designId: string) =>
    page.evaluate(async (id) => {
      const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
      const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
      return (await response.json()).head.content
    }, designId)
  expect(await content(ids[0]!)).toEqual(await content(ids[1]!))

  // Newest first; by name the original comes first, and that is remembered.
  const titles = () => page.getByRole('list').getByRole('link').filter({ hasNotText: /^(Edit|Publish…)$/ }).allTextContents()
  expect(await titles()).toEqual(['Example design copy', 'Example design'])
  await page.getByLabel('Sort by').selectOption('name')
  expect(await titles()).toEqual(['Example design', 'Example design copy'])
  await page.reload()
  await expect(page.getByLabel('Sort by')).toHaveValue('name')

  const search = page.getByRole('searchbox', { name: 'Search by name' })
  await search.fill('COPY')
  expect(await titles()).toEqual(['Example design copy'])
  await expect(page.getByText('1 of 2 designs')).toBeVisible()
  await search.fill('nothing like this')
  await expect(page.getByText('No designs match “nothing like this”.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear the search' }).click()
  expect(await titles()).toHaveLength(2)
})

test('the list filters by clothing and status, shows a list view, and remembers both', async ({ page }) => {
  test.setTimeout(150_000)
  const email = newEmail({ label: 'studio-filters' })
  emails.push(email)
  await signIn({ page, email })

  // A tee and a hoodie, so there is something to filter between.
  await createTee({ page })
  await expectSaved({ page })
  await page.goto('/studio')
  await page.getByRole('main').getByRole('combobox', { name: 'Garment', exact: true }).selectOption('hoodie')
  await page.getByRole('button', { name: 'Create a hoodie' }).click()
  await expectSaved({ page })

  // Loading shows card-shaped placeholders, then the cards.
  await page.route('**/api/flp/designs', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800))
    await route.continue()
  })
  await page.goto('/studio')
  await expect(page.getByTestId('studio-skeletons')).toBeVisible()
  await expect(page.getByTestId('studio-skeletons')).toHaveCount(0)
  await page.unroute('**/api/flp/designs')

  const cards = page.getByRole('list').filter({ has: page.getByRole('link', { name: 'Edit' }) }).getByRole('listitem')
  await expect(cards).toHaveCount(2)

  const clothing = page.getByRole('combobox', { name: 'Clothing' })
  await clothing.selectOption({ label: 'Hoodie' })
  await expect(cards).toHaveCount(1)
  await expect(cards.getByRole('link', { name: 'Untitled hoodie' })).toBeVisible()
  await expect(page.getByText('1 of 2 designs')).toBeVisible()

  // Nothing is published yet: the empty list says so and offers the way back.
  const status = page.getByRole('group', { name: 'Show' })
  await status.getByRole('button', { name: 'Published' }).click()
  await expect(status.getByRole('button', { name: 'Published' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('No published hoodie designs yet.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Show all designs' }).click()
  await expect(cards).toHaveCount(2)
  await expect(clothing).toHaveValue('all')

  await status.getByRole('button', { name: 'Drafts' }).click()
  await expect(cards).toHaveCount(2)

  // List view: the picture sits beside the name. Both choices survive a reload.
  await page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'List' }).click()
  await expect(page.locator('ul[data-layout="list"]')).toBeVisible()
  await page.getByLabel('Sort by').selectOption('created')
  expect(await cards.getByRole('link').filter({ hasNotText: /^(Edit|Publish…)$/ }).allTextContents()).toEqual([
    'Untitled hoodie',
    'Untitled tee',
  ])
  await page.reload()
  await expect(page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Drafts' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Sort by')).toHaveValue('created')

  // On a phone the controls wrap; nothing scrolls sideways.
  await page.setViewportSize({ width: 375, height: 812 })
  await expect(cards).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
})

test('a design just published to everyone, with no votes, waits for its first vote: no place in Ranking (beta check, 13 Dec)', async ({ page }) => {
  // It read "Tied 4th · 0 votes" while Ranking listed it as waiting.
  test.setTimeout(120_000)
  const email = newEmail({ label: 'studio-unranked' })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await publishWithPlaceholders({ page, audience: 'public' })
  // A second, link only: not in Vote, so no place and no line about one.
  await page.goto('/studio')
  await createTee({ page })
  await publishWithPlaceholders({ page, audience: 'link' })
  await page.goto('/studio')

  const standing = page.getByTestId('studio-standing')
  await expect(standing).toHaveCount(1)
  await expect(standing).toHaveText(/^Waiting for its first vote or matchup ·\s*0 votes$/)
  await expect(standing).not.toContainText(/\d+(st|nd|rd|th)\b/)
})
