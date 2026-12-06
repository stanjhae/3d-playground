import type { DesignDocument, PanelId } from './design-document.ts'
import { HOUSE_COPY } from './house-copy.ts'

/**
 * The 3D view in words, for people who can't see the canvas. Sleeves use
 * the wearer's side, as the studio's labels do: panel `left` is the
 * wearer's right (see `garments.ts`).
 */

const SIDES: { panel: PanelId; label: string }[] = [
  { panel: 'front', label: HOUSE_COPY.front },
  { panel: 'back', label: HOUSE_COPY.back },
  { panel: 'left', label: HOUSE_COPY.wearerRight },
  { panel: 'right', label: HOUSE_COPY.wearerLeft },
]

const MAX_QUOTE = 40

function counted({ count, one, many }: { count: number; one: string; many: string }) {
  return count === 0 ? [] : [`${count} ${count === 1 ? one : many}`]
}

function quoted({ content }: { content: string }) {
  const text = content.trim()
  return `“${text.length > MAX_QUOTE ? `${text.slice(0, MAX_QUOTE)}…` : text}”`
}

/** What is on one side, in words: “KEYS”, 2 images, 1 drawing. Empty if nothing is. */
export function sideParts({ document, panel }: { document: DesignDocument; panel: PanelId }) {
  const visible = document.layers.filter((layer) => layer.visible)
  const words = visible.flatMap((layer) => (layer.kind === 'text' && layer.panel === panel ? [quoted({ content: layer.content })] : []))
  const images = visible.filter((layer) => layer.kind === 'graphic' && layer.panel === panel).length
  const drawings = visible.filter(
    (layer) => layer.kind === 'paint' && layer.strokes.some((stroke) => stroke.panel === panel && stroke.tool !== 'eraser'),
  ).length
  return [
    ...words,
    ...counted({ count: images, one: 'image', many: 'images' }),
    ...counted({ count: drawings, one: 'drawing', many: 'drawings' }),
  ]
}

/**
 * The text alternative of one flat side (the 2D panel canvas): what is on
 * it, so a screen reader hears the side's contents, not just its name.
 */
export function describeSide({ document, panel, label }: { document: DesignDocument; panel: PanelId; label: string }) {
  const parts = sideParts({ document, panel })
  return parts.length > 0 ? `On the ${label.toLowerCase()}: ${parts.join(', ')}.` : `Nothing on the ${label.toLowerCase()} yet.`
}

export function describeDesign({ document }: { document: DesignDocument }) {
  const visible = document.layers.filter((layer) => layer.visible)
  const sides = SIDES.flatMap(({ panel, label }) => {
    const parts = sideParts({ document, panel })
    return parts.length > 0 ? [`${label}: ${parts.join(', ')}.`] : []
  })
  const cloth = visible.some((layer) => layer.kind === 'pattern' || layer.kind === 'fill') ? ' Patterned cloth.' : ''

  return `3D preview of your design.${cloth} ${sides.length > 0 ? sides.join(' ') : 'No artwork on it yet.'}`
}

/** Which way the 3D camera faces the garment, by the studio's camera presets. */
export type SceneView = 'front' | 'threeQuarter' | 'back' | 'left' | 'right' | 'orbit'

const VIEW_WORDS: Record<SceneView, string> = {
  front: 'seen from the front',
  threeQuarter: 'seen from three-quarters',
  back: 'seen from the back',
  // Render `left` is the wearer's right (see `garments.ts`).
  left: `turned to the ${HOUSE_COPY.wearerRight.toLowerCase()}`,
  right: `turned to the ${HOUSE_COPY.wearerLeft.toLowerCase()}`,
  orbit: 'free to turn',
}

/**
 * The 3D stage's accessible name: the garment, its colour and which side
 * faces the viewer, as in “3D preview: off-white tee, seen from the
 * front”: the garment's label in lower case, as it reads in a sentence. The description (`describeDesign`) then lists what is on it.
 */
export function sceneName({ garment, colour, view }: { garment: string; colour: string | null; view: SceneView }) {
  return `3D preview: ${colour ? `${colour} ` : ''}${garment.toLowerCase()}, ${VIEW_WORDS[view]}`
}
