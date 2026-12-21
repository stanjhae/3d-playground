/**
 * How a worn garment fits, in three plain words, measured from what is on
 * the stage: the room between the cloth and the figure's skin
 * (`skinDistance`), not a size chart and not how far the cloth is
 * stretched. For someone buying or drawing clothes, not a pattern maker.
 *
 * Cloth always touches somewhere (it hangs from the shoulders, and a loose
 * back still rests on the shoulder blades), so a point's own gap says
 * little. Each height is read all the way round: the mean gap there, as
 * the extra girth it makes (2π × the gap), is that height's ease.
 */

export type FitLevel = 'tight' | 'comfortable' | 'loose'
export const WORN_ZONES = ['chest', 'waist', 'hips', 'legs', 'sleeves'] as const
export type WornZone = (typeof WORN_ZONES)[number]

/** Under this much room round the body, centimetres, it is tight; from `LOOSE_FROM`, loose. */
export const COMFORTABLE_FROM = 4
export const LOOSE_FROM = 14

export function fitLevel({ ease }: { ease: number }): FitLevel {
  return ease < COMFORTABLE_FROM ? 'tight' : ease < LOOSE_FROM ? 'comfortable' : 'loose'
}

/** One piece of worn cloth, flat xyz in the room's metres. `sleeve` cloth is read round the arm. */
export type WornPart = {
  positions: ArrayLike<number>
  sleeve: ArrayLike<number | boolean> | boolean
  /** How much further in each point would be at the garment's real size (`roomLacking`), metres: less room than it shows. */
  short?: ArrayLike<number> | null
}

/** Heights on the base body, metres, between which each zone is read. */
const ZONE_SPANS: Readonly<Record<Exclude<WornZone, 'sleeves'>, readonly [number, number]>> = {
  chest: [1.16, 1.34],
  waist: [1.0, 1.1],
  hips: [0.84, 0.96],
  legs: [0.3, 0.78],
}
/** Cloth above the armpits hangs from the shoulders: it takes the reading just under them. */
const ARMPIT = 1.34
/** The height of one reading, metres on the base body. */
const BAND = 0.02
/** A band with cloth in fewer directions than this round the body isn't read: a strap, a hem's dip. */
const DIRECTIONS = 24
const LEAST_DIRECTIONS = 14
/** About how many points of the cloth are measured. */
const SAMPLES = 8000
/** Readings are smoothed this many bands each way, so the map has regions, not stripes. */
const SMOOTH = 3

export type WornFit = {
  /** Only the zones the garment covers, top to bottom, then the sleeves. Ease in centimetres. */
  zones: { zone: WornZone; ease: number; level: FitLevel }[]
  /** Ease at each vertex of each part, centimetres. */
  ease: Float32Array[]
}

const easeOf = (gap: number) => gap * 2 * Math.PI * 100

/**
 * Reads the fit of `parts` on a body. `distance` is metres from its skin
 * (`skinDistance`), `up` its height against the base body's.
 */
export function measureWornFit({
  parts,
  distance,
  up,
}: {
  parts: readonly WornPart[]
  distance: (x: number, y: number, z: number) => number
  up: number
}): WornFit {
  /** Per band: the gaps found in each direction round the body, as sums and counts. */
  const bands = new Map<number, { sum: Float64Array; count: Float64Array }>()
  const sleeves = { left: { sum: 0, count: 0 }, right: { sum: 0, count: 0 } }
  const isSleeve = (part: WornPart, v: number) => (typeof part.sleeve === 'boolean' ? part.sleeve : Boolean(part.sleeve[v]))

  // A dense model is sampled: some thousands of points say as much as a hundred thousand, and each asks for the nearest skin.
  const every = Math.max(1, Math.floor(parts.reduce((sum, part) => sum + part.positions.length / 3, 0) / SAMPLES))

  for (const part of parts) {
    for (let v = 0; v * 3 < part.positions.length; v += every) {
      const [x, y, z] = [part.positions[v * 3]!, part.positions[v * 3 + 1]!, part.positions[v * 3 + 2]!]
      const gap = Math.max(0, distance(x, y, z)) - (part.short?.[v] ?? 0)

      if (isSleeve(part, v)) {
        const side = x < 0 ? sleeves.left : sleeves.right
        side.sum += gap
        side.count += 1
        continue
      }

      const at = Math.floor(y / up / BAND)
      let band = bands.get(at)

      if (!band) {
        band = { sum: new Float64Array(DIRECTIONS), count: new Float64Array(DIRECTIONS) }
        bands.set(at, band)
      }

      const direction = Math.min(DIRECTIONS - 1, Math.floor(((Math.atan2(z, x) + Math.PI) / (2 * Math.PI)) * DIRECTIONS))
      band.sum[direction] = band.sum[direction]! + gap
      band.count[direction] = band.count[direction]! + 1
    }
  }

  // Each direction counts once, so closely woven cloth doesn't outvote the rest.
  const read = new Map<number, number>()

  for (const [at, { sum, count }] of bands) {
    let total = 0
    let seen = 0

    for (let d = 0; d < DIRECTIONS; d += 1) {
      if (count[d]!) {
        total += sum[d]! / count[d]!
        seen += 1
      }
    }

    if (seen >= LEAST_DIRECTIONS) {
      read.set(at, easeOf(total / seen))
    }
  }

  const heights = [...read.keys()].sort((a, b) => a - b)
  const smooth = new Map(
    heights.map((at) => {
      let total = 0
      let weight = 0

      for (let step = -SMOOTH; step <= SMOOTH; step += 1) {
        const ease = read.get(at + step)

        if (ease !== undefined) {
          const w = SMOOTH + 1 - Math.abs(step)
          total += ease * w
          weight += w
        }
      }

      return [at, total / weight] as const
    }),
  )

  const zones: WornFit['zones'] = []

  for (const zone of ['chest', 'waist', 'hips', 'legs'] as const) {
    const [from, to] = ZONE_SPANS[zone]
    const inside = heights.filter((at) => (at + 0.5) * BAND >= from && (at + 0.5) * BAND <= to)

    // At least half of the zone is covered: a crop top's hem isn't a waist.
    if (inside.length * BAND >= (to - from) / 2) {
      const ease = inside.reduce((sum, at) => sum + smooth.get(at)!, 0) / inside.length
      zones.push({ zone, ease: Math.round(ease * 10) / 10, level: fitLevel({ ease }) })
    }
  }

  const sleeveEase = (side: { sum: number; count: number }) => (side.count ? easeOf(side.sum / side.count) : 0)
  const [left, right] = [sleeveEase(sleeves.left), sleeveEase(sleeves.right)]
  const cloth = sleeves.left.count + sleeves.right.count
  /** Both arms alike: a pose hangs one sleeve a little closer, and the pair is one answer. */
  const sleeve = cloth ? (left * sleeves.left.count + right * sleeves.right.count) / cloth : 0

  if (cloth) {
    zones.push({ zone: 'sleeves', ease: Math.round(sleeve * 10) / 10, level: fitLevel({ ease: sleeve }) })
  }

  // The map says what the words say: each zone its own reading, running into the next one's between them.
  const marks = zones
    .filter((entry) => entry.zone !== 'sleeves')
    .map(({ zone, ease }) => {
      const [from, to] = ZONE_SPANS[zone as keyof typeof ZONE_SPANS]
      return { from, to, ease }
    })

  /** The ease at a height: its zone's, or where no zone is covered (a strap, a short top) the nearest reading. */
  const easeAt = (y: number) => {
    const height = y / up

    if (marks.length) {
      const above = marks.findLast((mark) => mark.from > height)
      const at = marks.find((mark) => mark.from <= height)

      if (!at) return marks.at(-1)!.ease
      if (!above || height <= at.to) return at.ease
      return at.ease + ((above.ease - at.ease) * (height - at.to)) / (above.from - at.to)
    }

    const wanted = Math.floor(Math.min(y / up, ARMPIT) / BAND)
    let best: number | undefined
    let off = Infinity

    for (const at of heights) {
      const d = Math.abs(at - wanted)

      if (d < off) {
        off = d
        best = smooth.get(at)
      }
    }

    return best ?? 0
  }

  return {
    zones,
    ease: parts.map((part) => {
      const out = new Float32Array(part.positions.length / 3)

      for (let v = 0; v < out.length; v += 1) {
        out[v] = isSleeve(part, v) ? sleeve : easeAt(part.positions[v * 3 + 1]!)
      }

      return out
    }),
  }
}

const LEVEL_WORDS: Record<FitLevel, string> = { tight: 'Tight', comfortable: 'Comfortable', loose: 'Loose' }
const ZONE_WORDS: Record<WornZone, string> = { chest: 'the chest', waist: 'the waist', hips: 'the hips', legs: 'the legs', sleeves: 'the sleeves' }

/** The key: the three words, what each means, and its colour (sRGB 0–1). Told apart without red against green. */
export const FIT_KEY: readonly { level: FitLevel; label: string; meaning: string; color: readonly [number, number, number] }[] = [
  { level: 'tight', label: LEVEL_WORDS.tight, meaning: 'touches the body', color: [0.84, 0.33, 0.16] },
  { level: 'comfortable', label: LEVEL_WORDS.comfortable, meaning: 'room to move', color: [0.93, 0.83, 0.55] },
  { level: 'loose', label: LEVEL_WORDS.loose, meaning: 'hangs away from the body', color: [0.2, 0.45, 0.72] },
]

export function keyColor({ color: [r, g, b] }: { color: readonly [number, number, number] }) {
  return `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`
}

/** The colours run into each other over this much ease either side of a limit, centimetres: no ragged edge between regions. */
const BLEND = 0.75

/** The map's colour at an ease: a level's own colour, blended only at its limits. sRGB 0–1. */
export function wornFitColor({ ease }: { ease: number }): [number, number, number] {
  const [tight, comfortable, loose] = FIT_KEY.map((entry) => entry.color) as [FitColor, FitColor, FitColor]
  const mix = (a: FitColor, b: FitColor, t: number) => [0, 1, 2].map((k) => a[k]! + (b[k]! - a[k]!) * Math.max(0, Math.min(1, t))) as [number, number, number]
  const share = (limit: number) => (ease - limit + BLEND) / (2 * BLEND)
  return ease < (COMFORTABLE_FROM + LOOSE_FROM) / 2 ? mix(tight, comfortable, share(COMFORTABLE_FROM)) : mix(comfortable, loose, share(LOOSE_FROM))
}

type FitColor = readonly [number, number, number]

function join(words: readonly string[]) {
  return words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
}

/** From this much room on, centimetres, the sentence says "very loose": two bodies that both wear it loose still differ. */
const VERY_LOOSE_FROM = 25

/** The fit in a sentence: "Comfortable at the chest and the sleeves, loose at the waist." */
export function wornFitSummary({ zones }: Pick<WornFit, 'zones'>) {
  const wordFor = ({ level, ease }: WornFit['zones'][number]) => (level === 'loose' && ease >= VERY_LOOSE_FROM ? 'very loose' : LEVEL_WORDS[level].toLowerCase())
  const words = [...new Set(zones.map(wordFor))]
  const said =
    words.length === 1 && zones.length > 1
      ? `${words[0]} all over.`
      : words.length
        ? `${words.map((word) => `${word} at ${join(zones.filter((entry) => wordFor(entry) === word).map((entry) => ZONE_WORDS[entry.zone]))}`).join(', ')}.`
        : ''
  return said.charAt(0).toUpperCase() + said.slice(1)
}
