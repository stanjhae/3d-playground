import type { TextAlign } from './canonical-document'

/**
 * Bold, italic, underline and line alignment of a word (client mockups,
 * 11 Dec). Stored only when on (and alignment only when not centred), so a
 * design saved before these existed reads, draws and saves exactly as it did.
 * Which faces can draw bold or italic is `textFaceStyles` in
 * `text-face-catalogue.ts`.
 */
export type TextStyleFlags = {
  bold?: true
  italic?: true
  underline?: true
  align?: 'left' | 'right'
}

/** A change of style: false (or centred) takes a flag off. */
export type TextStylePatch = {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  align?: TextAlign
}

export const TEXT_STYLE_FLAGS = ['bold', 'italic', 'underline'] as const
export type TextStyleFlag = (typeof TEXT_STYLE_FLAGS)[number]

/** The style fields a word carries, copied, for a duplicate or a projection. */
export function textStyleOf(layer: TextStyleFlags): TextStyleFlags {
  return {
    ...(layer.bold ? { bold: true as const } : {}),
    ...(layer.italic ? { italic: true as const } : {}),
    ...(layer.underline ? { underline: true as const } : {}),
    ...(layer.align === 'left' || layer.align === 'right' ? { align: layer.align } : {}),
  }
}

/** Writes a style patch onto a word in place, in the stored form (flags only when on). */
export function applyTextStylePatch({ layer, patch }: { layer: TextStyleFlags; patch: TextStylePatch }) {
  for (const flag of TEXT_STYLE_FLAGS) {
    if (patch[flag] === true) {
      layer[flag] = true
    } else if (patch[flag] === false) {
      delete layer[flag]
    }
  }

  if (patch.align === 'left' || patch.align === 'right') {
    layer.align = patch.align
  } else if (patch.align === 'centre') {
    delete layer.align
  }
}

/** Whether a patch would change the word's style. */
export function textStylePatchChanges({ layer, patch }: { layer: TextStyleFlags; patch: TextStylePatch }) {
  for (const flag of TEXT_STYLE_FLAGS) {
    if (patch[flag] !== undefined && patch[flag] !== Boolean(layer[flag])) {
      return true
    }
  }

  return patch.align !== undefined && patch.align !== (layer.align ?? 'centre')
}

/** The style keys of a patch that are set, for the canonical command's allow-list. */
export const TEXT_STYLE_KEYS = ['bold', 'italic', 'underline', 'align'] as const

/**
 * Lines a word may have (Shift + Enter breaks a line), and letters drawn per
 * line. One line of up to 32 letters is the word as it was always drawn.
 */
export const TEXT_MAX_LINES = 4
export const TEXT_LINE_LETTERS = 32

/** The lines of a word as drawn and measured: at most four, each cut at 32 letters. */
export function textLines(content: string) {
  return content
    .split('\n')
    .slice(0, TEXT_MAX_LINES)
    .map((line) => line.slice(0, TEXT_LINE_LETTERS))
}

/**
 * Typed text tidied for a word: Windows line ends made plain, blank and
 * surplus lines dropped, each line trimmed at its ends. A single line comes
 * back trimmed, as before line breaks.
 */
export function tidyTextContent(value: string) {
  return value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, TEXT_MAX_LINES)
    .join('\n')
}

/** A word's text on one line, for names, announcements and labels. */
export function oneLineText(content: string) {
  return content.split('\n').join(' / ')
}

/** Line height of a word with more than one line, in ems. */
export const TEXT_LINE_HEIGHT = 1.15

/** How far below a line's middle its underline runs, in ems: just under the letters. */
export const TEXT_UNDERLINE_OFFSET = 0.4
