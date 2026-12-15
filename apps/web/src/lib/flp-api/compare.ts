import { isRanked } from '../ranking-rule.ts'

/** Prior wins and losses so a single pick cannot outrank a long record. */
export const COMPARISON_PRIOR = 2

/**
 * Confidence-adjusted win rate. With no picks, every design scores the
 * same, and the vote count decides the order.
 */
export function comparisonScore({
  wins,
  losses,
  prior = COMPARISON_PRIOR,
}: {
  wins: number
  losses: number
  prior?: number
}) {
  return (wins + prior) / (wins + losses + prior * 2)
}

/**
 * The family a garment is compared within when no other design shares its
 * garment: the studio picker's categories (`garmentCategory` in
 * landing-demo.ts, which compare.test.ts checks this against). Written out
 * here because the server reads it, and landing-demo.ts is browser code.
 */
const GARMENT_FAMILY: Record<string, string> = {
  tee: 'tops',
  crop: 'tops',
  vest: 'tops',
  hoodie: 'tops',
  dress: 'dresses',
  slip: 'dresses',
  overall: 'dresses',
  gown: 'dresses',
  trousers: 'bottoms',
  tailored: 'suits',
  suit: 'suits',
  mixed: 'suits',
  coat: 'outerwear',
  bomber: 'outerwear',
  trucker: 'outerwear',
  field: 'outerwear',
  jacket: 'outerwear',
}

export function garmentFamily({ garmentId }: { garmentId: string }) {
  return GARMENT_FAMILY[garmentId] ?? 'tops'
}

/**
 * Designs paired for This or that, in the order given (expert review, 10
 * Dec: a tee against a gown says nothing about the tee). Each design pairs
 * with the next one on the same garment; what's left pairs within its
 * family (a dress with a gown); only when no two designs share even a
 * family does it fall back to any two, so a board of few designs still
 * shows a pair. Each design is in one pair at most.
 */
export function matchedPairs<T extends { slug: string; garmentId: string }>({ designs }: { designs: readonly T[] }): [T, T][] {
  const unique = designs.filter((design, index) => designs.findIndex((other) => other.slug === design.slug) === index)
  const paired = new Set<string>()
  const pairs: [T, T][] = []

  function pairBy(key: (design: T) => string) {
    unique.forEach((design, index) => {
      if (paired.has(design.slug)) return
      const partner = unique.slice(index + 1).find((other) => !paired.has(other.slug) && key(other) === key(design))
      if (!partner) return
      paired.add(design.slug)
      paired.add(partner.slug)
      pairs.push([design, partner])
    })
  }

  pairBy((design) => design.garmentId)
  pairBy((design) => garmentFamily({ garmentId: design.garmentId }))

  if (pairs.length === 0) {
    pairBy(() => '')
  }

  return pairs
}

/**
 * Two designs to show next: the least shown (then newest) design with a
 * partner on its garment, else in its family, else any two (`matchedPairs`).
 */
export function pickComparison({
  designs,
}: {
  designs: readonly { slug: string; impressions: number; publishedAt: string; garmentId?: string }[]
}): [string, string] | null {
  const ordered = [...designs]
    .sort(
      (left, right) =>
        left.impressions - right.impressions || right.publishedAt.localeCompare(left.publishedAt) || left.slug.localeCompare(right.slug),
    )
    .map((design) => ({ slug: design.slug, garmentId: design.garmentId ?? 'tee' }))
  const [pair] = matchedPairs({ designs: ordered })

  return pair ? [pair[0].slug, pair[1].slug] : null
}

/** A design's counted head-to-head record in the board's window. */
export type MatchupRecord = { won: number; lost: number }

/**
 * Ranking as a viewer reads it (beginner audit, 10 Dec): a design with no
 * counted vote and no counted matchup is left off, and the rest are
 * numbered among themselves, in the server's order, by the server's rule
 * (`flp_board_ranked`: head-to-head score, then votes; equal on both is a
 * tie). Without records (an older server) the board shows as it came.
 */
export function rankActive<T extends { votes: number; rank: number; tied: boolean; picks?: MatchupRecord }>({
  designs,
}: {
  designs: readonly T[]
}): { ranked: T[]; unranked: T[] } {
  if (designs.some((design) => !design.picks)) {
    return { ranked: [...designs], unranked: [] }
  }

  const active = designs.filter((design) => isRanked(design))
  const score = (design: T) => comparisonScore({ wins: design.picks!.won, losses: design.picks!.lost })
  const ahead = (other: T, design: T) =>
    score(other) > score(design) || (score(other) === score(design) && other.votes > design.votes)
  const level = (other: T, design: T) => other !== design && score(other) === score(design) && other.votes === design.votes

  return {
    ranked: active.map((design) => ({
      ...design,
      rank: 1 + active.filter((other) => ahead(other, design)).length,
      tied: active.some((other) => level(other, design)),
    })),
    unranked: designs.filter((design) => !active.includes(design)),
  }
}

/** What a ranking card's place rests on, after its votes: "won 3 of 4 matchups". */
export function matchupLabel({ picks }: { picks?: MatchupRecord }) {
  const played = picks ? picks.won + picks.lost : 0
  return picks && played > 0 ? `won ${picks.won} of ${played} ${played === 1 ? 'matchup' : 'matchups'}` : null
}

/** A shared rank, as "=3". */
export function tieLabel({ rank }: { rank: number }) {
  return `=${rank}`
}

export function orderedPair({ left, right }: { left: string; right: string }): { slugLow: string; slugHigh: string } | null {
  if (left === right) {
    return null
  }

  return left < right ? { slugLow: left, slugHigh: right } : { slugLow: right, slugHigh: left }
}
