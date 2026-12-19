import { expect, type Page, test } from '@playwright/test'

import { clothPoint, createTee, expectSaved, materialsTab, newEmail, openPanel, signIn, stageStill, STUDIO_STAGE } from './helpers'
import { frontBusyness, PRINTED, show3d } from './print-survives'

/**
 * Fabrics and Surfaces that look like themselves on the 3D garment (client,
 * 17 Dec), read from the stage's own pixels: chiffon lets the background
 * through and cotton does not, two Surfaces differ with the whole garment in
 * view, and a print is still there on both. Shared by the phone
 * (`touch.spec.ts`) and the desktop (`cloth-look.spec.ts`).
 */

type Spot = { x: number; y: number }

/** Points of the stage well inside the garment's front, in its own pixels. */
async function frontSpots({ page }: { page: Page }): Promise<Spot[]> {
  await stageStill({ page })
  const centre = await clothPoint({ page, panel: 'front', x: 0.5, y: 0.5 })
  expect(centre, 'the front is in view').not.toBeNull()
  const spots = await page.locator(STUDIO_STAGE).evaluate((node, at) => {
    type Probe = (clientX: number, clientY: number) => { panel: string; x: number; y: number } | null
    const probe = (node as HTMLCanvasElement & { flvPanelPointAt?: Probe }).flvPanelPointAt!
    const rect = node.getBoundingClientRect()
    const reach = Math.min(rect.width, rect.height) * 0.12
    const found: { x: number; y: number }[] = []

    for (let dy = -reach; dy <= reach; dy += 2) {
      for (let dx = -reach; dx <= reach; dx += 2) {
        // Near the cloth (`studio-camera-glide.ts`), the front runs on past the stage's edge, where nothing is drawn.
        if (at.x + dx < rect.left || at.x + dx >= rect.right - 1 || at.y + dy < rect.top || at.y + dy >= rect.bottom - 1) {
          continue
        }

        const point = probe(at.x + dx, at.y + dy)

        if (point?.panel === 'front' && point.x > 0.15 && point.x < 0.85 && point.y > 0.15 && point.y < 0.85) {
          found.push({ x: Math.round(at.x + dx - rect.left), y: Math.round(at.y + dy - rect.top) })
        }
      }
    }

    return found
  }, centre!)
  expect(spots.length, 'enough of the front is in view').toBeGreaterThan(100)
  return spots
}

/** How light the stage is at each spot, 0 to 255. */
async function lightAt({ page, spots, name }: { page: Page; spots: Spot[]; name: string }) {
  await expectSaved({ page })
  // The cloth's maps load after the pick, and a few frames draw it.
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(800)
  const shot = await page.locator(STUDIO_STAGE).screenshot({ scale: 'css' })
  await test.info().attach(name, { body: shot, contentType: 'image/png' })

  return page.evaluate(
    async ({ data, spots }) => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      const { data: pixels } = context.getImageData(0, 0, image.width, image.height)
      return spots.map(({ x, y }) => {
        const at = (y * image.width + x) * 4
        return 0.2126 * pixels[at]! + 0.7152 * pixels[at + 1]! + 0.0722 * pixels[at + 2]!
      })
    },
    { data: shot.toString('base64'), spots },
  )
}

/** A reading, in the report and the run's log. */
function note(description: string) {
  console.log(description)
  test.info().annotations.push({ type: 'cloth-look', description })
}

/** The mean difference between two readings of the same spots. */
function apart({ a, b }: { a: number[]; b: number[] }) {
  return a.reduce((sum, value, index) => sum + Math.abs(value - b[index]!), 0) / a.length
}

async function pickFabric({ page, name, mapId }: { page: Page; name: string; mapId: string }) {
  await openPanel({ page, name: 'Colour & fabric' })
  await materialsTab({ page, name: 'Fabric' })
  await page.getByTestId('fabric-chooser').getByRole('button', { name: new RegExp(`^${name} `) }).click()
  await expect(page.getByTestId('garment-material')).toHaveAttribute('data-map-id', mapId)
  await show3d({ page })
}

async function background({ page, name }: { page: Page; name: 'White' | 'Black' }) {
  await openPanel({ page, name: 'Publish' })
  const choice = page.getByRole('radiogroup', { name: 'Background' }).getByRole('radio', { name, exact: true })
  await choice.click()
  await expect(choice).toHaveAttribute('aria-checked', 'true')
}

/** How far the cloth's own pixels move when the stage behind it goes from white to black, in the same light. */
async function backgroundThrough({ page, name }: { page: Page; name: string }) {
  await background({ page, name: 'White' })
  const spots = await frontSpots({ page })
  const onWhite = await lightAt({ page, spots, name: `${name} on white` })
  await background({ page, name: 'Black' })
  const onBlack = await lightAt({ page, spots, name: `${name} on black` })
  await background({ page, name: 'White' })
  return apart({ a: onWhite, b: onBlack })
}

async function newTee({ page, emails, label }: { page: Page; emails: string[]; label: string }) {
  // Reduced motion: the camera keeps the whole garment in view through every pick.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const email = newEmail({ label })
  emails.push(email)
  await signIn({ page, email })
  await createTee({ page })
  await expectSaved({ page })
}

export async function chiffonIsSeeThrough({ page, emails }: { page: Page; emails: string[] }) {
  await newTee({ page, emails, label: 'cloth-sheer' })

  await pickFabric({ page, name: 'Cotton', mapId: 'cotton-weave' })
  const cotton = await backgroundThrough({ page, name: 'Cotton' })
  await pickFabric({ page, name: 'Chiffon', mapId: 'chiffon-gauze' })
  const chiffon = await backgroundThrough({ page, name: 'Chiffon' })
  note(`background through cotton ${cotton.toFixed(1)}, chiffon ${chiffon.toFixed(1)} of 255`)

  expect(cotton, 'cotton hides the stage behind it').toBeLessThan(3)
  expect(chiffon, 'chiffon lets the stage behind it through').toBeGreaterThan(20)
}

export async function surfacesDiffer({ page, emails }: { page: Page; emails: string[] }) {
  await newTee({ page, emails, label: 'cloth-surface' })
  await pickFabric({ page, name: 'Cotton', mapId: 'cotton-weave' })
  await expect(page.getByRole('button', { name: /own colour/ })).toHaveCount(0)

  await materialsTab({ page, name: 'Surface' })
  const surface = page.getByRole('group', { name: 'Surface' })
  const readings: Record<string, number[]> = {}
  let spots: Spot[] | undefined

  for (const name of ['None', 'Twill', 'Quilted']) {
    const choice = surface.getByRole('button', { name, exact: true })
    await choice.click()
    await expect(choice).toHaveAttribute('aria-pressed', 'true')
    const box = (await choice.boundingBox())!
    expect(Math.min(box.width, box.height), `${name} is a full touch target`).toBeGreaterThanOrEqual(44)
    spots ??= await frontSpots({ page })
    readings[name] = await lightAt({ page, spots, name: `Surface ${name}` })
  }

  const pairs = [
    ['None', 'Twill'],
    ['None', 'Quilted'],
    ['Twill', 'Quilted'],
  ] as const

  for (const [a, b] of pairs) {
    const difference = apart({ a: readings[a]!, b: readings[b]! })
    note(`${a} to ${b}: ${difference.toFixed(2)} of 255`)
    expect.soft(difference, `${a} and ${b} differ with the whole garment in view`).toBeGreaterThan(2)
  }
}

export async function printShowsOnSheerCloth({ page, emails }: { page: Page; emails: string[] }) {
  await newTee({ page, emails, label: 'cloth-print' })
  await openPanel({ page, name: 'Colour & fabric' })
  await materialsTab({ page, name: 'Colour' })
  await page.getByRole('button', { name: 'Chevron', exact: true }).click()

  for (const [name, mapId] of [
    ['Chiffon', 'chiffon-gauze'],
    ['Satin', 'satin-sheen'],
  ] as const) {
    await pickFabric({ page, name, mapId })
    expect.soft(await frontBusyness({ page }), `the Chevron shows on ${name}`).toBeGreaterThan(PRINTED)
  }

  await materialsTab({ page, name: 'Surface' })
  await page.getByRole('group', { name: 'Surface' }).getByRole('button', { name: 'Quilted', exact: true }).click()
  expect.soft(await frontBusyness({ page }), 'the Chevron shows under another Surface').toBeGreaterThan(PRINTED)
}
