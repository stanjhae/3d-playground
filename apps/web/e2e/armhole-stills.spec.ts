import { type Page, test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

import { deleteAccounts, expectSaved, newEmail, signIn } from './helpers'

/**
 * Armhole captures (beta, 7 Dec): each sleeveless garment, in white, worn by
 * each styled figure, at the views where the armhole shows what is inside
 * it, at 1366×768. Not part of the normal suite: run with ARMHOLE_STILLS=1
 * (and ARMHOLE_STILLS_OUT=<dir> to name where the PNGs go;
 * ARMHOLE_STILLS_GARMENTS, _AVATARS and _PRESETS narrow the set).
 */

test.skip(!process.env.ARMHOLE_STILLS, 'armhole captures only (ARMHOLE_STILLS=1)')

const OUT = process.env.ARMHOLE_STILLS_OUT ?? 'test-results/armhole-stills'
const PRESETS = (process.env.ARMHOLE_STILLS_PRESETS ?? 'front,threeQuarter,left,right').split(',')
const GARMENTS = (process.env.ARMHOLE_STILLS_GARMENTS ?? 'dress,vest,crop,gown,slip,overall,trousers,bomber,trucker,field').split(',')
const AVATARS = (process.env.ARMHOLE_STILLS_AVATARS ?? 'atelier-tall-female,atelier-tall').split(',')

const emails: string[] = []

test.afterAll(async () => {
  await deleteAccounts({ emails })
})

async function createDesigns({ page }: { page: Page }) {
  return page.evaluate(
    async ({ garments, avatars }) => {
      const { createOwnedDesign } = await import('/src/lib/flp-api/client.ts')
      const { createEmptyCanonicalDocument } = await import('/src/lib/canonical-document.ts')
      const designs: Array<{ key: string; avatar: string; designId: string }> = []

      for (const garment of garments) {
        for (const avatar of avatars) {
          const content = createEmptyCanonicalDocument({ templateId: garment as never })
          content.base = { kind: 'solid', color: '#ffffff' } as typeof content.base
          const created = await createOwnedDesign({
            request: { mutationKey: crypto.randomUUID(), title: `Armhole ${garment} ${avatar}`, content: content as never },
          })
          if (!created.ok) throw new Error(`create ${garment} failed: ${created.message}`)
          designs.push({ key: `${garment}-${avatar}`, avatar, designId: created.data.designId })
        }
      }
      return designs
    },
    { garments: GARMENTS, avatars: AVATARS },
  )
}

test('armhole captures', async ({ page }) => {
  test.setTimeout(30 * 60_000)
  await page.setViewportSize({ width: 1366, height: 768 })
  const email = newEmail({ label: 'armhole' })
  emails.push(email)
  await signIn({ page, email })
  const designs = await createDesigns({ page })
  await mkdir(OUT, { recursive: true })

  for (const design of designs) {
    // The share step: the figure wears the design (`isTryOn`).
    await page.goto(`/create?cloud=${design.designId}&step=share`)
    await expectSaved({ page })
    await page.evaluate(async (avatarId) => {
      const { useEditorStore } = await import('/src/lib/editor-store.ts')
      useEditorStore.getState().setAvatarId({ avatarId })
    }, design.avatar)
    // Let the model, the figure and the skin it covers land.
    await page.waitForTimeout(4_000)
    for (const preset of PRESETS) {
      await page.evaluate(async (cameraPreset) => {
        const { useEditorStore } = await import('/src/lib/editor-store.ts')
        useEditorStore.getState().setCameraPreset({ cameraPreset: cameraPreset as never })
      }, preset)
      await page.waitForTimeout(2_200)
      await page.locator('canvas[data-engine]').screenshot({ path: `${OUT}/${design.key}-${preset}.png` })
    }
  }
})
