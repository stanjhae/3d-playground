import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

import { type BrowserContext, type Locator, type Page, expect } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from 'vite'

import { listFilesUnder, removeFiles } from '../src/lib/flp-api/storage-tree.mjs'
import { TERMS_VERSION } from '../src/lib/terms.ts'
import { currentTemplateFor } from '../src/lib/template-manifest.ts'
import { PATTERNS_STEP, STUDIO_ENTRIES, type StudioEntryFlags, type StudioEntryId, studioEntries } from '../src/lib/studio-entries.ts'

/** Shared steps for the journey suites (Q04 #189). */

const fileEnv = loadEnv('development', fileURLToPath(new URL('../../..', import.meta.url)), ['SUPABASE_', 'MAILPIT_'])
const env = { ...fileEnv, ...process.env }
const MAILPIT = env.MAILPIT_URL ?? 'http://127.0.0.1:54324'

/**
 * On a deployed environment with real SMTP, set `E2E_EMAIL_DOMAIN` to a domain
 * that accepts mail, so the app's emails don't bounce, and `E2E_CODE_SOURCE=admin`
 * to get each code from the auth admin API instead of an inbox. That proves the
 * sign-in journey, not that the email arrived, which `docs/deploy.md` checks by hand.
 */
const EMAIL_DOMAIN = env.E2E_EMAIL_DOMAIN ?? 'example.test'

export function newEmail({ label }: { label: string }) {
  return `e2e-${label}-${crypto.randomUUID().slice(0, 8)}@${EMAIL_DOMAIN}`
}

/**
 * A fresh code for `email`, which replaces the one its email carried. Asking
 * too soon would trip auth's 60 s resend rule for the app's own request, so
 * this waits until that email has gone.
 */
async function adminCode({ email, after }: { email: string; after: number }) {
  const headers = {
    apikey: env.SUPABASE_SECRET_KEY!,
    Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
    'Content-Type': 'application/json',
  }
  let sent = false

  for (let attempt = 0; attempt < 60 && !sent; attempt += 1) {
    const listed = (await (await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users?per_page=1000`, { headers })).json()) as {
      users: Array<{ email?: string; recovery_sent_at?: string; confirmation_sent_at?: string }>
    }
    const user = listed.users.find((entry) => entry.email === email)
    sent = [user?.recovery_sent_at, user?.confirmation_sent_at].some((at) => at && Date.parse(at) >= after)

    if (!sent) {
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  }

  if (!sent) {
    throw new Error(`No sign-in email was sent to ${email}`)
  }

  const response = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/generate_link`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ type: 'magiclink', email }),
  })
  const body = (await response.json()) as { email_otp?: string }

  if (!response.ok || !body.email_otp) {
    throw new Error(`No sign-in code for ${email} (${response.status})`)
  }

  return body.email_otp
}

/** The newest sign-in code Mailpit caught for `email` since `after`. */
export async function latestCode({ email, after }: { email: string; after: number }) {
  if (env.E2E_CODE_SOURCE === 'admin') {
    return adminCode({ email, after })
  }

  for (let attempt = 0; attempt < 40; attempt += 1) {
    const search = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}&limit=1`)
    const { messages = [] } = (await search.json()) as { messages?: Array<{ ID: string; Created: string }> }
    const message = messages[0]

    if (message && Date.parse(message.Created) >= after) {
      const full = (await (await fetch(`${MAILPIT}/api/v1/message/${message.ID}`)).json()) as { Text: string }
      const code = full.Text.match(/\b\d{6}\b/)?.[0]

      if (code) {
        return code
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 250))
  }

  throw new Error(`No sign-in code reached ${email}`)
}

const acceptButton = (page: Page) => page.getByRole('button', { name: 'Accept and continue' })
const termsGateHeading = (page: Page) => page.getByRole('heading', { name: 'Terms of use', level: 1 })

/** Accepts the terms of use (P1) on the gate in front of the page, and waits for the page behind it. */
async function acceptTermsGate({ page }: { page: Page }) {
  await acceptButton(page).click()
  await expect(termsGateHeading(page)).toHaveCount(0)
  await expect(page.getByText('Checking your account…')).toHaveCount(0)
}

/**
 * For a test that signs in by hand and lands on My Studio: accepts the
 * terms of use if this account hasn't yet (each new account is asked once,
 * P1), then waits for My Studio itself.
 */
export async function passTermsGate({ page }: { page: Page }) {
  const studio = page.getByRole('heading', { name: 'Your designs', level: 1 })
  await acceptButton(page).or(studio).first().waitFor({ timeout: 30_000 })

  if (await acceptButton(page).isVisible()) {
    await acceptTermsGate({ page })
  }

  await studio.waitFor()
}

/** Pages behind the terms gate (RequireSession). */
const GATED = /^\/(studio|create)(?:[/?#]|$)/

/**
 * Signs in with an email code; new accounts are created on first sign-in.
 * Hints start hidden for the suite (playwright.config.ts). `hints: true` shows
 * them in this tab once; dismissing them then survives reloads.
 * A new account is then asked to accept the terms of use (P1); this accepts
 * them and waits for the page behind, so the test starts where it did before
 * the gate existed. `acceptTerms: false` leaves the gate for the test.
 */
export async function signIn({
  page,
  email,
  returnTo = '/studio',
  hints = false,
  acceptTerms = true,
}: {
  page: Page
  email: string
  returnTo?: string
  hints?: boolean
  acceptTerms?: boolean
}) {
  if (hints) {
    await page.addInitScript(() => {
      if (!window.sessionStorage.getItem('flp-hints-seeded')) {
        window.sessionStorage.setItem('flp-hints-seeded', '1')
        window.localStorage.removeItem('flp-hints-dismissed')
      }
    })
  }
  await page.goto(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`)
  const requested = Date.now() - 2_000
  await page.getByRole('textbox', { name: 'Email' }).fill(email)
  await page.getByRole('button', { name: 'Email me a code' }).click()
  const code = await latestCode({ email, after: requested })
  await page.getByRole('textbox', { name: '6-digit code' }).fill(code)
  // The gate asks the API whether this account accepted the terms yet.
  const profile =
    acceptTerms && GATED.test(returnTo)
      ? page.waitForResponse(
          (response) => new URL(response.url()).pathname === '/api/flp/profile' && response.request().method() === 'GET',
          { timeout: 60_000 },
        )
      : null
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(new RegExp(`${returnTo.replace(/[/?]/g, '\\$&')}$`))

  if (profile) {
    const read = await profile
    const body = (await read.json().catch(() => null)) as { termsVersion?: string | null } | null

    if (read.ok() && body?.termsVersion !== TERMS_VERSION) {
      await acceptTermsGate({ page })
    }
  }
}

/**
 * Open a Layers row's More menu (UX review, 26 Nov): reorder, rename,
 * duplicate and delete live there now. `name` is the row's name, or a
 * pattern for it; the first matching row's menu opens.
 */
export async function openLayerMenu({ rail, name }: { rail: Locator; name: string | RegExp }) {
  const label = typeof name === 'string' ? `More actions for ${name}` : new RegExp(`^More actions for ${name.source}`)
  const button = rail.getByRole('button', { name: label, exact: typeof name === 'string' }).first()

  if ((await button.getAttribute('aria-expanded')) !== 'true') {
    await button.click()
  }

  await expect(rail.page().getByTestId('layer-row-menu')).toBeVisible()
}

/**
 * Opens a panel from the studio rail (studio redesign, 1 Dec): Garment,
 * Colour & fabric or Publish. The design tools are radios: use `chooseTool`.
 * On a phone Garment and Publish are under More in the bottom tool bar
 * (studio workspace, 2 Dec), so More opens first when the entry is not
 * shown; Colour & fabric is first on the bar there, as "Colour".
 */
export async function openPanel({ page, name, tap = false }: { page: Page; name: 'Garment' | 'Colour & fabric' | 'Publish'; tap?: boolean }) {
  const rail = page.getByRole('navigation', { name: 'Studio' })
  const entry =
    name === 'Colour & fabric'
      ? rail.getByRole('button', { name: /^Colour( & fabric)?$/ }).filter({ visible: true }).first()
      : rail.getByRole('button', { name, exact: true })
  const more = rail.getByRole('button', { name: 'More', exact: true })
  await expect(entry.or(more).first()).toBeVisible()

  if (!(await entry.isVisible())) {
    await (tap ? more.tap() : more.click())
  }

  await (tap ? entry.tap() : entry.click())
}

/**
 * Opens a tab of the Materials panel (collaborator, 5 Dec): Colour holds the
 * cloth colour and colourways; Fabric and Surface their own. Patterns are a
 * step of their own (`pickPattern`).
 */
export async function materialsTab({ page, name }: { page: Page; name: 'Colour' | 'Fabric' | 'Surface' }) {
  const tab = page.getByRole('tablist', { name: 'Materials' }).getByRole('tab', { name, exact: true })
  await tab.click()
  await expect(tab).toHaveAttribute('aria-selected', 'true')
}

/** A design tool's name, as the rail says it. "Pockets & buttons" is the Sewing pattern & pockets entry's old name. */
export type ToolName = 'Draw' | 'Text' | 'Graphics' | 'Upload' | 'Patterns' | 'Edit sketch' | 'Sewing pattern & pockets' | 'Pockets & buttons'

const TOOL_ENTRY: Record<ToolName, StudioEntryId> = {
  Draw: 'draw',
  Text: 'text',
  Graphics: 'graphics',
  Upload: 'upload',
  Patterns: 'patterns',
  'Edit sketch': 'sketch',
  'Sewing pattern & pockets': 'sewing',
  'Pockets & buttons': 'sewing',
}

/**
 * "Create a T-shirt" in My Studio. A new design opens on Garment with no
 * tool picked (client photo 3, 11 Dec); most specs go on to design, so this
 * picks `tool` (Draw by default) as a designer would. `tool: null` stays on
 * Garment. My Studio's button still makes the cloud design at once; a
 * garment tile's start is `startDesign`.
 */
export async function createTee({
  page,
  tool = 'Draw',
}: {
  page: Page
  tool?: ToolName | null
}) {
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expect(page).toHaveURL(/\/create\?cloud=[0-9a-f-]+&step=select/)

  if (tool) {
    await chooseTool({ page, tool })
    await expect(page).toHaveURL(/step=design/)
  }
}

/**
 * Picks a design tool from the rail (or the phone's bar). Picking the
 * current one changes nothing. Found by its rail id, so an advanced entry's
 * longer accessible name ("Sewing pattern & pockets, advanced") is no matter.
 */
export async function chooseTool({ page, tool }: { page: Page; tool: ToolName }) {
  await page
    .getByRole('radiogroup', { name: 'Tools' })
    .locator(`[role="radio"][data-rail-entry="${TOOL_ENTRY[tool]}"]`)
    .filter({ visible: true })
    .first()
    .click()
}

/**
 * Opens any step bar entry by its id (`studio-entries.ts`): `garment`,
 * `cloth`, `patterns`, `draw`, `text`, `graphics`, `upload`, `sketch`,
 * `sewing`, `publish`. On the old phone bar (`VITE_FLP_STUDIO_LAYOUT=false`)
 * More opens first when the entry is under it. Waits until it is current.
 */
export async function openEntry({ page, id, tap = false }: { page: Page; id: StudioEntryId; tap?: boolean }) {
  const rail = page.getByRole('navigation', { name: 'Studio' })
  const entry = rail.locator(`[data-rail-entry="${id}"]`).filter({ visible: true }).first()
  const more = rail.getByRole('button', { name: 'More', exact: true })
  await expect(entry.or(more).first()).toBeVisible()

  if (!(await entry.isVisible())) {
    await (tap ? more.tap() : more.click())
  }

  await (tap ? entry.tap() : entry.click())
  const current = rail.locator(`[data-rail-entry="${id}"][aria-current="true"], [data-rail-entry="${id}"][aria-checked="true"]`)
  await expect(current.first()).toBeAttached()
}

/**
 * Opens the Patterns step and picks one of its "Patterns in your colours" by
 * name ("Chevron"), or "None". Waits for its tick.
 */
export async function pickPattern({ page, name, tap = false }: { page: Page; name: string; tap?: boolean }) {
  await openEntry({ page, id: 'patterns', tap })
  const step = page.getByRole('region', { name: 'Patterns', exact: true }).filter({ visible: true })
  const kind = step.getByRole('tab', { name: /^Patterns in your colours/ })
  await (tap ? kind.tap() : kind.click())
  const tile = step.getByRole('button', { name: name === 'None' ? 'None, no pattern' : name, exact: true })
  await (tap ? tile.tap() : tile.click())
  await expect(tile).toHaveAttribute('aria-pressed', 'true')
}

/** What the e2e build has on (the flag profile in playwright.config.ts). */
export function e2eEntryFlags(): StudioEntryFlags {
  return {
    patterns: PATTERNS_STEP,
    sketch: process.env.VITE_FLP_SKETCH === 'true',
    trims: process.env.VITE_FLP_TRIMS === 'true',
  }
}

/** The step bar's ids in order, as this e2e build shows them. */
export function barEntryIds(flags: StudioEntryFlags = e2eEntryFlags()) {
  return studioEntries({ flags }).map((entry) => entry.id)
}

/** An entry's label as the rail shows it. */
export function entryLabel({ id }: { id: StudioEntryId }) {
  return STUDIO_ENTRIES.find((entry) => entry.id === id)!.label
}

/**
 * Starts a design as a garment tile does (`startDesignFromGarment`): the
 * studio opens on a fresh draft of `garment`, and no design is made in the
 * account until the first real change. Signed in or not. Until the new-design
 * tiles call it, this opens the tile's address; the tiles session switches
 * it to press the tile (`[data-garment-tile]`) once they exist.
 */
export async function startDesign({ page, garment }: { page: Page; garment: string }) {
  const tile = page.locator(`[data-garment-tile="${garment}"]`).filter({ visible: true })

  if ((await tile.count()) > 0) {
    await tile.first().click()
  } else {
    await page.goto(`/create?step=select&garment=${garment}&fresh=1`)
  }

  await expect(page).toHaveURL(new RegExp(`/create\\?.*garment=${garment}`))
  await expect(page.locator('[data-studio-part="tools"]')).toBeVisible({ timeout: 30_000 })
}

/** How many designs the signed-in account has, read from the API (the 20-design cap counts these). */
export async function cloudDesignCount({ page }: { page: Page }) {
  return page.evaluate(async () => {
    const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
    const response = await fetch('/api/flp/designs', { headers: { Authorization: `Bearer ${token}` } })
    const body = (await response.json()) as { designs?: unknown[]; items?: unknown[] } | unknown[]
    return Array.isArray(body) ? body.length : (body.designs ?? body.items ?? []).length
  })
}

/** Whether the e2e build has the landing's Live Demo on (off on beta and in the default run). */
export function landingDemoOn() {
  return process.env.VITE_FLP_LANDING_DEMO === 'true'
}

export const LANDING_DEMO_SKIP = 'The Live Demo is off (VITE_FLP_LANDING_DEMO); run with E2E_FLAGS=every'

/**
 * A tile in the Graphics library. Placed graphics are named for their
 * label in the Layers panel too (tester pass 3), so look only in the library.
 */
export function graphicTile({ page, label }: { page: Page; label: string }) {
  return page.getByRole('list', { name: 'Graphics library' }).getByRole('button', { name: label, exact: true })
}

/** An account that exists before its first sign-in, with no code sent yet. */
export async function createExistingAccount({ email }: { email: string }) {
  const admin = createClient(env.SUPABASE_URL!, env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error } = await admin.auth.admin.createUser({ email, email_confirm: true })

  if (error) {
    throw error
  }
}

/** Runs SQL in the local database container. Local stack only. */
export function localSql({ sql }: { sql: string }) {
  execFileSync('docker', ['exec', 'supabase_db_3d-playground', 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', sql])
}

/** Makes the code just sent to `email` older than its 10-minute expiry. */
export function expireSentCode({ email }: { email: string }) {
  localSql({ sql: `update auth.users set recovery_sent_at = now() - interval '11 minutes' where email = '${email}'` })
}

/** Removes the e2e accounts a run created (local or a test environment). */
export async function deleteAccounts({ emails }: { emails: string[] }) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY || emails.length === 0) {
    return
  }

  const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 })

  for (const user of data?.users ?? []) {
    if (user.email && emails.includes(user.email)) {
      // Files first, as scripts/delete-account.mjs does (#151).
      await removeFiles({ admin, files: await listFilesUnder({ admin, prefix: user.id }) })
      await admin.auth.admin.deleteUser(user.id)
    }
  }
}

export function panelCanvas({ page, panel }: { page: Page; panel: 'Front' | 'Back' | 'Right sleeve' | 'Left sleeve' }) {
  // The selected panel's name ends in ", active" (#248), so match the start.
  return page.locator(`canvas[aria-label^="Design panel ${panel}"]`)
}

/** A side's button in the thumbnails under the side being worked on (lg) or the tabs above it (phone). */
export function sideButton({ page, panel }: { page: Page; panel: 'Front' | 'Back' | 'Right sleeve' | 'Left sleeve' }) {
  // A thumbnail is named "Back side" (only the camera's view is just "Back"); a phone tab, "Back".
  return page.getByRole('navigation', { name: 'Draw', exact: true }).getByRole('button', { name: new RegExp(`^${panel} side$|^${panel}$`) })
}

/**
 * Brings a side's canvas on screen. At lg the studio shows one side large
 * by default (studio workspace, 2 Dec), and a phone one at a time: the
 * others are a press away on their thumbnail or tab. With every side shown
 * this changes nothing.
 */
export async function focusSide({ page, panel }: { page: Page; panel: 'Front' | 'Back' | 'Right sleeve' | 'Left sleeve' }) {
  const canvas = panelCanvas({ page, panel })
  const button = sideButton({ page, panel })
  await expect(canvas.or(button).first()).toBeVisible()

  if (!(await canvas.isVisible())) {
    await button.click()
    await expect(canvas).toBeVisible()
  }
}

/** Every side at once in a grid, as the studio showed them at lg before one side large became the default. */
export async function showAllSides({ page }: { page: Page }) {
  const all = page.getByRole('radiogroup', { name: 'Sides shown' }).getByRole('radio', { name: 'All sides', exact: true })
  await all.click()
  await expect(all).toHaveAttribute('aria-checked', 'true')
}

/** A short diagonal brush stroke across the middle of a panel, bringing it on screen first. */
export async function drawStroke({
  page,
  panel,
}: {
  page: Page
  panel: 'Front' | 'Back' | 'Right sleeve' | 'Left sleeve'
}) {
  await focusSide({ page, panel })
  const box = await panelCanvas({ page, panel }).boundingBox()

  if (!box) {
    throw new Error(`${panel} canvas is not visible`)
  }

  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 8 })
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.45, { steps: 8 })
  await page.mouse.up()
}

export async function expectSaved({ page }: { page: Page }) {
  await expect(page.getByRole('status').filter({ hasText: 'Saved at' })).toBeVisible({ timeout: 20_000 })
}

/** A blank garment publishes only after this deliberate tick in the publish review. */
export async function confirmBlankPublish({ page }: { page: Page }) {
  // Worded for where it goes: "Publish it…" by link, "Put it in Vote…" for Everyone.
  await page.getByRole('checkbox', { name: /with nothing on it$/ }).check()
}

/**
 * Records every Content-Security-Policy violation on pages in `context`
 * (into `violations` when given, to share one list across contexts)
 * (Q02 #187): `securitypolicyviolation` events and the console reports
 * Chromium logs for blocked loads. Assert with `expectNoCspViolations`.
 */
export async function watchCsp({ context, violations = [] }: { context: BrowserContext; violations?: string[] }) {
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      console.error(`CSP violation: ${event.effectiveDirective} blocked ${event.blockedURI || 'inline'} at ${event.sourceFile}:${event.lineNumber}`)
    })
  })
  const listen = (page: Page) => {
    page.on('console', (message) => {
      const text = message.text()

      if (/CSP violation|Content Security Policy/i.test(text)) {
        violations.push(`${page.url()}: ${text}`)
      }
    })
  }
  context.pages().forEach(listen)
  context.on('page', listen)
  return violations
}

export function expectNoCspViolations({ violations }: { violations: string[] }) {
  expect(violations, 'CSP violations').toEqual([])
}

type PanelName = 'Front' | 'Back' | 'Right sleeve' | 'Left sleeve'

/** On a narrow or touch screen the studio shows one view at a time: picks the flat sides. */
export async function showPanels({ page }: { page: Page }) {
  const toggle = page.getByRole('radiogroup', { name: 'View', exact: true })
  // A tablet's wide layout starts with the flat sides folded away (11 Dec layout, below xl).
  const showSides = page.getByRole('button', { name: 'Flat 2D sides', exact: true, pressed: false })
  // Whichever the layout shows first: the toggle, the button, or the panels themselves.
  await expect(toggle.or(showSides).or(panelCanvas({ page, panel: 'Front' })).first()).toBeVisible()

  if (await toggle.isVisible()) {
    await toggle.getByRole('radio', { name: 'Flat view' }).click()
  } else if (await showSides.isVisible()) {
    await showSides.click()
  }
}

/**
 * A finger drag across the middle of a panel, sent as real touch input
 * through CDP (`Input.dispatchTouchEvent`), so the browser itself makes the
 * touch and pointer events, with `pointerType: 'touch'`. Chromium only, in
 * a context with `hasTouch` (the `chromium-touch` and `ipad` projects).
 */
export async function touchStroke({ page, panel }: { page: Page; panel: PanelName }) {
  await focusSide({ page, panel })
  const box = await panelCanvas({ page, panel }).boundingBox()

  if (!box) {
    throw new Error(`${panel} canvas is not visible`)
  }

  const cdp = await page.context().newCDPSession(page)
  const at = (fx: number, fy: number) => [{ x: box.x + box.width * fx, y: box.y + box.height * fy, id: 1 }]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0.3, 0.4) })
  for (let step = 1; step <= 16; step += 1) {
    const t = step / 16
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(0.3 + 0.4 * t, 0.4 + 0.1 * Math.sin(Math.PI * t)) })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}

/** The point count of each saved paint stroke on a panel, read back from the API. */
export async function savedStrokes({ page, panel = 'front' }: { page: Page; panel?: 'front' | 'back' | 'left' | 'right' }) {
  await expectSaved({ page })
  const designId = new URL(page.url()).searchParams.get('cloud')!

  return page.evaluate(
    async ({ id, key }) => {
      const token = JSON.parse(localStorage.getItem('flp-auth')!).access_token
      const response = await fetch(`/api/flp/designs/${id}`, { headers: { Authorization: `Bearer ${token}` } })
      const { head } = await response.json()
      type Layer = { kind: string; strokes?: { points: number[] }[] }

      return (head.content.panels[key].layers as Layer[])
        .filter((layer) => layer.kind === 'paint')
        .flatMap((layer) => layer.strokes ?? [])
        .map((stroke) => stroke.points.length / 2)
    },
    { id: designId, key: panel },
  )
}

/**
 * Settles a page for `toHaveScreenshot`: fonts loaded, and every canvas
 * (the 3D view and the paint panels) returned as a mask, since WebGL in
 * software on a runner never draws the same pixels twice.
 */
export async function visualMasks({ page }: { page: Page }) {
  await page.evaluate(() => document.fonts.ready)
  return [page.locator('canvas')]
}

/**
 * Publishes the open design's saved head through the API, with a tiny
 * placeholder image for every view, so a share page exists without the
 * minutes a real render takes on a runner. Returns the share slug.
 * `extras` adds on-figure or colourway pictures (published looks), each a
 * placeholder of its own `data` when given, else the tiny one. `still`
 * (base64 JPEG) replaces the tiny picture for every view, for page-speed
 * runs that need pictures the size the studio publishes.
 */
export async function publishWithPlaceholders({
  page,
  extras = [],
  still,
  allowRemix,
  audience,
}: {
  page: Page
  extras?: Array<{ kind: string; data?: string }>
  still?: string
  /** Left out, the server's default: not remixable (owner, 9 Dec). */
  allowRemix?: boolean
  /** Everyone (in Vote) or link only; left out, the server's default. */
  audience?: 'public' | 'link'
}) {
  const { TINY_JPEG } = await import('../src/lib/image-fixtures')
  const { PUBLIC_RENDER_KINDS } = await import('../src/lib/flp-api/render-kinds.mjs')
  await expectSaved({ page })
  const designId = new URL(page.url()).searchParams.get('cloud')!
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem('flp-auth')!).access_token as string)
  const headers = { Authorization: `Bearer ${token}` }
  const request = page.request
  const { head } = (await (await request.get(`/api/flp/designs/${designId}`, { headers })).json()) as { head: { seq: number } }
  const data = still ?? Buffer.from(TINY_JPEG).toString('base64')
  const renders = [
    ...(PUBLIC_RENDER_KINDS as string[]).map((kind) => ({ kind, data })),
    ...extras.map((extra) => ({ kind: extra.kind, data: extra.data ?? data })),
  ]
  const rendered = await request.post(`/api/flp/designs/${designId}/renders`, { headers, data: { seq: head.seq, renders } })
  expect(rendered.status(), 'renders upload').toBe(201)
  const published = await request.post(`/api/flp/designs/${designId}/publication`, { headers, data: { seq: head.seq, ...(allowRemix === undefined ? {} : { allowRemix }), ...(audience ? { audience } : {}) } })
  expect(published.status(), 'publish').toBe(200)
  return ((await published.json()) as { slug: string }).slug
}

/** A panel's true width ÷ height on the tee new designs pin (its print rectangle). */
export function newTeePanelAspect({ panel }: { panel: 'front' | 'back' | 'left' | 'right' }) {
  const { uv } = currentTemplateFor({ templateId: 'tee-crew-short' }).regions[panel]!
  return (uv.u1 - uv.u0) / (uv.v1 - uv.v0)
}

/** The studio's 3D view. */
export const STUDIO_STAGE = 'canvas[aria-describedby="studio-scene-description"]'

/**
 * Waits until the 3D garment has stopped turning: the cloth under a few
 * fixed screen points reads the same across several frames. Orbit's damping
 * runs per rendered frame, so on CI's software WebGL (about 1 frame a second)
 * a turn keeps drifting for tens of seconds, where a laptop settles in one;
 * a fixed wait then measured a spot that had moved by the time the finger
 * landed (CI's iPad run of the Tap to place test, 11 Dec).
 */
export async function stageStill({ page, timeout = 60_000 }: { page: Page; timeout?: number }) {
  const read = () =>
    page.locator(STUDIO_STAGE).evaluate(async (node) => {
      type Probe = (clientX: number, clientY: number) => { panel: string; x: number; y: number } | null
      const probe = (node as HTMLCanvasElement & { flvPanelPointAt?: Probe }).flvPanelPointAt
      const rect = node.getBoundingClientRect()
      const spots = [
        [0.5, 0.5],
        [0.4, 0.35],
        [0.6, 0.65],
      ] as const
      const sample = () => spots.map(([u, v]) => probe?.(rect.left + rect.width * u, rect.top + rect.height * v) ?? null)
      const frames = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done()))))

      if (!probe) {
        return false
      }

      const before = sample()
      await frames()
      const after = sample()
      return before.every((point, index) => {
        const other = after[index]
        return point === null || other === null ? point === other : point.panel === other.panel && Math.hypot(point.x - other.x, point.y - other.y) < 0.002
      })
    })

  await expect.poll(read, { timeout, intervals: [100, 250, 500] }).toBe(true)
}

/**
 * A screen point over the 3D garment on `panel`, nearest the panel point
 * `x`, `y`, found through the canvas's own lookup (`flvPanelPointAt`). Null
 * when that side is not in view.
 */
export async function clothPoint({ page, panel, x = 0.5, y = 0.5 }: { page: Page; panel: string; x?: number; y?: number }) {
  return page.locator(STUDIO_STAGE).evaluate(
    (node, want) => {
      type Probe = (clientX: number, clientY: number) => { panel: string; x: number; y: number } | null
      const probe = (node as HTMLCanvasElement & { flvPanelPointAt?: Probe }).flvPanelPointAt
      const rect = node.getBoundingClientRect()
      let best: { x: number; y: number; distance: number } | null = null

      if (!probe) {
        return null
      }

      for (let row = 0; row <= 40; row += 1) {
        for (let column = 0; column <= 40; column += 1) {
          const clientX = rect.left + (rect.width * column) / 40
          const clientY = rect.top + (rect.height * row) / 40
          const point = probe(clientX, clientY)

          if (point?.panel !== want.panel) {
            continue
          }

          const distance = Math.hypot(point.x - want.x, point.y - want.y)

          if (!best || distance < best.distance) {
            best = { x: clientX, y: clientY, distance }
          }
        }
      }

      return best
    },
    { panel, x, y },
  )
}

type TouchPoint = { x: number; y: number }

/** Fingers on the screen through CDP, so the browser makes its own touch and pointer events. */
export async function fingers({ page }: { page: Page }) {
  const cdp = await page.context().newCDPSession(page)
  const points = (list: TouchPoint[]) => list.map((point, index) => ({ x: point.x, y: point.y, id: index + 1 }))

  return {
    async swipe(paths: { from: TouchPoint; to: TouchPoint }[], steps = 12) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(paths.map((path) => path.from)) })

      for (let step = 1; step <= steps; step += 1) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: points(
            paths.map((path) => ({
              x: path.from.x + ((path.to.x - path.from.x) * step) / steps,
              y: path.from.y + ((path.to.y - path.from.y) * step) / steps,
            })),
          ),
        })
      }

      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    },
    // CDP sends the lift only once the page has taken the press, so on a slow
    // page (CI's software WebGL) the browser stamped it seconds late and a tap
    // read as a long press (CI's iPad run, 11 Dec). A finger lifts 80 ms after it lands.
    // `drift`: a finger that slides a little before it lifts, as on a phone; `ms`: how long it rests.
    async tap(at: TouchPoint, { drift, ms = 80 }: { drift?: TouchPoint; ms?: number } = {}) {
      const landed = Date.now() / 1000
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points([at]), timestamp: landed })

      if (drift) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points([{ x: at.x + drift.x, y: at.y + drift.y }]), timestamp: landed + ms / 2000 })
      }

      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: landed + ms / 1000 })
    },
  }
}
