import { expect, test } from '@playwright/test'

import { deleteAccounts, expectSaved, newEmail, signIn, chooseTool, graphicTile } from './helpers'

/**
 * The 3D preview says when it isn't the whole design, and publishing doesn't
 * photograph it until it is (R01 #164).
 */

const emails: string[] = []
const GRAPHIC = '**/graphics/cross-simple.svg'
const LOADING = 'Loading artwork'
const FAILED = 'Some artwork could not load'

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

async function designWithGraphic({ page, label }: { page: import('@playwright/test').Page; label: string }) {
  const email = newEmail({ label })
  emails.push(email)
  await signIn({ page, email })
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expectSaved({ page })
  await chooseTool({ page, tool: 'Graphics' })
  await graphicTile({ page, label: 'Simple Cross' }).click()
  await expectSaved({ page })
  return new URL(page.url())
}

test('a slow image shows the note until it arrives, then the note goes', async ({ page }) => {
  test.setTimeout(120_000)
  await designWithGraphic({ page, label: 'atlasslow' })
  await expect(page.getByText(LOADING)).toHaveCount(0)

  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(GRAPHIC, async (route) => {
    await held
    await route.continue()
  })
  await page.reload()
  await expectSaved({ page })
  await expect(page.getByText(LOADING)).toBeVisible()
  // It never covers the controls along the stage's top (client clip 4, 11 Dec).
  await expectNoteClear({ page })
  await page.setViewportSize({ width: 392, height: 850 })
  await expect(page.getByText(LOADING)).toBeVisible()
  await expectNoteClear({ page })

  release()
  await expect(page.getByText(LOADING)).toHaveCount(0)
  await expect(page.getByText(FAILED)).toHaveCount(0)
})

/** The artwork note shares no space with a button or switch: "Hide flat sides", the Flat / 3D switch, the item actions. */
async function expectNoteClear({ page }: { page: import('@playwright/test').Page }) {
  const overlaps = await page.evaluate(() => {
    const note = document.querySelector('[data-atlas-note]')!.getBoundingClientRect()
    return [...document.querySelectorAll('button, [role="radiogroup"]')]
      .map((element) => ({ label: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? '', box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && box.left < note.right && note.left < box.right && box.top < note.bottom && note.top < box.bottom)
      .map(({ label }) => label)
  })
  expect(overlaps).toEqual([])
}

test('an image that fails says so in the preview, and publishing stops', async ({ page }) => {
  test.setTimeout(120_000)
  const url = await designWithGraphic({ page, label: 'atlasfail' })
  await page.route(GRAPHIC, (route) => route.abort())
  url.searchParams.set('step', 'share')
  await page.goto(url.toString())
  await expectSaved({ page })
  await expect(page.getByText(FAILED)).toBeVisible()

  await page.getByRole('button', { name: 'Publish…' }).click()
  await page.getByRole('button', { name: 'Confirm publish' }).click()
  await expect(page.getByRole('status').filter({ hasText: /hasn.t loaded|could not load/ }).first()).toBeVisible()
  await expect(page.getByRole('link', { name: /\/s\/(?:[a-f0-9]{16}|[a-z0-9-]+-[a-z0-9]{4})$/ })).toHaveCount(0)
})

test('publishing waits for a slow image, then includes it', async ({ page }) => {
  test.setTimeout(180_000)
  const url = await designWithGraphic({ page, label: 'atlaswait' })
  let requests = 0
  let uploads = 0
  page.on('request', (request) => {
    uploads += request.method() === 'POST' && request.url().endsWith('/renders') ? 1 : 0
  })
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(GRAPHIC, async (route) => {
    requests += 1
    await held
    await route.continue()
  })
  url.searchParams.set('step', 'share')
  await page.goto(url.toString())
  await expectSaved({ page })
  await page.getByRole('button', { name: 'Publish…' }).click()
  await page.getByRole('button', { name: 'Confirm publish' }).click()

  // No pictures go up while the image is held, for longer than a capture takes.
  const link = page.getByRole('link', { name: /\/s\/(?:[a-f0-9]{16}|[a-z0-9-]+-[a-z0-9]{4})$/ })
  await page.waitForTimeout(15_000)
  expect(uploads).toBe(0)
  await expect(link).toHaveCount(0)
  expect(requests).toBeGreaterThan(0)

  release()
  await expect(link).toBeVisible({ timeout: 120_000 })

  // The dark cross is in the published front picture, not left out.
  const slug = (await link.getAttribute('href'))!.split('/s/')[1]!
  const payload = (await (await page.request.get(`/api/flp/public/${slug}`)).json()) as { renders: Record<string, string> }
  const picture = await page.request.get(payload.renders.view_front!)
  const dark = await page.evaluate(
    async ({ data, type }) => {
      const image = new Image()
      image.src = `data:${type};base64,${data}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      // The whole picture: the backdrop is light, so only the cross is dark,
      // wherever the garment's own framing puts it.
      const { data: pixels } = context.getImageData(0, 0, image.width, image.height)
      let count = 0

      for (let at = 0; at < pixels.length; at += 4) {
        count += pixels[at]! < 70 && pixels[at + 1]! < 70 && pixels[at + 2]! < 70 ? 1 : 0
      }

      return count
    },
    { data: (await picture.body()).toString('base64'), type: picture.headers()['content-type']! },
  )
  expect(dark).toBeGreaterThan(20)
})

// Sets the atlas state through dev-server modules: `@dev-server` runs it there.
test('publishing never photographs an atlas that is still settling, and says why', { tag: '@dev-server' }, async ({ page }) => {
  test.skip(Boolean(process.env.E2E_BASE_URL), 'sets the atlas state through dev-server modules')
  test.setTimeout(120_000)
  const url = await designWithGraphic({ page, label: 'atlasgate' })
  let uploads = 0
  page.on('request', (request) => {
    uploads += request.method() === 'POST' && request.url().endsWith('/renders') ? 1 : 0
  })
  url.searchParams.set('step', 'share')
  await page.goto(url.toString())
  await expectSaved({ page })
  await page.getByRole('button', { name: 'Publish…' }).click()

  // Stands in for a word whose font is loading, which no image check can see.
  // Only once the atlas has settled: a build still on its way (an image, a
  // face, a fabric map landing) would replace the stand-in.
  await page.evaluate(async () => {
    const { atlasBuildState, useAtlasBuild } = await import('/src/lib/atlas-status.ts')
    const { useEditorStore } = await import('/src/lib/editor-store.ts')
    const settled = () => {
      const { build } = useAtlasBuild.getState()
      const { document, revision } = useEditorStore.getState()
      return build !== null && atlasBuildState({ build, document, revision }) === 'ready'
    }

    for (let tries = 0; !settled() && tries < 300; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }

    // And no later frame of the same build still to come.
    await new Promise((resolve) => setTimeout(resolve, 500))
    const { build } = useAtlasBuild.getState()
    useAtlasBuild.setState({ build: { ...build!, state: 'loading' } })
  })
  await page.getByRole('button', { name: 'Confirm publish' }).click()

  await expect(page.getByRole('status').filter({ hasText: 'Artwork on this design is still loading' })).toBeVisible({ timeout: 30_000 })
  expect(uploads).toBe(0)
  await expect(page.getByRole('link', { name: /\/s\/(?:[a-f0-9]{16}|[a-z0-9-]+-[a-z0-9]{4})$/ })).toHaveCount(0)
})
