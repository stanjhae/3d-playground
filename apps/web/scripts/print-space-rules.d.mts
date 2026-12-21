// Types for print-space-rules.mjs, used by its tests (zip jacket, 19 Dec).

type Point3 = readonly [number, number, number]
type Triangle = { uvs: ReadonlyArray<readonly [number, number]>; positions: ReadonlyArray<Point3> }
type Cap = { point: [number, number, number]; u: number; v: number }

export const SLEEVES_FROM_BODY_SINCE: Readonly<Record<string, number>>
export const LEGS_SINCE: Readonly<Record<string, number>>
export function hasLegs(options: { templateId: string; version: number }): boolean
export function sleevesFollowBody(options: { templateId: string; version: number }): boolean
export function capTop(options: { triangles: ReadonlyArray<Triangle>; metresPerUv: number }): Cap
export function fitLine(pairs: ReadonlyArray<readonly [number, number]>): { slope: number; at: (x: number) => number }
export function sleeveFromBody(options: {
  cap: Cap
  metresPerUv: number
  rawAcross: (u: number) => number
  bodyHeightAt: (y: number) => number
  bodyAcrossAt: (point: Point3) => number
}): { offset: number; shift: number }
export function hoodShifts(options: { seams: ReadonlyArray<readonly number[]> }): number[]
