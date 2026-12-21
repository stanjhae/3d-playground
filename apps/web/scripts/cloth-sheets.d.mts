import type { Primitive } from '@gltf-transform/core'

/** One sheet of a piece of cloth: its triangles, and their total area (m²). */
export type ClothSheet = {
  area: number
  triangles: Array<{ triangle: number; corners: number[][]; mid: number[]; normal: number[]; area: number }>
}
type Cloth = { name: string; primitive: Primitive; world: ArrayLike<number>; pieces: ArrayLike<number>; keep?: ((piece: number) => boolean) | null }

export function sheetsOf(options: Cloth): Map<number, ClothSheet[]>
export function outerSheets(options: Cloth & { outward: (point: number[]) => number[]; turned?: boolean }): Uint8Array
export function isOpen(sheet: Pick<ClothSheet, 'triangles'>): boolean
export function facingOut(options: Omit<Cloth, 'name'> & { outward: (point: number[]) => number[]; reach?: number }): Uint8Array
