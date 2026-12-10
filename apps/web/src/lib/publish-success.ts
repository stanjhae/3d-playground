import type { PublicationAudience } from './flp-api/contract'

/**
 * The moment after publishing (beta audit, 10 Dec, P1-12): a dashed box
 * with the link and small text buttons gave no sense of "you're live". Now
 * a headline, the picture people will see, and one big Share.
 */
export const PUBLISH_SUCCESS_COPY = {
  headline: 'It’s live!',
  share: 'Share',
  /**
   * Why to send it, in words that are true of the board: the Vote feed
   * shows designs with fewer than 3 votes first, so "votes put it higher in
   * Vote" would not be; Ranking orders by head-to-head picks, then votes.
   */
  sendToFriends: 'Send it to 3 friends — every vote shows on its page and helps it climb Ranking.',
  copied: 'Link copied. Paste it in a chat or a post.',
  previewAlt: {
    public: 'The preview people see when you send the link',
    link: 'Its front view, as people with the link see it',
  },
  /** A name the board can show: publishing "Untitled tee" to Everyone is nudged away from. */
  nameNudge: 'Give it a name people will remember.',
} as const

/**
 * The picture the success state shows: the 1200×630 share card for a design
 * in Vote (what a chat or post shows), the front view for a link-only one
 * (its link preview has no card: `docs/decisions.md`, 9 Dec). Keyed by the
 * published version, so a republish shows its own picture.
 */
export function livePreviewSrc({ slug, seq, audience }: { slug: string; seq: number | null; audience: PublicationAudience }) {
  const kind = audience === 'public' ? 'card' : 'image'
  const version = seq === null ? '' : `?seq=${seq}`
  return `/api/flp/public/${encodeURIComponent(slug)}/${kind}${version}`
}
