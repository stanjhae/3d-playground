/** Types for build-fabric-maps.mjs, which src/lib/fabrics.test.ts reads. */
type Shade = (point: { x: number; y: number }) => number

export type FabricMap = {
  id: string
  shade: Shade
  rough: Shade
  height?: Shade
  normal?: number
  tint: [number, number, number]
}

export const FABRIC_MAPS: FabricMap[]
export function renderColor(map: FabricMap): Uint8Array
export function renderRough(map: FabricMap): Uint8Array
export function renderNormal(map: FabricMap): Uint8Array
