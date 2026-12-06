import { fileURLToPath } from 'node:url'

import { expect, test } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from 'vite'

import { deleteAccounts, newEmail, signIn } from './helpers'

/**
 * The Feedback tab (MVP validation, collaborator 5 Dec): on every page, by
 * keyboard, signed in or out, on a phone from the page's menu instead of
 * the tab (6 Dec), and what it sends reaches the admin's
 * Validation view through the same SQL the admin server calls
 * (`flp_admin_app_feedback`, migration 20261206120000_flp_validation.sql).
 */

const fileEnv = loadEnv('development', fileURLToPath(new URL('../../..', import.meta.url)), ['SUPABASE_'])
const env = { ...fileEnv, ...process.env }

// It reads the admin's SQL with the service key, which only the local stack has here.
test.skip(Boolean(process.env.E2E_BASE_URL), 'reads the database with the local service key')

const emails: string[] = []
const signedOutMessages: string[] = []

function admin() {
  return createClient(env.SUPABASE_URL!, env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } })
}

type AdminFeedback = {
  rating: number
  message: string | null
  route: string
  garment: string | null
  viewport_width: number | null
  viewport_height: number | null
  account_id: string | null
  contact_email: string | null
}

/** The admin's read of the newest feedback, as the Validation view gets it. */
async function adminFeedback({ message }: { message: string }) {
  const { data, error } = await admin().rpc('flp_admin_app_feedback', { p_from: new Date(Date.now() - 10 * 60_000).toISOString(), p_to: null, p_limit: 1000 })
  expect(error).toBeNull()
  return (data as AdminFeedback[]).find((row) => row.message === message) ?? null
}

test.afterAll(async () => {
  await deleteAccounts({ emails })

  if (signedOutMessages.length) {
    await admin().from('app_feedback').delete().in('message', signedOutMessages)
  }
})

test('signed in: send feedback by keyboard, and it shows in the admin query', async ({ page }) => {
  const email = newEmail({ label: 'feedback' })
  emails.push(email)
  await signIn({ page, email, returnTo: '/vote' })

  // The page settled first: a route change moves focus to the new page's content.
  await expect(page.getByRole('heading', { name: 'Vote', level: 1 })).toBeVisible()
  const tab = page.getByRole('button', { name: 'Feedback' })
  await expect(tab).toBeVisible()
  await tab.focus()
  await page.keyboard.press('Enter')

  const dialog = page.getByRole('dialog')
  await expect(page.getByRole('dialog', { name: 'How’s it going?' })).toBeVisible()

  // Escape closes it and gives focus back to the tab.
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(tab).toBeFocused()

  await page.keyboard.press('Enter')
  await expect(dialog).toBeVisible()

  // A rating is needed first.
  await dialog.getByRole('button', { name: 'Send' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Pick how it’s going first.')
  await expect(dialog.getByRole('radio', { name: /^1/ })).toBeFocused()

  // The 1–5 scale is one radio group: arrows move along it.
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(dialog.getByRole('radio', { name: /^4/ })).toBeChecked()

  const message = `Compare two is fun ${crypto.randomUUID().slice(0, 8)}`
  await dialog.getByRole('textbox', { name: /What would make it better\?/ }).fill(message)
  await dialog.getByRole('checkbox', { name: 'Email me back about this' }).check()
  await dialog.getByRole('button', { name: 'Send' }).click()

  await expect(dialog.getByRole('heading', { name: 'Thank you. We’ll email you back.' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog).toHaveCount(0)

  const row = await adminFeedback({ message })
  expect(row).toMatchObject({ rating: 4, route: '/vote', garment: null, viewport_width: 1280, viewport_height: 800, contact_email: email })
  expect(row?.account_id).toMatch(/^[0-9a-f-]{36}$/)
})

test('signed out on the landing: a rating and words, no email box, and the admin sees it without an account', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Feedback' }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('checkbox')).toHaveCount(0)
  await dialog.getByText('Great', { exact: true }).click()

  const message = `Lovely landing ${crypto.randomUUID().slice(0, 8)}`
  signedOutMessages.push(message)
  await dialog.getByRole('textbox', { name: /What would make it better\?/ }).fill(message)
  await dialog.getByRole('button', { name: 'Send' }).click()
  await expect(dialog.getByRole('heading', { name: 'Thank you. We read every one.' })).toBeVisible()

  expect(await adminFeedback({ message })).toMatchObject({ rating: 5, route: '/', account_id: null, contact_email: null })
})

test('on a phone the tab gives way: Feedback is in the header’s menu and the studio’s More', async ({ page }) => {
  // The tab sat over the garment at this size (share page, studio stage, Vote cards).
  await page.setViewportSize({ width: 375, height: 812 })
  const email = newEmail({ label: 'feedback-phone' })
  emails.push(email)
  await signIn({ page, email })

  // My Studio: no tab on the page, Feedback in the header's menu.
  // The page settled first: a route change moves focus to the new page's content.
  await expect(page.getByRole('button', { name: 'Create a T-shirt' })).toBeVisible()
  await expect(page.locator('[data-feedback-button]')).toBeHidden()
  const menu = page.getByRole('button', { name: 'Menu' })
  await menu.click()
  await page.getByRole('navigation', { name: 'More' }).getByRole('button', { name: 'Feedback' }).click()
  const dialog = page.getByRole('dialog', { name: 'How’s it going?' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('radio', { name: /^1/ })).toBeFocused()

  // The menu closed behind it, so focus goes back to the menu's button.
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(menu).toBeFocused()
  await expect(menu).toHaveAttribute('aria-expanded', 'false')

  // The studio: nothing over the stage; Feedback is under More on the bottom bar.
  await page.getByRole('button', { name: 'Create a T-shirt' }).click()
  await expect(page).toHaveURL(/\/create\?cloud=/)
  await expect(page.locator('[data-feedback-button]')).toBeHidden()
  const rail = page.getByRole('navigation', { name: 'Studio' })
  const more = rail.getByRole('button', { name: 'More', exact: true })
  await more.click()
  const row = rail.getByRole('button', { name: 'Feedback' })
  const box = (await row.boundingBox())!
  expect(box.height).toBeGreaterThanOrEqual(44)
  await row.click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(more).toBeFocused()
})

test('the browser cannot read anyone’s feedback back', async ({ request }) => {
  const response = await request.get(`${env.SUPABASE_URL}/rest/v1/app_feedback?select=message`, {
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY ?? '' },
  })
  // PostgREST: 401 for the anon role without the privilege.
  expect([401, 403]).toContain(response.status())
})
