import { type PublicationLicence, isLivePublication } from './flp-api/contract.ts'

/**
 * A publication's licence and the credit it carries (validation report
 * Phase 2, FLV2-05 and FLV2-11): publishing grants no reuse unless the
 * designer picks a Creative Commons licence. Shared by the publish review,
 * the share page and the downloads, so the three say the same thing.
 */

const OPTIONS: Record<PublicationLicence, { label: string; hint: string }> = {
  all_rights_reserved: {
    label: 'All rights reserved',
    hint: 'People can look, not copy. Remixing only if you allow it.',
  },
  cc_by_4: {
    label: 'CC BY 4.0',
    hint: 'Anyone may reuse and adapt it, with credit to you.',
  },
  cc_by_nc_4: {
    label: 'CC BY-NC 4.0',
    hint: 'Reuse and adapt with credit, not for commercial use.',
  },
}

export const LICENCE_COPY = {
  legend: 'Reuse',
  options: OPTIONS,
  /** Beside the remix checkbox when a CC licence already allows it. */
  remixIncluded: 'included with the licence',
  /** The review's line on what publishing grants, under a CC licence. */
  noReuseCc: 'People see pictures of it, never your design files. Anyone may remix it and reuse what they see, under the licence you chose.',
  deedLink: 'Read the licence',
  /** Under the select when a remix's source limits the choice. */
  remixCapped: 'A remix can’t be shared more freely than the design it came from.',
} as const

/** The order the review offers them in: the one that grants nothing first. */
export const LICENCE_ORDER: readonly PublicationLicence[] = ['all_rights_reserved', 'cc_by_4', 'cc_by_nc_4']

/** Creative Commons' own deed for each licence it publishes. */
const DEEDS: Record<PublicationLicence, string | null> = {
  all_rights_reserved: null,
  cc_by_4: 'https://creativecommons.org/licenses/by/4.0/',
  cc_by_nc_4: 'https://creativecommons.org/licenses/by-nc/4.0/',
}

export function licenceLabel({ licence }: { licence: PublicationLicence }) {
  return LICENCE_COPY.options[licence].label
}

/** The licence's official deed, or null for all rights reserved (there is none). */
export function licenceDeed({ licence }: { licence: PublicationLicence }) {
  return DEEDS[licence]
}

/**
 * A CC licence grants adaptation (BY-NC too, for non-commercial use), so it
 * always allows remixing; the server applies the same rule.
 */
export function licenceAllowsRemix({ licence }: { licence: PublicationLicence }) {
  return licence !== 'all_rights_reserved'
}

/** How freely each licence lets a design be shared; `flp_licence_rank` in SQL. */
const RANK: Record<PublicationLicence, number> = { all_rights_reserved: 0, cc_by_nc_4: 1, cc_by_4: 2 }

/**
 * Whether `licence` is within a remix's `cap` (its source's licence): CC BY
 * allows all three, CC BY-NC allows itself and all rights reserved, all
 * rights reserved only itself. No cap (not a remix) allows every licence.
 */
export function licenceWithin({ licence, cap }: { licence: PublicationLicence; cap: PublicationLicence | null }) {
  return cap === null || RANK[licence] <= RANK[cap]
}

/**
 * The share page's credit under the design: "By Ana · CC BY 4.0". Without a
 * public name there is nobody to name, so only the licence.
 */
export function creditLine({ creator, licence }: { creator: string | null | undefined; licence: PublicationLicence | undefined }) {
  const shown = licence ?? 'all_rights_reserved'
  const name = creator?.trim() || null
  return {
    by: name ? `By ${name}` : null,
    label: licenceLabel({ licence: shown }),
    deed: licenceDeed({ licence: shown }),
    text: `${name ? `By ${name} · ` : ''}${licenceLabel({ licence: shown })}`,
  }
}

/** What a download says about who made it and what it allows. */
export type ExportCredit = {
  /** "© 2026 Ana, CC BY 4.0", as GLB `asset.copyright`, the DXF and the SVG carry it. */
  copyright: string
  /** The public name it was published under; null when unpublished or published without one. */
  creator: string | null
  licence: PublicationLicence
  licenceUrl?: string
  /** The share page, only while it is public: a link-only link is for the people it was sent to. */
  source?: string
}

/**
 * The credit for a download of the open design. Only a live publication
 * names anyone, and only by the public name its designer chose: an
 * unpublished design is "the designer", all rights reserved. Nothing is
 * invented, and no account name or email is read.
 */
export function exportCredit({
  publication,
  year,
  origin,
}: {
  publication: { slug: string; status: string; displayName: string | null; licence?: PublicationLicence } | null
  year: number
  origin: string
}): ExportCredit {
  const live = publication && isLivePublication({ status: publication.status }) ? publication : null
  const licence = live?.licence ?? 'all_rights_reserved'
  const creator = live?.displayName?.trim() || null
  // Mid-sentence, all rights reserved reads in lower case; a CC name keeps its capitals.
  const terms = licence === 'all_rights_reserved' ? 'all rights reserved' : licenceLabel({ licence })
  const deed = licenceDeed({ licence })

  return {
    copyright: `© ${year} ${creator ?? 'the designer'}, ${terms}`,
    creator,
    licence,
    ...(deed ? { licenceUrl: deed } : {}),
    // A file is passed on; a link-only design's link must not travel with it.
    ...(live?.status === 'published' ? { source: `${origin}/s/${live.slug}` } : {}),
  }
}
