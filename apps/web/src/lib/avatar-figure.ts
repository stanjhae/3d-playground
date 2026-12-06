import type { AvatarPreset } from './avatars'

/**
 * The small figure on each avatar tile (visual audit, 6 Dec: every tile had
 * the same silhouette). Drawn from the preset's own numbers, so a tall
 * figure stands taller, a broad one is wider at the shoulder and a soft one
 * at the hip; a woman's figure has long hair, the house figure none. A
 * picture of the preset only: the mannequin itself is `avatar-geometry`.
 *
 * In a 40 × 64 box, feet on the floor at y 62.
 */
export const FIGURE_BOX = { width: 40, height: 64 } as const

const FLOOR = 62
const TALLEST_CM = 190

export type AvatarFigure = {
  head: { cx: number; cy: number; r: number }
  /** Long hair behind the head, for a woman's figure. */
  hair: string | null
  body: string
}

const round = (value: number) => Math.round(value * 10) / 10

export function avatarFigure({
  avatar,
}: {
  avatar: Pick<AvatarPreset, 'build' | 'heightCm' | 'chestCm' | 'waistCm' | 'hipCm'>
}): AvatarFigure {
  const tall = 60 * Math.min(1, avatar.heightCm / TALLEST_CM)
  const top = FLOOR - tall
  // Six and a half heads tall: an icon's proportions, so the head reads at 48 px.
  const unit = tall / 6.5
  const female = avatar.build === 'female'
  const cx = FIGURE_BOX.width / 2

  const r = unit * 0.46
  const cy = top + r
  const neckY = top + unit * 1.05
  const shoulderY = top + unit * 1.35
  const waistY = top + unit * 2.75
  const hipY = top + unit * 3.35
  const crotchY = top + unit * 3.75
  // Half-widths, from the preset's measurements: broad shoulders, a soft hip.
  const shoulder = avatar.chestCm * (female ? 0.1 : 0.12)
  const waist = avatar.waistCm * (female ? 0.075 : 0.085)
  const hip = avatar.hipCm * (female ? 0.1 : 0.088)
  const neck = r * 0.45
  const ankle = 2.4
  const gap = 0.8

  const side = (sign: 1 | -1) => (x: number) => round(cx + sign * x)
  const left = side(-1)
  const right = side(1)

  const body = [
    `M${left(neck)} ${round(neckY)}`,
    `Q${left(shoulder * 0.7)} ${round(shoulderY - unit * 0.12)} ${left(shoulder)} ${round(shoulderY + unit * 0.2)}`,
    `Q${left(shoulder * 0.98)} ${round(waistY - unit * 0.7)} ${left(waist)} ${round(waistY)}`,
    `Q${left(hip)} ${round(hipY - unit * 0.25)} ${left(hip)} ${round(hipY)}`,
    `L${left(ankle + gap)} ${FLOOR}`,
    `L${left(gap)} ${FLOOR}`,
    `L${round(cx)} ${round(crotchY)}`,
    `L${right(gap)} ${FLOOR}`,
    `L${right(ankle + gap)} ${FLOOR}`,
    `L${right(hip)} ${round(hipY)}`,
    `Q${right(hip)} ${round(hipY - unit * 0.25)} ${right(waist)} ${round(waistY)}`,
    `Q${right(shoulder * 0.98)} ${round(waistY - unit * 0.7)} ${right(shoulder)} ${round(shoulderY + unit * 0.2)}`,
    `Q${right(shoulder * 0.7)} ${round(shoulderY - unit * 0.12)} ${right(neck)} ${round(neckY)}`,
    'Z',
  ].join(' ')

  // Long hair: round over the head, falling straight to the shoulders.
  const hairHalf = r * 1.3
  const hairEnd = shoulderY + unit * 0.55
  const hair = female
    ? `M${left(hairHalf)} ${round(cy)} A${round(hairHalf)} ${round(hairHalf)} 0 0 1 ${right(hairHalf)} ${round(cy)} L${right(hairHalf * 1.05)} ${round(hairEnd)} L${left(hairHalf * 1.05)} ${round(hairEnd)} Z`
    : null

  return { head: { cx, cy: round(cy), r: round(r) }, hair, body }
}
