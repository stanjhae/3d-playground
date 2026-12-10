/**
 * What the 360° views' server and browser share: the comment filters and
 * the feed's kinds. No imports, so the browser bundle can take it whole.
 */

export const COMMENT_STATES = ['all', 'visible', 'hidden', 'reported'] as const
export type CommentState = (typeof COMMENT_STATES)[number]

export const FEED_KINDS = [
  'signup',
  'design',
  'publish',
  'unpublish',
  'vote',
  'comment',
  'report',
  'matchup',
  'pick',
  'follow',
  'feedback',
  'upload',
  'ai',
  'deletion',
  'admin',
] as const
export type FeedKind = (typeof FEED_KINDS)[number]
