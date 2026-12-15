import { type APIResponse, type Page, expect, test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

import { deleteAccounts, newEmail, signIn } from './helpers'

/**
 * Runway specks (beta, 7 Dec): each garment on the rail, in a strong blue,
 * worn by each styled figure on its share page, shot 12 times through one
 * whole Runway turn at 1366×768 (2×). Counts specks: small islands of skin
 * with the garment's blue all round them (skin poking through the cloth),
 * with the skin painted magenta so a highlight on the cloth isn't counted.
 * Not part of the normal suite (about 20 minutes a figure): run with
 * RUNWAY_SPECKS=1. RUNWAY_SPECKS_OUT=<dir> saves the PNGs;
 * RUNWAY_SPECKS_GARMENTS and _AVATARS narrow the set (an account holds 20
 * designs: one figure at a time); RUNWAY_SPECKS_NATURAL=1 shoots the skin as
 * drawn (for a PR); RUNWAY_SPECKS_REGIONS=1 paints each region of the skin
 * its own colour (hand green, arm magenta, torso yellow, leg cyan) to see
 * which pokes through.
 */

test.skip(!process.env.RUNWAY_SPECKS, 'Runway speck captures only (RUNWAY_SPECKS=1)')

const OUT = process.env.RUNWAY_SPECKS_OUT
const GARMENTS = (process.env.RUNWAY_SPECKS_GARMENTS ?? 'tee,gown,slip,mixed,coat,suit,hoodie,overall,tailored,vest,crop,dress,trousers,bomber,trucker,field').split(',')
const AVATARS = (process.env.RUNWAY_SPECKS_AVATARS ?? 'atelier-tall-female,atelier-tall').split(',')
const LAPTOP = { width: 1366, height: 768 }
/** Marks the skin magenta to count specks; RUNWAY_SPECKS_NATURAL=1 shoots it as it is drawn (for the PR). */
const MARK = !process.env.RUNWAY_SPECKS_NATURAL
/** A whole turn is `RUNWAY_SECONDS_PER_TURN` (24 s): a shot every 2 s. */
const SHOTS = 12
const BLUE = '#1f4fd1'

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

/** The API limits uploads per minute: wait as long as it asks, then try again. */
async function patiently(send: () => Promise<APIResponse>) {
  for (;;) {
    const response = await send()
    if (response.status() !== 429) return response
    const wait = Number(response.headers()['retry-after'] ?? 20)
    await new Promise((resolve) => setTimeout(resolve, (Number.isFinite(wait) ? wait : 20) * 1000 + 500))
  }
}

async function publishDesigns({ page }: { page: Page }) {
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem('flp-auth')!).access_token as string)
  const headers = { Authorization: `Bearer ${token}` }
  const { TINY_JPEG } = await import('../src/lib/image-fixtures')
  const { PUBLIC_RENDER_KINDS } = await import('../src/lib/flp-api/render-kinds.mjs')
  const data = Buffer.from(TINY_JPEG).toString('base64')
  const created = await page.evaluate(
    async ({ garments, avatars, blue }) => {
      const { createOwnedDesign } = await import('/src/lib/flp-api/client.ts')
      const { createEmptyCanonicalDocument } = await import('/src/lib/canonical-document.ts')
      const designs: Array<{ key: string; designId: string }> = []

      for (const garment of garments) {
        for (const avatar of avatars) {
          const content = createEmptyCanonicalDocument({ templateId: (garment === 'tee' ? 'tee-crew-short' : garment) as never })
          content.base = { kind: 'solid', color: blue } as typeof content.base
          content.avatar = { id: avatar } as typeof content.avatar
          const made = await createOwnedDesign({
            request: { mutationKey: crypto.randomUUID(), title: `Runway ${garment} ${avatar}`, content: content as never },
          })
          if (!made.ok) throw new Error(`create ${garment} failed: ${made.message}`)
          designs.push({ key: `${garment}-${avatar}`, designId: made.data.designId })
        }
      }
      return designs
    },
    { garments: GARMENTS, avatars: AVATARS, blue: BLUE },
  )

  const published: Array<{ key: string; slug: string }> = []

  for (const design of created) {
    const { head } = (await (await page.request.get(`/api/flp/designs/${design.designId}`, { headers })).json()) as { head: { seq: number } }
    const renders = (PUBLIC_RENDER_KINDS as string[]).map((kind) => ({ kind, data }))
    const rendered = await patiently(() => page.request.post(`/api/flp/designs/${design.designId}/renders`, { headers, data: { seq: head.seq, renders } }))
    expect(rendered.status(), `${design.key} renders`).toBe(201)
    const publication = await patiently(() => page.request.post(`/api/flp/designs/${design.designId}/publication`, { headers, data: { seq: head.seq } }))
    expect(publication.status(), `${design.key} publish`).toBe(200)
    published.push({ key: design.key, slug: ((await publication.json()) as { slug: string }).slug })
  }

  return published
}

/**
 * Paints the figure's skin a flat magenta, so skin through the cloth can't be
 * mistaken for a highlight on it: the dev server's own three, its scenes
 * patched to mark the skin (the base layer's material) as each frame starts.
 */
async function markSkin({ page, regions = false }: { page: Page; regions?: boolean }) {
  await page.evaluate(async (regions) => {
    const url = performance
      .getEntriesByType('resource')
      .map((entry) => entry.name)
      .find((name) => /\/\.vite\/deps\/three\.js/.test(name))
    if (!url) throw new Error('three not found among the dev server deps')
    const three = (await import(/* @vite-ignore */ url)) as typeof import('three')
    const update = three.Scene.prototype.updateMatrixWorld
    // The renderer updates the scene's matrices each frame (its `render` is wrapped by GpuPacing at mount).
    three.Scene.prototype.updateMatrixWorld = function (force) {
      this.traverse((node) => {
        const material = (node as import('three').Mesh).material as import('three').MeshStandardMaterial | undefined
        if ((node as import('three').SkinnedMesh).isSkinnedMesh && material?.userData?.baseLayer && !material.userData.marked) {
          material.userData.marked = true
          if (regions) {
            // Diagnosis: each region its own flat colour (hand green, arm magenta, torso yellow, leg cyan, kept white).
            const mesh = node as import('three').SkinnedMesh
            const skinIndex = mesh.geometry.getAttribute('skinIndex')
            const skinWeight = mesh.geometry.getAttribute('skinWeight')
            const colors = new Float32Array(skinIndex.count * 3)
            for (let i = 0; i < skinIndex.count; i += 1) {
              let best = 0
              for (let k = 1; k < 4; k += 1) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k
              const name = mesh.skeleton.bones[skinIndex.getComponent(i, best)]!.name
              const rgb = /^(upperarm|lowerarm)_/.test(name) ? [1, 0, 1] : /^(hand|index|middle|ring|pinky|thumb)_/.test(name) ? [0, 1, 0] : /^(thigh|calf)_/.test(name) ? [0, 1, 1] : /^(root|pelvis|spine_\d+|clavicle_|neck_)/.test(name) ? [1, 1, 0] : [1, 1, 1]
              colors.set(rgb, i * 3)
            }
            mesh.geometry.setAttribute('color', new three.BufferAttribute(colors, 3))
            const flat = new three.MeshBasicMaterial({ vertexColors: true })
            flat.userData = material.userData
            mesh.material = flat
            return
          }
          material.color.set(0x000000)
          material.emissive.set(0xff00ff)
          material.map = null
          material.needsUpdate = true
        }
      })
      return update.call(this, force)
    }
  }, regions)
}

/**
 * Islands of skin of `MIN_AREA` to `MAX_AREA` pixels (at 2×) with the
 * garment's blue all round them. A single pixel is the antialiased edge
 * where cloth meets skin, under half a CSS pixel; a larger island is skin
 * meant to show (a hand by a skirt, an open neckline).
 */
function countSpecks({ page, png }: { page: Page; png: Buffer }) {
  return page.evaluate(async (base64) => {
    const MIN_AREA = 2
    const MAX_AREA = 12
    const image = new Image()
    image.src = `data:image/png;base64,${base64}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
    const { width, height } = canvas
    const kind = new Uint8Array(width * height)

    for (let p = 0; p < width * height; p += 1) {
      const [r, g, b] = [data[p * 4]!, data[p * 4 + 1]!, data[p * 4 + 2]!]
      // The garment's blue, lit or shaded.
      if (b > r + 30 && b > g + 10) kind[p] = 1
      // The figure's skin (and its base layer), painted magenta (`markSkin`).
      else if (r > 140 && b > 140 && g < Math.min(r, b) - 50 && Math.abs(r - b) < 90) kind[p] = 2
    }

    const seen = new Uint8Array(width * height)
    const specks: Array<{ x: number; y: number; area: number }> = []

    for (let start = 0; start < width * height; start += 1) {
      if (kind[start] !== 2 || seen[start]) continue
      const stack = [start]
      seen[start] = 1
      let area = 0
      let rim = 0
      let blueRim = 0
      let sx = 0
      let sy = 0

      while (stack.length > 0) {
        const p = stack.pop()!
        area += 1
        const x = p % width
        const y = (p - x) / width
        sx += x
        sy += y

        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const n = ny * width + nx
          if (kind[n] === 2) {
            if (!seen[n]) {
              seen[n] = 1
              stack.push(n)
            }
          } else {
            rim += 1
            // Antialiased edges blend toward blue: look one pixel further too.
            const fx = nx + dx
            const fy = ny + dy
            const far = fx >= 0 && fy >= 0 && fx < width && fy < height ? fy * width + fx : n
            if (kind[n] === 1 || kind[far] === 1) blueRim += 1
          }
        }
      }

      if (area >= MIN_AREA && area <= MAX_AREA && rim > 0 && blueRim / rim >= 0.9) {
        specks.push({ x: Math.round(sx / area), y: Math.round(sy / area), area })
      }
    }

    return specks
  }, png.toString('base64'))
}

test('runway specks', async ({ page, browser }) => {
  test.setTimeout(60 * 60_000)
  await page.setViewportSize(LAPTOP)
  const email = newEmail({ label: 'runway-specks' })
  emails.push(email)
  await signIn({ page, email })
  const designs = await publishDesigns({ page })
  if (OUT) await mkdir(OUT, { recursive: true })

  // Twice the pixels: a speck one pixel wide at 1× is easy to lose.
  const context = await browser.newContext({ viewport: LAPTOP, deviceScaleFactor: 2 })
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 })
    Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 })
  })
  const viewer = await context.newPage()
  const report: Record<string, number[]> = {}

  for (const design of designs) {
    await viewer.goto(`/s/${design.slug}`)
    await expect(viewer.getByTestId('share-stage')).toHaveAttribute('data-stage', 'ready', { timeout: 60_000 })
    const canvas = viewer.getByTestId('share-3d-canvas')
    await expect(canvas, `${design.key} worn on the figure`).toHaveAttribute('data-figure', 'worn')
    await viewer.evaluate(() => document.querySelectorAll<HTMLElement>('[data-feedback-button]').forEach((element) => (element.style.visibility = 'hidden')))
    // The skin the cloth covers is measured once the cloth settles.
    await viewer.waitForTimeout(2_000)
    if (MARK) await markSkin({ page: viewer, regions: Boolean(process.env.RUNWAY_SPECKS_REGIONS) })
    await viewer.getByRole('button', { name: 'Runway' }).click()
    // Eased onto the turntable's orbit.
    await viewer.waitForTimeout(1_500)
    report[design.key] = []

    for (let shot = 0; shot < SHOTS; shot += 1) {
      const png = await canvas.screenshot(OUT ? { path: `${OUT}/${design.key}-${String(shot).padStart(2, '0')}.png` } : {})
      const specks = MARK ? await countSpecks({ page: viewer, png }) : []
      report[design.key]!.push(specks.length)
      if (specks.length > 0) console.log(`${design.key} #${shot}: ${JSON.stringify(specks.slice(0, 6))}`)
      await viewer.waitForTimeout(24_000 / SHOTS - 250)
    }
  }

  console.log(`RUNWAY SPECKS ${JSON.stringify(report)}`)
  await context.close()

  for (const [key, counts] of Object.entries(report)) {
    expect.soft(Math.max(...counts), `${key}: no skin specks through the garment over a whole turn`).toBe(0)
  }
})
