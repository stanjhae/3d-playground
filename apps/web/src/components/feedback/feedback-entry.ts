/**
 * How a menu opens the Feedback dialog (phones, 6 Dec). On a phone the
 * Feedback tab on the right edge sat over the garment: the share page's 3D
 * view, the studio's stage and the Vote cards. Below md the tab is hidden
 * and Feedback is a row in the menu that is already there instead: the
 * header's menu on every page but the studio, and More on the studio's
 * bottom bar.
 *
 * The menus don't import the widget: they send this event, and the widget
 * (mounted once beside the router, main.tsx) opens its dialog. Nothing here
 * imports more than the build's env, so the landing's prerender can use it.
 */

export const FEEDBACK_OPEN_EVENT = 'flv:feedback-open'

/** Where the dialog was opened from, for the `feedback_opened` event. */
export type FeedbackEntry = 'tab' | 'menu'

export type FeedbackOpenDetail = {
  /** Where focus goes when the dialog closes: the menu's own button, as the row is gone by then. */
  returnFocus: HTMLElement | null
}

/** Without Supabase there is nowhere to send it (a guest-only demo build): no tab, no menu row. */
export function feedbackAvailable({
  env = import.meta.env as Record<string, unknown>,
}: { env?: Record<string, unknown> } = {}) {
  return Boolean(env.VITE_SUPABASE_URL && env.VITE_SUPABASE_PUBLISHABLE_KEY)
}

/** Asks the widget to open the dialog. `target` is for tests; the app uses the window. */
export function openFeedback({ returnFocus, target = window }: FeedbackOpenDetail & { target?: EventTarget }) {
  target.dispatchEvent(new CustomEvent<FeedbackOpenDetail>(FEEDBACK_OPEN_EVENT, { detail: { returnFocus } }))
}

/** The widget's side: calls `onOpen` for each request. Returns the unsubscribe. */
export function onFeedbackOpen({ onOpen, target = window }: { onOpen: (detail: FeedbackOpenDetail) => void; target?: EventTarget }) {
  function listener(event: Event) {
    onOpen((event as CustomEvent<FeedbackOpenDetail>).detail ?? { returnFocus: null })
  }

  target.addEventListener(FEEDBACK_OPEN_EVENT, listener)
  return () => target.removeEventListener(FEEDBACK_OPEN_EVENT, listener)
}
