import { routeOfPath } from '../../lib/analytics'

/**
 * The in-app feedback answer (MVP validation, collaborator 5 Dec): what the
 * Feedback button sends and where. It goes straight to Supabase's REST API
 * as an insert into `public.app_feedback`, with the person's own token when
 * signed in and the publishable key when not, so the table's RLS is the
 * gate (insert-own, no reads) and its trigger is the rate limit (migration
 * 20261206120000_flp_validation.sql). The admin's Validation view reads it.
 *
 * Nothing personal goes with it but the account id: the page is its route
 * pattern (`/s/:slug`, never the slug), the garment is a catalogue id, the
 * viewport is two numbers.
 */

export const FEEDBACK_COPY = {
  button: 'Feedback',
  title: 'How’s it going?',
  ratingLegend: 'How’s it going?',
  ratings: ['Not good', 'Could be better', 'OK', 'Good', 'Great'] as const,
  messageLabel: 'What would make it better?',
  messageHint: 'Optional',
  contactLabel: 'Email me back about this',
  captured: 'We also note the page you’re on, the garment and your screen size. Nothing else.',
  send: 'Send',
  sending: 'Sending…',
  cancel: 'Cancel',
  close: 'Close',
  thanks: 'Thank you. We read every one.',
  thanksContact: 'Thank you. We’ll email you back.',
  pickRating: 'Pick how it’s going first.',
  limited: 'You’ve sent a lot of feedback this hour. Thank you! Please try again later.',
  failed: 'That didn’t send. Check your connection and try again.',
} as const

export const MESSAGE_MAX = 1000

/**
 * Feedback asked about one feature, beside it, rather than through the
 * Feedback tab: its own question, words only (no rating). Stored with the
 * topic so the admin can read each feature's answers apart. The question
 * lives here, once: the client may change it.
 */
export const FEEDBACK_TOPICS = {
  'draw-a-garment': {
    question: 'Would you use this in your design process, and what would you change?',
  },
} as const

export type FeedbackTopic = keyof typeof FEEDBACK_TOPICS

export type FeedbackRow = {
  account_id: string | null
  /** 1 to 5 from the Feedback tab; null for a topic's question, which has no rating. */
  rating: number | null
  message: string | null
  contact_ok: boolean
  route: string
  garment: string | null
  viewport_width: number | null
  viewport_height: number | null
  /** Only on a topic's answer: a row without it is the Feedback tab's, so it still sends where the column isn't there yet. */
  topic?: FeedbackTopic
}

const GARMENT_ID = /^[a-z0-9_-]{1,40}$/

const dimension = (value: number) => (Number.isFinite(value) && value >= 1 ? Math.min(20000, Math.round(value)) : null)

/** The row to store, from what the person chose and what the page knows. */
export function feedbackRow({
  rating,
  message,
  contactOk,
  pathname,
  garmentId,
  viewport,
  accountId,
  topic,
}: {
  /** Null only with a topic. */
  rating: number | null
  message: string
  contactOk: boolean
  pathname: string
  /** The garment open in the studio; only kept on the studio's own page. */
  garmentId: string | null
  viewport: { width: number; height: number }
  accountId: string | null
  topic?: FeedbackTopic
}): FeedbackRow {
  const route = routeOfPath({ pathname })
  const words = message.trim().slice(0, MESSAGE_MAX)

  return {
    account_id: accountId,
    // The table takes a missing rating only with a topic.
    rating: rating === null && topic ? null : Math.min(5, Math.max(1, Math.round(rating ?? 3))),
    message: words || null,
    // Without an account there is no address to write back to.
    contact_ok: Boolean(accountId) && contactOk,
    // `routeOfPath` names unknown paths `/:other`, which the table accepts.
    route,
    garment: route === '/create' && garmentId && GARMENT_ID.test(garmentId) ? garmentId : null,
    viewport_width: dimension(viewport.width),
    viewport_height: dimension(viewport.height),
    ...(topic ? { topic } : {}),
  }
}

export type SendResult = 'sent' | 'limited' | 'failed'

/** Inserts the row. `accessToken` is the signed-in session's; null sends as a signed-out visitor. */
export async function sendFeedback({
  row,
  supabaseUrl,
  publishableKey,
  accessToken,
  fetchImpl = fetch,
}: {
  row: FeedbackRow
  supabaseUrl: string
  publishableKey: string
  accessToken: string | null
  fetchImpl?: typeof fetch
}): Promise<SendResult> {
  try {
    const response = await fetchImpl(`${supabaseUrl.replace(/\/+$/, '')}/rest/v1/app_feedback`, {
      method: 'POST',
      headers: {
        apikey: publishableKey,
        // Signed out, the publishable key alone makes the request the `anon` role.
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        'Content-Type': 'application/json',
        // Nothing comes back: the browser can't read the table, by design.
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(row),
    })

    if (response.ok) return 'sent'
    return response.status === 429 ? 'limited' : 'failed'
  } catch {
    return 'failed'
  }
}
