type Point = { x: number; y: number }

/**
 * Where an item's corners and centre fall on screen, whether or not the
 * cloth there can be seen: a handle is drawn only where it can, but the
 * point a drag measures from may be round the side or behind an arm.
 */
export type ResizeAnchors = {
  /** Top-left, top-right, bottom-right, bottom-left; null where the point is off the cloth or off screen. */
  corners: readonly (Point | null)[]
  /** Null when the item's centre is off the cloth. */
  centre: Point | null
}

/**
 * The fixed point of a corner drag on the 3D garment (`CornerHandles`): the
 * centre, or the corner across from the one held. Taken from where the
 * points project, not from whether they show: a pocket near the side seam in
 * the 3/4 view has its far corner round the side, and its near handle must
 * still resize (review of #556). When the point asked for is off the cloth,
 * the nearest stand-in: the centre for a corner, the corners' middle for the
 * centre. Null only when nothing of the item projects, and then its handles
 * are not drawn.
 */
export function resizePivot({ pivot, corner, anchors }: { pivot: 'centre' | 'opposite'; corner: number; anchors: ResizeAnchors }): Point | null {
  const middle = () => {
    const known = anchors.corners.filter((point): point is Point => point !== null)

    if (known.length < 2) {
      return null
    }

    return { x: known.reduce((sum, point) => sum + point.x, 0) / known.length, y: known.reduce((sum, point) => sum + point.y, 0) / known.length }
  }

  if (pivot === 'opposite') {
    return anchors.corners[(corner + 2) % 4] ?? anchors.centre ?? middle()
  }

  return anchors.centre ?? middle()
}
