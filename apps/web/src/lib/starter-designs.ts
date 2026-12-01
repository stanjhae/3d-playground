import type { TextFace } from './design-document'

/**
 * Starter layouts (1 Dec): a few common placements a beginner can start
 * from instead of a blank garment, each made of ordinary words and marks
 * that stay fully editable. Positions are panel shares (x left to right,
 * y bottom to top); `group` keeps a logo and its words together.
 */

export type StarterItem =
  | {
      kind: 'text'
      panel: string
      content: string
      face: TextFace
      x: number
      y: number
      scale: number
      curve?: number
      /** Items with the same number become one group. */
      group?: number
    }
  | {
      kind: 'graphic'
      panel: string
      /** An id from the graphics library (`/graphics/<id>.svg`). */
      graphic: string
      x: number
      y: number
      /** Its size before the side's own shape is taken into account. */
      scale: number
      group?: number
    }

export type StarterDesign = {
  id: string
  name: string
  /** One line saying where things go. */
  description: string
  items: readonly StarterItem[]
}

export const STARTER_DESIGNS: readonly StarterDesign[] = [
  {
    id: 'chest-logo',
    name: 'Chest logo',
    description: 'A small crest and name over the heart',
    items: [
      { kind: 'graphic', panel: 'front', graphic: 'mark-crest-star', x: 0.66, y: 0.74, scale: 0.2, group: 1 },
      { kind: 'text', panel: 'front', content: 'NORD', face: 'sans', x: 0.66, y: 0.62, scale: 0.05, group: 1 },
    ],
  },
  {
    id: 'statement',
    name: 'Statement',
    description: 'One big word across the front',
    items: [{ kind: 'text', panel: 'front', content: 'BOLD', face: 'condensed', x: 0.5, y: 0.55, scale: 0.2 }],
  },
  {
    id: 'back-arch',
    name: 'Back arch',
    description: 'An arched name and stars across the back',
    items: [
      { kind: 'text', panel: 'back', content: 'ATELIER', face: 'display', x: 0.5, y: 0.74, scale: 0.09, curve: 0.3, group: 1 },
      { kind: 'graphic', panel: 'back', graphic: 'mark-stars-arc', x: 0.5, y: 0.6, scale: 0.16, group: 1 },
      { kind: 'text', panel: 'front', content: 'ATELIER', face: 'display', x: 0.66, y: 0.7, scale: 0.05 },
    ],
  },
  {
    id: 'club-crest',
    name: 'Club crest',
    description: 'A shield centre front with a year below',
    items: [
      { kind: 'graphic', panel: 'front', graphic: 'mark-shield-classic', x: 0.5, y: 0.62, scale: 0.24, group: 1 },
      { kind: 'text', panel: 'front', content: 'EST. 2026', face: 'sans', x: 0.5, y: 0.36, scale: 0.06, group: 1 },
    ],
  },
  {
    id: 'sleeve-detail',
    name: 'Sleeve detail',
    description: 'A word on the sleeve and a script on the chest',
    items: [
      { kind: 'text', panel: 'front', content: 'Leader', face: 'script', x: 0.5, y: 0.7, scale: 0.06 },
      { kind: 'text', panel: 'left', content: 'FLV', face: 'condensed', x: 0.5, y: 0.62, scale: 0.08 },
    ],
  },
  {
    id: 'minimal',
    name: 'Minimal',
    description: 'One quiet word on the chest',
    items: [{ kind: 'text', panel: 'front', content: 'bonjour', face: 'mono', x: 0.5, y: 0.7, scale: 0.05 }],
  },
]

/** The starters a garment can take: every side they use must be one of its own. */
export function startersFor({ panels }: { panels: readonly string[] }) {
  return STARTER_DESIGNS.filter((starter) => starter.items.every((item) => panels.includes(item.panel)))
}
