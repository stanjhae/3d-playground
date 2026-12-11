import type { Sketch } from './sketch.ts'

/**
 * Starter sketches: each the right half of a garment on the figure, drawn
 * the way a person would (neckline, shoulder, armhole or sleeve, side,
 * hem; for trousers, the side, hem and inside leg up to the crotch). They show what a sketch looks like and drape cleanly
 * (`sketch-drape.test.ts` drapes every one).
 */
export type SketchExample = { id: string; label: string; sketch: Sketch }

export const SKETCH_EXAMPLES: readonly SketchExample[] = [
  {
    id: 'boxy-tee',
    label: 'Boxy tee',
    sketch: {
      v: 1,
      mirror: true,
      points: [
        { x: 0, y: 1392, smooth: true },
        { x: 52, y: 1428, smooth: true },
        { x: 86, y: 1480 },
        { x: 232, y: 1418 },
        { x: 336, y: 1240 },
        { x: 262, y: 1172 },
        { x: 240, y: 1212 },
        { x: 246, y: 1000, smooth: true },
        { x: 252, y: 790 },
        { x: 0, y: 790 },
      ],
    },
  },
  {
    id: 'a-line-dress',
    label: 'A-line dress',
    sketch: {
      v: 1,
      mirror: true,
      points: [
        { x: 0, y: 1360, smooth: true },
        { x: 50, y: 1400, smooth: true },
        { x: 76, y: 1478 },
        { x: 150, y: 1446 },
        { x: 140, y: 1336, smooth: true },
        { x: 212, y: 1236 },
        { x: 182, y: 1040, smooth: true },
        { x: 238, y: 790, smooth: true },
        { x: 322, y: 460 },
        { x: 160, y: 448, smooth: true },
        { x: 0, y: 446 },
      ],
    },
  },
  {
    id: 'sleeveless-top',
    label: 'Sleeveless top',
    sketch: {
      v: 1,
      mirror: true,
      points: [
        { x: 0, y: 1396, smooth: true },
        { x: 56, y: 1426, smooth: true },
        { x: 80, y: 1480 },
        { x: 166, y: 1442 },
        { x: 152, y: 1334, smooth: true },
        { x: 212, y: 1232 },
        { x: 196, y: 1040, smooth: true },
        { x: 216, y: 846 },
        { x: 0, y: 846 },
      ],
    },
  },
  {
    id: 'flared-skirt',
    label: 'Flared skirt',
    sketch: {
      v: 1,
      mirror: true,
      points: [
        { x: 0, y: 1004 },
        { x: 168, y: 1004 },
        { x: 216, y: 878, smooth: true },
        { x: 372, y: 520 },
        { x: 190, y: 506, smooth: true },
        { x: 0, y: 502 },
      ],
    },
  },
  {
    id: 'straight-trousers',
    label: 'Trousers',
    sketch: {
      v: 1,
      mirror: true,
      points: [
        { x: 0, y: 1000 },
        { x: 166, y: 1000 },
        { x: 214, y: 880, smooth: true },
        { x: 196, y: 500, smooth: true },
        { x: 182, y: 100 },
        { x: 46, y: 100 },
        { x: 34, y: 520, smooth: true },
        { x: 0, y: 750 },
      ],
    },
  },
  {
    id: 'shorts',
    label: 'Shorts',
    sketch: {
      v: 1,
      mirror: true,
      points: [
        { x: 0, y: 1000 },
        { x: 168, y: 1000 },
        { x: 214, y: 880, smooth: true },
        { x: 230, y: 610 },
        { x: 70, y: 600 },
        { x: 0, y: 750 },
      ],
    },
  },
]
