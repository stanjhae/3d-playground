import { type PublicationAudience, type PublicationStatus, audienceOfStatus } from './flp-api/contract'

/**
 * Who can find a published design (validation report Phase 2, FLV2-05).
 * Most people asked would share privately first, so a first publish starts
 * link-only; a republish keeps whatever the design has now.
 */
export const AUDIENCE_COPY = {
  legend: 'Who can find it',
  link: {
    label: 'Only people with the link',
    hint: 'Not in Vote, Ranking or on your profile. Good for friends, clients or feedback.',
    live: 'Link only. Anyone you send the link to can view it; it isn’t in Vote, Ranking or on your profile.',
    published: 'Shared by link. Only people you send it to can find it.',
    switchTo: 'Make it link-only',
    switched: 'Now link-only: it has left Vote, Ranking and your profile. Its link still works.',
  },
  public: {
    label: 'Everyone',
    hint: 'Listed in Vote, Ranking and on your profile, where people can vote and comment.',
    live: 'Published. Anyone with the link can view it, and it’s in Vote and Ranking.',
    published: 'Share the link to collect votes.',
    switchTo: 'Make it public',
    switched: 'Now public: it’s in Vote, Ranking and on your profile. Its link is unchanged.',
  },
  /**
   * What publishing never grants (the studio's consent point): pictures,
   * not the design. Remixing is the one opt-in to a copy.
   */
  noReuse: 'People see pictures of it, never your design files. Nobody can open, edit or reuse it unless you allow remixing.',
  noReuseLinkOnly: 'People see pictures of it, never your design files. Link-only designs can’t be remixed.',
} as const

/** The audience the review starts on: link-only for a first publish, else the current one. */
export function initialAudience({ status }: { status: PublicationStatus | null | undefined }): PublicationAudience {
  return status === 'published' || status === 'unlisted' ? audienceOfStatus({ status }) : 'link'
}

/** The other audience, for the live panel's switch. */
export function otherAudience({ audience }: { audience: PublicationAudience }): PublicationAudience {
  return audience === 'link' ? 'public' : 'link'
}
