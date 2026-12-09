import type { PublicationAudience, PublicationLicence } from './flp-api/contract'
import type { OwnerPublication } from './flp-api/publication'
import { LICENCE_ORDER, licenceAllowsRemix, licenceWithin } from './licence-credit'
import { initialAudience } from './publish-audience'

/**
 * What the publish review has picked so far; null is "not touched", which
 * shows the publication's current value. Cancel and opening another design
 * clear them all (`NO_CHOICES`), so a choice never carries over unseen.
 */
export type ReviewChoices = {
  audience: PublicationAudience | null
  licence: PublicationLicence | null
  allowRemix: boolean | null
}

export const NO_CHOICES: ReviewChoices = { audience: null, licence: null, allowRemix: null }

/** A new audience; link-only reserves all rights, so a licence picked before it is dropped. */
export function withAudience({ choices, audience }: { choices: ReviewChoices; audience: PublicationAudience }): ReviewChoices {
  return { ...choices, audience, licence: audience === 'link' ? null : choices.licence }
}

/**
 * What the review shows and publishes. A remix's `licenceCap` (its source's
 * licence) greys out freer licences; a current licence above the cap (the
 * source tightened since) shows as all rights reserved, with the reason
 * beside it, and the server refuses anything freer anyway.
 */
export function reviewState({
  choices,
  publication,
  licenceCap,
}: {
  choices: ReviewChoices
  publication: Pick<OwnerPublication, 'status' | 'licence' | 'allowRemix'> | null
  /** Null when the design isn't a remix. */
  licenceCap: PublicationLicence | null
}) {
  const audience = choices.audience ?? initialAudience({ status: publication?.status })
  const wanted = choices.licence ?? publication?.licence ?? 'all_rights_reserved'
  const licence: PublicationLicence =
    audience === 'link' || !licenceWithin({ licence: wanted, cap: licenceCap }) ? 'all_rights_reserved' : wanted
  const licenceIncludesRemix = licenceAllowsRemix({ licence })

  return {
    audience,
    licence,
    licenceIncludesRemix,
    // Link-only can't be remixed, and a CC licence always allows it (the server enforces both).
    allowRemix: audience === 'link' ? false : licenceIncludesRemix || (choices.allowRemix ?? publication?.allowRemix ?? false),
    licenceOptions: LICENCE_ORDER.map((option) => ({ licence: option, allowed: licenceWithin({ licence: option, cap: licenceCap }) })),
    /** Whether a remix's source limits the choice, so the review says why. */
    capped: licenceCap !== null && licenceCap !== 'cc_by_4',
  }
}
