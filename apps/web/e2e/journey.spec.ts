import { expect, test } from '@playwright/test'

import { publicImageEdgeHeaders } from '../src/lib/flp-api/edge-cache'
import { createTee } from './garment-step'
import { chooseTool, deleteAccounts, drawStroke, expectNoCspViolations, expectSaved, focusSide, newEmail, panelCanvas, signIn, watchCsp } from './helpers'

/**
 * The alpha journey end to end (Q04 #189): sign in, create, edit, save,
 * reload, rename, checkpoint and restore, publish, view signed out,
 * unpublish, delete. Every page runs under the enforced CSP and the
 * journey fails on any violation (Q02 #187).
 */

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

test('create → edit → save → publish → view signed out → unpublish → delete', async ({ page, context, browser }) => {
  // CI runners render WebGL in software, so capturing the five views of a
  // drawn design takes far longer than on a laptop.
  test.setTimeout(240_000)
  const violations = await watchCsp({ context })
  const email = newEmail({ label: 'journey' })
  emails.push(email)
  await signIn({ page, email })

  // Create a tee from My Studio.
  await createTee({ page })
  await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+&step=design/)
  const designId = new URL(page.url()).searchParams.get('cloud')!
  await expect(panelCanvas({ page, panel: 'Front' })).toBeVisible()

  // Draw on the front, type on the back.
  await drawStroke({ page, panel: 'Front' })
  await chooseTool({ page, tool: 'Text' })
  await focusSide({ page, panel: 'Back' })
  await page.getByPlaceholder('Your text').fill('E2E')
  await page.getByRole('button', { name: 'Tap to place', exact: true }).click()
  const back = await panelCanvas({ page, panel: 'Back' }).boundingBox()
  await page.mouse.click(back!.x + back!.width / 2, back!.y + back!.height / 3)
  await expectSaved({ page })

  // A reload brings the same design back from the cloud.
  await page.reload()
  await expectSaved({ page })
  await expect(page.getByText('E2E', { exact: true }).first()).toBeVisible()

  // Rename in place.
  const title = page.getByRole('textbox', { name: 'Design name' })
  await title.fill('E2E tee')
  await title.press('Enter')

  // Named checkpoint, another edit, then restore the checkpoint.
  const history = page.getByRole('complementary', { name: 'Version history' })
  await history.getByRole('button', { name: 'Show' }).click()
  await history.getByRole('button', { name: 'Save checkpoint' }).click()
  await page.getByLabel('Checkpoint name').fill('Before restore')
  await history.getByRole('button', { name: 'Save', exact: true }).click()
  // The list entry, not the "Saved checkpoint" status that may show with it.
  await expect(history.getByRole('listitem').filter({ hasText: 'Before restore' })).toBeVisible()
  await drawStroke({ page, panel: 'Front' })
  await expectSaved({ page })
  const checkpoint = history.getByRole('listitem').filter({ hasText: 'Before restore' })
  await checkpoint.getByRole('button', { name: 'Restore', exact: true }).click()
  await history.getByRole('dialog', { name: /^Restore version/ }).getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(history.getByRole('listitem').first()).toContainText(/restore/i)
  await expectSaved({ page })

  // Publish the saved version.
  await page.goto(`/create?cloud=${designId}&step=share`)
  await expectSaved({ page })
  await page.getByRole('button', { name: 'Publish…' }).click()
  // Listed, so the link preview carries the call to vote.
  await page.getByRole('radio', { name: /^Everyone/ }).check()
  await page.getByRole('button', { name: 'Confirm publish' }).click()
  const link = page.getByRole('link', { name: /\/s\/(?:[a-f0-9]{16}|[a-z0-9-]+-[a-z0-9]{4})$/ })
  await expect(link).toBeVisible({ timeout: 120_000 })
  const shareUrl = (await link.getAttribute('href'))!
  const slug = shareUrl.split('/s/')[1]!
  // A new publication's link reads as its title, with a short suffix.
  expect(slug).toMatch(/^e2e-tee-[a-z0-9]{4}$/)

  // A signed-out visitor sees the views and nothing private.
  const visitor = await browser.newContext()
  await watchCsp({ context: visitor, violations })
  const anonymous = await visitor.newPage()
  // The share page embeds the public payload in its HTML (#182); read it
  // as a visitor receives it, and check the whole page leaks nothing.
  const pageHtml = await (await anonymous.request.get(`/s/${slug}`)).text()
  const embedded = pageHtml.match(/<script type="application\/json" id="flp-public">([\s\S]*?)<\/script>/)?.[1]
  expect(embedded, 'embedded public payload').toBeTruthy()
  const payload = JSON.parse(embedded!)
  expect(pageHtml).not.toContain(designId)
  expect(pageHtml).not.toContain(email)
  expect(pageHtml).toContain(`rel="preload" as="image" href="${payload.renders.view_front}"`)
  // The link preview is the 1200×630 card the server draws from the front view
  // (beta audit, 10 Dec): the call to vote first in the description, the card as the large image.
  const ogImage = pageHtml.match(/<meta property="og:image" content="([^"]+)"/)?.[1]?.replaceAll('&amp;', '&')
  expect(ogImage).toMatch(new RegExp(`/s/${slug}/card\\.jpg\\?seq=${payload.seq}&c=[0-9a-f]{16}$`))
  expect(pageHtml).toContain(`<meta name="twitter:image" content="${ogImage!.replaceAll('&', '&amp;')}" />`)
  expect(pageHtml).toContain('<meta property="og:image:width" content="1200" />')
  expect(pageHtml).toContain('<meta property="og:image:height" content="630" />')
  expect(pageHtml).toContain('<meta name="twitter:card" content="summary_large_image" />')
  expect(pageHtml).toMatch(/<meta property="og:image:alt" content="E2E tee[^"]*Fashion Leader Vote" \/>/)
  expect(pageHtml).toMatch(/<meta property="og:description" content="Vote for “E2E tee”( by [^"]+)? — designed in 3D on Fashion Leader Vote\." \/>/)
  expect(pageHtml).toContain('<meta property="og:site_name" content="Fashion Leader Vote" />')
  const cardImage = await anonymous.request.get(ogImage!)
  expect(cardImage.status()).toBe(200)
  expect(cardImage.headers()['content-type']).toBe('image/jpeg')
  await anonymous.goto(`/s/${slug}`)
  const cardSize = await anonymous.evaluate(async (src) => {
    const bitmap = await createImageBitmap(await (await fetch(src)).blob())
    return { width: bitmap.width, height: bitmap.height }
  }, new URL(ogImage!).pathname + new URL(ogImage!).search)
  expect(cardSize).toEqual({ width: 1200, height: 630 })
  await expect(anonymous.getByRole('heading', { name: 'E2E tee' })).toBeVisible()
  // Five views: the main three, then the sleeves by the wearer's side (#179).
  expect(Object.keys(payload.renders)).toEqual(['view_front', 'view_three_quarter', 'view_back', 'view_left', 'view_right'])
  await expect(anonymous.getByRole('img')).toHaveCount(5)
  await expect(anonymous.getByRole('img', { name: "E2E tee, wearer's right sleeve" })).toBeVisible()
  await expect(anonymous.getByRole('img', { name: "E2E tee, wearer's left sleeve" })).toBeVisible()
  for (const kind of ['view_left', 'view_right']) {
    const sleeve = await anonymous.request.get(payload.renders[kind])
    expect(sleeve.status(), kind).toBe(200)
    expect(sleeve.headers()['content-type']).toMatch(/^image\//)
  }
  const overflow = (target: typeof anonymous) =>
    target.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 768 }]) {
    await anonymous.setViewportSize(viewport)
    expect(await overflow(anonymous), `public page @${viewport.width}`).toBeLessThanOrEqual(0)
  }
  // The pre-rendered overlay, as seen before the app's JavaScript runs.
  // (The dev server styles pages from JS, so its layout is checked on the
  // production build in measure.spec.ts.)
  const noScript = await browser.newContext({ javaScriptEnabled: false })
  const overlay = await noScript.newPage()
  await overlay.goto(`/s/${slug}`)
  // The 3D view's poster, then the five views.
  await expect(overlay.locator('#flp-static-share img')).toHaveCount(6)
  await expect(overlay.locator('#flp-static-share')).toContainText("Wearer's right")
  await expect(overlay.locator('#flp-static-share')).toContainText("Wearer's left")
  await noScript.close()
  await expect(anonymous.getByText('Creator-supplied preview, not a certified fit or manufacturing render.')).toBeVisible()
  const image = await anonymous.request.get(payload.renders.view_front)
  // Listed, so Vercel's edge may keep it a few minutes; the browser must ask again (decisions, 13 Dec).
  expect(image.headers()['cache-control']).toBe(publicImageEdgeHeaders({ slug: payload.slug })['Cache-Control'])
  expect(payload.garmentId).toBe('tee')
  expect(Object.keys(payload).sort()).toEqual(['displayName', 'garmentId', 'licence', 'publishedAt', 'renders', 'seq', 'slug', 'title'])

  // Both browsers are on the same source version, and it's the one saved.
  const headSeq = await page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    return (await (await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })).json()).headSeq as number
  }, designId)
  expect(payload.seq).toBe(headSeq)
  await expect(page.getByTestId('publication-live')).toHaveAttribute('data-published-seq', String(payload.seq))
  const shown = await anonymous.evaluate(async (path) => (await (await fetch(path)).json()).seq as number, `/api/flp/public/${slug}`)
  expect(shown).toBe(payload.seq)
  expect(JSON.stringify(payload)).not.toContain(designId)
  expect(JSON.stringify(payload)).not.toContain(email)

  // Unpublish: the public page is gone at once.
  await page.getByRole('button', { name: 'Unpublish', exact: true }).click()
  await page.getByRole('button', { name: 'Yes, unpublish' }).click()
  await expect(page.getByRole('button', { name: 'Publish…' })).toBeVisible()
  await anonymous.reload()
  await expect(anonymous.getByRole('heading', { name: 'This design is not available' })).toBeVisible()
  const neutralPage = await anonymous.locator('main').innerText()
  expect(neutralPage).not.toContain('E2E tee')

  // Delete from My Studio; the link stays gone.
  await page.goto('/studio')
  const card = page.getByRole('listitem').filter({ hasText: 'E2E tee' })
  await card.getByRole('button', { name: /^More actions for / }).click()
  await card.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('button', { name: 'Delete design' }).click()
  await expect(page.getByText('No designs yet.')).toBeVisible()
  await anonymous.reload()
  await expect(anonymous.getByRole('heading', { name: 'This design is not available' })).toBeVisible()
  expect(await anonymous.locator('main').innerText()).toBe(neutralPage)
  await anonymous.goto('/s/0123456789abcdef')
  await expect(anonymous.getByRole('heading', { name: 'This design is not available' })).toBeVisible()
  expect(await anonymous.locator('main').innerText()).toBe(neutralPage)
  await visitor.close()
  expectNoCspViolations({ violations })
})
