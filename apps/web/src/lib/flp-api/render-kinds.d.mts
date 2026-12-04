export const PUBLIC_RENDER_KINDS: readonly ['view_front', 'view_three_quarter', 'view_back', 'view_left', 'view_right']
export const BASE_PUBLIC_RENDER_KINDS: readonly ['view_front', 'view_three_quarter', 'view_back']
export const LOOK_RENDER_KINDS: readonly ['look_front', 'look_back']
export const COLOURWAY_RENDER_KINDS: readonly ['colourway_2', 'colourway_3', 'colourway_4']
export const COLOURWAY_BACK_RENDER_KINDS: readonly ['colourway_2_back', 'colourway_3_back', 'colourway_4_back']
export const EXTRA_RENDER_KINDS: readonly [
  'look_front',
  'look_back',
  'colourway_2',
  'colourway_3',
  'colourway_4',
  'colourway_2_back',
  'colourway_3_back',
  'colourway_4_back',
]
export function colourwayRenderKind(index: number): (typeof COLOURWAY_RENDER_KINDS)[number] | null
export function colourwayBackRenderKind(index: number): (typeof COLOURWAY_BACK_RENDER_KINDS)[number] | null
