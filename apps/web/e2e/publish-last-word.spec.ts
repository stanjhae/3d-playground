import { type Page, expect, test } from '@playwright/test'

import { chooseTool, deleteAccounts, expectSaved, newEmail, openPanel, signIn } from './helpers'

/**
 * A word added just before publishing is in the published pictures
 * (collaborator point 8, 6 Dec: the share page's 3D view showed it, the
 * Front/3/4/Back stills and the My Studio card didn't). The stills must be
 * taken of the atlas drawn for exactly the document being published.
 */

const emails: string[] = []
const LINK = /\/s\/(?:[a-f0-9]{16}|[a-z0-9-]+-[a-z0-9]{4})$/

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

/** Dark pixels in a published picture: the tee is white, so only ink is dark. */
async function darkPixels({ page, url }: { page: Page; url: string }) {
  const picture = await page.request.get(url)
  return page.evaluate(
    async ({ data, type }) => {
      const image = new Image()
      image.src = `data:${type};base64,${data}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      const { data: pixels } = context.getImageData(0, 0, image.width, image.height)
      let count = 0

      for (let at = 0; at < pixels.length; at += 4) {
        count += pixels[at]! < 70 && pixels[at + 1]! < 70 && pixels[at + 2]! < 70 ? 1 : 0
      }

      return count
    },
    { data: (await picture.body()).toString('base64'), type: picture.headers()['content-type']! },
  )
}

test('a word typed just before publishing is in the published front picture and the card', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'lastword' })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })

  // Type a big word and go straight on to publish: no wait for the save,
  // the font or the 3D view to catch up.
  await chooseTool({ page, tool: 'Text' })
  const type = page.getByPlaceholder('Your text')
  await type.fill('HELLO')
  await type.press('Enter')
  await openPanel({ page, name: 'Publish' })
  await page.getByRole('button', { name: 'Publish publicly…' }).click()
  await page.getByRole('button', { name: 'Confirm publish' }).click()

  const link = page.getByRole('link', { name: LINK })
  await expect(link).toBeVisible({ timeout: 120_000 })
  const slug = (await link.getAttribute('href'))!.split('/s/')[1]!
  const payload = (await (await page.request.get(`/api/flp/public/${slug}`)).json()) as { renders: Record<string, string> }

  expect(await darkPixels({ page, url: payload.renders.view_front! })).toBeGreaterThan(40)
  expect(await darkPixels({ page, url: payload.renders.view_three_quarter! })).toBeGreaterThan(20)

  // The card in My Studio is that picture.
  await page.goto('/studio')
  const card = page.getByRole('listitem').locator('[data-thumbnail]').first()
  await expect(card).toHaveAttribute('data-thumbnail', 'render')
})

test('a word in a face still loading when publish is pressed is in the published pictures', async ({ page }) => {
  test.setTimeout(180_000)
  const email = newEmail({ label: 'lastface' })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })

  // The script face's file is held, as on a slow connection.
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(/pacifico.*\.woff2?$/, async (route) => {
    await held
    await route.continue()
  })

  await chooseTool({ page, tool: 'Text' })
  const type = page.getByPlaceholder('Your text')
  await type.fill('HELLO')
  await type.press('Enter')
  await page.getByRole('group', { name: 'Font' }).getByRole('button', { name: 'Script', exact: true }).click()
  await openPanel({ page, name: 'Publish' })
  await page.getByRole('button', { name: 'Publish publicly…' }).click()
  await page.getByRole('button', { name: 'Confirm publish' }).click()
  await page.waitForTimeout(3_000)
  release()

  const link = page.getByRole('link', { name: LINK })
  await expect(link).toBeVisible({ timeout: 120_000 })
  const slug = (await link.getAttribute('href'))!.split('/s/')[1]!
  const payload = (await (await page.request.get(`/api/flp/public/${slug}`)).json()) as { renders: Record<string, string> }

  for (const kind of ['view_front', 'view_three_quarter']) {
    expect({ kind, dark: (await darkPixels({ page, url: payload.renders[kind]! })) > 20 }).toEqual({ kind, dark: true })
  }
})
