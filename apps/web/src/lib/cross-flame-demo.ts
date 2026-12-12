import {
  createEmptyDocument,
  createObjectId,
  type DesignDocument,
} from './design-document'

/**
 * Seed document for the landing hero: a calm white tee with one small mark
 * on the chest and the FLV word at the back of the neck. It was a large
 * cross with flames and FLV over the whole front, which left no room for
 * the visitor's own word or drawing (client feedback round, 11 Dec). The
 * poster (`pnpm poster`) is baked from this; re-bake it when this changes.
 * y runs up the panel (0 at the hem).
 */
export function createCrossFlameDemoDocument(): DesignDocument {
  const document = createEmptyDocument({ garmentId: 'tee' })

  document.layers.push(
    {
      id: createObjectId({ prefix: 'graphic' }),
      kind: 'graphic',
      panel: 'front',
      src: '/graphics/logo-crown.svg',
      x: 0.5,
      y: 0.8,
      scale: 0.12,
      rotation: 0,
      opacity: 1,
      visible: true,
    },
    {
      id: createObjectId({ prefix: 'text' }),
      kind: 'text',
      panel: 'back',
      content: 'FLV',
      face: 'sans',
      color: '#111111',
      x: 0.5,
      y: 0.84,
      scale: 0.06,
      rotation: 0,
      opacity: 1,
      visible: true,
    },
  )

  return document
}
