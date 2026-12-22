import { type PublicationAudience, type PublicationStatus, audienceOfStatus } from './flp-api/contract'
import { JOINS_RANKING_WITH } from './ranking-rule'

/**
 * Who a first publish (or one after unpublishing) starts on. Link-only is a
 * developer decision for the founder to confirm (`docs/decisions.md`, 9 Dec:
 * most people asked would share privately first); flipping it to 'public'
 * is this one line. The review's words are true either way.
 */
export const FIRST_PUBLISH_AUDIENCE: PublicationAudience = 'link'

/**
 * Who can find a published design (validation report Phase 2, FLV2-05),
 * worded by what it means for votes (beta audit, 10 Dec): a beginner read
 * "Only people with the link" as the way to collect votes from friends,
 * and a link-only page has no vote button.
 */
export const AUDIENCE_COPY = {
  legend: 'Who can vote on it',
  link: {
    label: 'Just people I send it to',
    labelDetail: 'they can look, but can’t vote or comment',
    hint: 'Not in Vote, Ranking or on your profile.',
    live: 'Only people with the link can see it. It’s not in Vote, so it can’t get votes.',
    /** Where to find it again (client clip 15, 11 Dec). */
    whereYours: 'To find it again: My Studio, or your own Yours row on Vote, which only you see.',
    published: 'Shared by link. Only people you send it to can find it.',
    switchTo: 'Make it link-only',
    switched: 'Now link-only: it has left Vote, Ranking and your profile. Its link still works.',
  },
  public: {
    label: 'Everyone',
    labelDetail: 'it goes into Vote and Ranking, and people can vote and comment',
    hint: 'Also listed on your profile.',
    // Ranking lists a design once it has a counted vote or matchup (client clip 15, 11 Dec; `ranking-rule.ts`).
    live: `It’s in Vote now, where people can vote and comment, and under Yours there. It joins Ranking with ${JOINS_RANKING_WITH}.`,
    published: 'Published to Vote. Share the link to collect votes.',
    switchTo: 'Put it in Vote',
    switched: 'Now in Vote: it’s in Vote, Ranking and on your profile. Its link is unchanged.',
  },
  /**
   * What publishing never grants (the studio's consent point): pictures,
   * not the design. Remixing is the one opt-in to a copy.
   */
  noReuse: 'People see pictures of it, never your design files. Nobody can open, edit or reuse it unless you allow remixing.',
  noReuseLinkOnly: 'People see pictures of it, never your design files. Link-only designs can’t be remixed.',
} as const

/**
 * The audience the review starts on: `firstPublish` for a first publish
 * (`FIRST_PUBLISH_AUDIENCE` unless a test says otherwise), else the current one.
 */
export function initialAudience({
  status,
  firstPublish = FIRST_PUBLISH_AUDIENCE,
}: {
  status: PublicationStatus | null | undefined
  firstPublish?: PublicationAudience
}): PublicationAudience {
  return status === 'published' || status === 'unlisted' ? audienceOfStatus({ status }) : firstPublish
}

/** The other audience, for the live panel's switch. */
export function otherAudience({ audience }: { audience: PublicationAudience }): PublicationAudience {
  return audience === 'link' ? 'public' : 'link'
}
