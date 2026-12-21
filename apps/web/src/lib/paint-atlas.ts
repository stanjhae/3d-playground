import type { DesignDocument, DesignLayer, PatternId, Stroke } from './design-document'
import { isMotifId, motifInk } from './base-motifs'
import {
  BLEND_DEPTH,
  type GradientBox,
  blendDepth,
  gradientAlong,
  gradientPanelShift,
  gradientShare,
  mixRgb,
  printSpaceGradientBox,
  rgbOf,
} from './base-gradient.ts'
import { imageForKey, layerImageKey } from './svg-recolor'
import { arcGeometry, arcGlyph } from './text-curve'
import { imageBox } from './canonical-document'
import { MAX_ART_MAP_CHARS, isSafeDataImage } from './look-thumbnail'
import {
  DEFAULT_PANEL_UV,
  atlasPixelForUv,
  atlasSourceRect,
  panelPointToUv,
} from './panel-uv'
import { type PanelPrintSpace, type PrintSpaceTable, panelPrintSpace, printSpaceTable } from './print-space'
import { textCanvasFont, textFaceState } from './text-faces'
import { TEXT_SLANT, faceStyle } from './text-face-catalogue'
import { TEXT_LINE_HEIGHT, TEXT_UNDERLINE_OFFSET, textLines } from './text-style'

export const ATLAS_SIZE = 512

export type AtlasBuffer = {
  width: number
  height: number
  pixels: Uint8ClampedArray
  /** Writes outside these pixel bounds (end-exclusive) are dropped. */
  clip?: { x0: number; y0: number; x1: number; y1: number }
  /** The document's panel rectangles; absent means `DEFAULT_PANEL_UV` (the tee). */
  panelUv?: DesignDocument['panelUv']
  /**
   * The model's print space (`print-space.ts`): fills and base patterns are
   * laid out in it, so they match at the seams. Absent: each panel its own.
   */
  printSpace?: PrintSpaceTable
}

function hexToRgb({ color }: { color: string }) {
  const hex = color.replace('#', '')
  const withAlpha = hex.length === 8
  const rgbHex =
    hex.length === 3
      ? hex
          .split('')
          .map((part) => `${part}${part}`)
          .join('')
      : hex.padEnd(withAlpha ? 8 : 6, '0').slice(0, withAlpha ? 8 : 6)
  const value = Number.parseInt(
    withAlpha ? rgbHex.slice(0, 6) : rgbHex.slice(0, 6),
    16,
  )
  const alphaHex = withAlpha ? Number.parseInt(rgbHex.slice(6, 8), 16) : 255

  if (!Number.isFinite(value)) {
    return { r: 26, g: 28, b: 34, a: 255 }
  }

  return {
    r: (value >> 16) & 255,
    g: (value >> 8) & 255,
    b: value & 255,
    a: Number.isFinite(alphaHex) ? alphaHex : 255,
  }
}

function writePixel({
  buffer,
  index,
  r,
  g,
  b,
  a,
  erase = false,
}: {
  buffer: AtlasBuffer
  index: number
  r: number
  g: number
  b: number
  a: number
  erase?: boolean
}) {
  if (index < 0 || index + 3 >= buffer.pixels.length) {
    return
  }

  if (buffer.clip) {
    const pixel = index / 4
    const column = pixel % buffer.width
    const row = Math.floor(pixel / buffer.width)
    const { x0, y0, x1, y1 } = buffer.clip

    if (column < x0 || column >= x1 || row < y0 || row >= y1) {
      return
    }
  }

  if (erase) {
    buffer.pixels[index] = 0
    buffer.pixels[index + 1] = 0
    buffer.pixels[index + 2] = 0
    buffer.pixels[index + 3] = 0
    return
  }

  blendPixel(buffer.pixels, index, r, g, b, a)
}

/** Source-over of one pixel at `index`: the arithmetic `writePixel` has always used. */
function blendPixel(pixels: Uint8ClampedArray, index: number, r: number, g: number, b: number, a: number) {
  const destA = pixels[index + 3] ?? 0
  const srcA = a / 255
  const outA = srcA + (destA / 255) * (1 - srcA)

  if (outA <= 0) {
    pixels[index] = 0
    pixels[index + 1] = 0
    pixels[index + 2] = 0
    pixels[index + 3] = 0
    return
  }

  const destR = pixels[index] ?? 0
  const destG = pixels[index + 1] ?? 0
  const destB = pixels[index + 2] ?? 0

  pixels[index] = Math.round((r * srcA + destR * (destA / 255) * (1 - srcA)) / outA)
  pixels[index + 1] = Math.round((g * srcA + destG * (destA / 255) * (1 - srcA)) / outA)
  pixels[index + 2] = Math.round((b * srcA + destB * (destA / 255) * (1 - srcA)) / outA)
  pixels[index + 3] = Math.round(outA * 255)
}

/**
 * `sampleSource` without its argument object, for the per-pixel loops of
 * `blitBuffer` and `compositeRegion`: the same bounds, clip, opacity, tint
 * and blend, so the pixels are identical (atlas goldens).
 */
function samplePixel(
  dest: AtlasBuffer,
  source: AtlasBuffer,
  column: number,
  row: number,
  srcX: number,
  srcY: number,
  opacity: number,
  tint: { r: number; g: number; b: number } | undefined,
) {
  if (column < 0 || row < 0 || column >= dest.width || row >= dest.height) {
    return
  }

  if (srcX < 0 || srcY < 0 || srcX >= source.width || srcY >= source.height) {
    return
  }

  const srcIndex = (srcY * source.width + srcX) * 4
  const src = source.pixels
  const a = Math.round((src[srcIndex + 3] ?? 0) * opacity)

  if (a === 0) {
    return
  }

  const index = (row * dest.width + column) * 4

  if (index < 0 || index + 3 >= dest.pixels.length) {
    return
  }

  const clip = dest.clip

  if (clip && (column < clip.x0 || column >= clip.x1 || row < clip.y0 || row >= clip.y1)) {
    return
  }

  const sourceR = src[srcIndex] ?? 0
  const sourceG = src[srcIndex + 1] ?? 0
  const sourceB = src[srcIndex + 2] ?? 0

  blendPixel(
    dest.pixels,
    index,
    tint ? Math.round((sourceR * tint.r) / 255) : sourceR,
    tint ? Math.round((sourceG * tint.g) / 255) : sourceG,
    tint ? Math.round((sourceB * tint.b) / 255) : sourceB,
    a,
  )
}

function stampDot({
  buffer,
  u,
  v,
  radius,
  color,
  erase,
  opacity = 1,
}: {
  buffer: AtlasBuffer
  u: number
  v: number
  radius: number
  color: string
  erase: boolean
  opacity?: number
}) {
  const { r, g, b, a } = hexToRgb({ color })
  const center = atlasPixelForUv({
    u,
    v,
    width: buffer.width,
    height: buffer.height,
  })
  const pixelRadius = Math.max(1, Math.round(radius * buffer.width))
  const scaledA = Math.round(a * Math.min(1, Math.max(0, opacity)))

  for (let dy = -pixelRadius; dy <= pixelRadius; dy += 1) {
    for (let dx = -pixelRadius; dx <= pixelRadius; dx += 1) {
      if (dx * dx + dy * dy > pixelRadius * pixelRadius) {
        continue
      }

      const column = center.column + dx
      const row = center.row + dy

      if (
        column < 0 ||
        row < 0 ||
        column >= buffer.width ||
        row >= buffer.height
      ) {
        continue
      }

      writePixel({
        buffer,
        index: (row * buffer.width + column) * 4,
        r,
        g,
        b,
        a: scaledA,
        erase,
      })
    }
  }
}

/** Exported for `stroke-cover.test.ts`, which pins it to plain dot stamping. */
export function drawStroke({
  buffer,
  stroke,
}: {
  buffer: AtlasBuffer
  stroke: Stroke
}) {
  if (stroke.tool === 'fill') {
    const { r, g, b, a } = hexToRgb({ color: stroke.color })
    const rect = atlasSourceRect({
      rects: buffer.panelUv,
      panel: stroke.panel,
      width: buffer.width,
      height: buffer.height,
    })
    const startColumn = Math.max(0, Math.floor(rect.sourceX))
    const startRow = Math.max(0, Math.floor(rect.sourceY))
    const endColumn = Math.min(
      buffer.width,
      Math.ceil(rect.sourceX + rect.sourceWidth),
    )
    const endRow = Math.min(
      buffer.height,
      Math.ceil(rect.sourceY + rect.sourceHeight),
    )

    for (let row = startRow; row < endRow; row += 1) {
      for (let column = startColumn; column < endColumn; column += 1) {
        writePixel({
          buffer,
          index: (row * buffer.width + column) * 4,
          r,
          g,
          b,
          a,
        })
      }
    }

    return
  }

  if (stroke.points.length === 0) {
    return
  }

  const points =
    stroke.points.length === 1
      ? [stroke.points[0], stroke.points[0]]
      : stroke.points
  const dots: { u: number; v: number; radius: number }[] = []

  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1]
    const to = points[index]

    if (!from || !to) {
      continue
    }

    const start = panelPointToUv({
    rects: buffer.panelUv,
      panel: stroke.panel,
      x: from.x,
      y: from.y,
    })
    const end = panelPointToUv({
    rects: buffer.panelUv,
      panel: stroke.panel,
      x: to.x,
      y: to.y,
    })
    const steps = Math.max(
      1,
      Math.ceil(
        Math.hypot(end.u - start.u, end.v - start.v) * buffer.width * 1.4,
      ),
    )
    const pressure = to.p ?? from.p ?? 0.7
    const radius = stroke.width * (0.55 + pressure * 0.7)

    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps
      dots.push({
        u: start.u + (end.u - start.u) * t,
        v: start.v + (end.v - start.v) * t,
        radius,
      })
    }
  }

  coverStroke({ buffer, dots, color: stroke.color, erase: stroke.tool === 'eraser' })
}

/**
 * The dots overlap many times along a stroke. Each covered pixel is found
 * once, row span by row span, then written once:
 * - a translucent brush composites at its alpha exactly once, so a 30%
 *   stroke reads as 30% wherever it lies (#158);
 * - an opaque brush or an eraser sets the pixel outright, which is what
 *   stamping every dot in turn produced, without the overdraw.
 */
function coverStroke({
  buffer,
  dots,
  color,
  erase,
}: {
  buffer: AtlasBuffer
  dots: { u: number; v: number; radius: number }[]
  color: string
  erase: boolean
}) {
  const columns = new Int32Array(dots.length)
  const rows = new Int32Array(dots.length)
  const radii = new Int32Array(dots.length)
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity

  for (let index = 0; index < dots.length; index += 1) {
    const dot = dots[index]!
    const center = atlasPixelForUv({ u: dot.u, v: dot.v, width: buffer.width, height: buffer.height })
    const pixelRadius = Math.max(1, Math.round(dot.radius * buffer.width))
    columns[index] = center.column
    rows[index] = center.row
    radii[index] = pixelRadius
    x0 = Math.min(x0, center.column - pixelRadius)
    y0 = Math.min(y0, center.row - pixelRadius)
    x1 = Math.max(x1, center.column + pixelRadius)
    y1 = Math.max(y1, center.row + pixelRadius)
  }

  // Writes outside the clip are dropped, so nothing outside it is visited.
  const clip = buffer.clip
  x0 = Math.max(0, x0, clip ? clip.x0 : 0)
  y0 = Math.max(0, y0, clip ? clip.y0 : 0)
  x1 = Math.min(buffer.width - 1, x1, clip ? clip.x1 - 1 : Infinity)
  y1 = Math.min(buffer.height - 1, y1, clip ? clip.y1 - 1 : Infinity)

  if (x1 < x0 || y1 < y0) {
    return
  }

  const spanX = x1 - x0 + 1
  const covered = new Uint8Array(spanX * (y1 - y0 + 1))

  for (let index = 0; index < dots.length; index += 1) {
    const column = columns[index]!
    const row = rows[index]!
    const pixelRadius = radii[index]!
    // Consecutive dots often land on the same pixel at the same size.
    if (index > 0 && column === columns[index - 1] && row === rows[index - 1] && pixelRadius === radii[index - 1]) {
      continue
    }

    const squared = pixelRadius * pixelRadius

    for (let dy = Math.max(-pixelRadius, y0 - row); dy <= Math.min(pixelRadius, y1 - row); dy += 1) {
      // The widest dx with dx² + dy² ≤ r², as the disk test had it.
      let half = Math.floor(Math.sqrt(squared - dy * dy))
      while (half * half > squared - dy * dy) half -= 1
      while ((half + 1) * (half + 1) <= squared - dy * dy) half += 1
      const left = Math.max(x0, column - half)
      const right = Math.min(x1, column + half)

      if (left <= right) {
        const start = (row + dy - y0) * spanX
        covered.fill(1, start + left - x0, start + right - x0 + 1)
      }
    }
  }

  const { r, g, b, a } = hexToRgb({ color })
  const pixels = buffer.pixels
  const outright = erase || a >= 255

  for (let y = y0; y <= y1; y += 1) {
    const maskRow = (y - y0) * spanX

    for (let x = x0; x <= x1; x += 1) {
      if (!covered[maskRow + x - x0]) {
        continue
      }

      const index = (y * buffer.width + x) * 4

      if (outright) {
        pixels[index] = erase ? 0 : r
        pixels[index + 1] = erase ? 0 : g
        pixels[index + 2] = erase ? 0 : b
        pixels[index + 3] = erase ? 0 : 255
        continue
      }

      writePixel({ buffer, index, r, g, b, a })
    }
  }
}

function sampleSource({
  dest,
  source,
  column,
  row,
  srcX,
  srcY,
  opacity = 1,
  tint,
}: {
  dest: AtlasBuffer
  source: AtlasBuffer
  column: number
  row: number
  srcX: number
  srcY: number
  opacity?: number
  tint?: { r: number; g: number; b: number }
}) {
  if (column < 0 || row < 0 || column >= dest.width || row >= dest.height) {
    return
  }

  if (srcX < 0 || srcY < 0 || srcX >= source.width || srcY >= source.height) {
    return
  }

  const srcIndex = (srcY * source.width + srcX) * 4
  const a = Math.round((source.pixels[srcIndex + 3] ?? 0) * opacity)

  if (a === 0) {
    return
  }

  const sourceR = source.pixels[srcIndex] ?? 0
  const sourceG = source.pixels[srcIndex + 1] ?? 0
  const sourceB = source.pixels[srcIndex + 2] ?? 0

  writePixel({
    buffer: dest,
    index: (row * dest.width + column) * 4,
    r: tint ? Math.round((sourceR * tint.r) / 255) : sourceR,
    g: tint ? Math.round((sourceG * tint.g) / 255) : sourceG,
    b: tint ? Math.round((sourceB * tint.b) / 255) : sourceB,
    a,
  })
}

function blitBuffer({
  dest,
  source,
  destX,
  destY,
  destWidth,
  destHeight,
  rotation = 0,
  opacity = 1,
  tint,
  stretchY = 1,
  flipX = false,
  flipY = false,
}: {
  dest: AtlasBuffer
  source: AtlasBuffer
  destX: number
  destY: number
  destWidth: number
  /** Before `stretchY`, which applies after the turn, as on the cloth. */
  destHeight: number
  rotation?: number
  opacity?: number
  tint?: { r: number; g: number; b: number }
  stretchY?: number
  /** Mirror the source about its own axes, before the turn. */
  flipX?: boolean
  flipY?: boolean
}) {
  const sourceColumn = (column: number) => (flipX ? source.width - 1 - column : column)
  const sourceRow = (row: number) => (flipY ? source.height - 1 - row : row)
  const width = Math.max(1, Math.round(destWidth))
  const height = Math.max(1, Math.round(destHeight))
  const shownHeight = Math.max(1, Math.round(destHeight * stretchY))
  const clampedOpacity = Math.min(1, Math.max(0, opacity))

  if (rotation === 0) {
    const left = Math.round(destX)
    const top = Math.round(destY)
    const columns = new Int32Array(width)

    for (let x = 0; x < width; x += 1) {
      columns[x] = sourceColumn(Math.min(source.width - 1, Math.floor((x / width) * source.width)))
    }

    // Only rows and columns on the buffer (and in its clip) can be written.
    const clip = dest.clip
    const y0 = Math.max(0, clip ? clip.y0 - top : 0, -top)
    const y1 = Math.min(shownHeight, dest.height - top, clip ? clip.y1 - top : Infinity)
    const x0 = Math.max(0, clip ? clip.x0 - left : 0, -left)
    const x1 = Math.min(width, dest.width - left, clip ? clip.x1 - left : Infinity)

    for (let y = y0; y < y1; y += 1) {
      const srcY = sourceRow(Math.min(source.height - 1, Math.floor((y / shownHeight) * source.height)))

      for (let x = x0; x < x1; x += 1) {
        samplePixel(dest, source, left + x, top + y, columns[x]!, srcY, clampedOpacity, tint)
      }
    }
    return
  }

  const centerX = destX + width / 2
  const centerY = destY + shownHeight / 2
  const pad = Math.ceil((Math.hypot(width, height) / 2) * Math.max(1, stretchY))
  const cos = Math.cos(-rotation)
  const sin = Math.sin(-rotation)

  const clip = dest.clip
  const rowFrom = Math.max(Math.floor(centerY - pad), 0, clip ? clip.y0 : 0)
  const rowTo = Math.min(Math.ceil(centerY + pad), dest.height - 1, clip ? clip.y1 - 1 : Infinity)
  const columnFrom = Math.max(Math.floor(centerX - pad), 0, clip ? clip.x0 : 0)
  const columnTo = Math.min(Math.ceil(centerX + pad), dest.width - 1, clip ? clip.x1 - 1 : Infinity)

  for (let row = rowFrom; row <= rowTo; row += 1) {
    for (let column = columnFrom; column <= columnTo; column += 1) {
      const localX = column - centerX
      const localY = (row - centerY) / stretchY
      const sourceX = localX * cos - localY * sin + width / 2
      const sourceY = localX * sin + localY * cos + height / 2

      if (sourceX < 0 || sourceY < 0 || sourceX >= width || sourceY >= height) {
        continue
      }

      samplePixel(
        dest,
        source,
        column,
        row,
        sourceColumn(Math.min(source.width - 1, Math.floor((sourceX / width) * source.width))),
        sourceRow(Math.min(source.height - 1, Math.floor((sourceY / height) * source.height))),
        clampedOpacity,
        tint,
      )
    }
  }
}

function drawArtLayer({
  buffer,
  image,
}: {
  buffer: AtlasBuffer
  image: AtlasBuffer
}) {
  blitBuffer({
    dest: buffer,
    source: image,
    destX: 0,
    destY: 0,
    destWidth: buffer.width,
    destHeight: buffer.height,
  })
}

/**
 * What a word whose face is still loading draws: the fallback face (the 2D
 * panel, so the word shows at once) or nothing yet (the 3D view, which
 * fills in when the face arrives). See text-faces.ts.
 */
export type PendingText = 'fallback' | 'skip'

function drawTextMark({
  buffer,
  layer,
  pendingText,
}: {
  buffer: AtlasBuffer
  layer: Extract<DesignLayer, { kind: 'text' }>
  pendingText: PendingText
}) {
  if (!layer.content.trim()) {
    return
  }

  const origin = panelPointToUv({
    rects: buffer.panelUv,
    panel: layer.panel,
    x: layer.x,
    y: layer.y,
  })

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = buffer.width
    canvas.height = buffer.height
    const context = canvas.getContext('2d')

    if (context) {
      // At most four lines of 32 letters; one line is the word as it always was.
      const lines = textLines(layer.content)
      const state = textFaceState({ face: layer.face, text: lines.join('\n'), bold: layer.bold, italic: layer.italic })

      if (state === 'loading' && pendingText === 'skip') {
        return
      }

      const px = origin.u * buffer.width
      const py = (1 - origin.v) * buffer.height
      const fontSize = Math.max(14, layer.scale * buffer.width)
      context.font = textCanvasFont({ face: layer.face, size: fontSize, state, bold: layer.bold, italic: layer.italic })
      context.fillStyle = layer.color
      context.globalAlpha = Math.min(1, Math.max(0, layer.opacity ?? 1))
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.save()
      context.translate(px, py)

      if (layer.surface) {
        context.scale(1, layer.surface.stretchY)
      }

      context.rotate(layer.rotation)

      // Stretched along its own y axis (reader R2); a uniform word skips this.
      if (layer.scaleY !== undefined && layer.scaleY !== layer.scale) {
        context.scale(1, layer.scaleY / layer.scale)
      }

      if (layer.flipX || layer.flipY) {
        context.scale(layer.flipX ? -1 : 1, layer.flipY ? -1 : 1)
      }

      // Letter spacing (in ems) and an outline under the fill (1 Dec).
      const tracking = (layer.tracking ?? 0) * fontSize
      // Only a word set letter by letter (spaced or on an arc) is measured
      // glyph by glyph; a plain line is drawn whole, as it always was.
      const lettered = Boolean(layer.curve) || tracking !== 0
      const set = lines.map((line) => {
        const glyphs = Array.from(line)
        const advances = lettered ? glyphs.map((glyph) => context.measureText(glyph).width) : []
        // A plain single line needs no length: it is drawn round its middle.
        const length =
          !lettered && lines.length === 1 && !layer.underline
            ? 0
            : !lettered || tracking === 0
              ? context.measureText(line).width
              : advances.reduce((sum, advance) => sum + advance, 0) + tracking * Math.max(0, glyphs.length - 1)
        return { line, glyphs, advances, length }
      })
      // Lines line up inside the widest (client mockups, 11 Dec); one line is its own width.
      const widest = Math.max(...set.map((entry) => entry.length))
      const lineHeight = TEXT_LINE_HEIGHT * fontSize
      const placed = set.map((entry, index) => ({
        ...entry,
        x: layer.align === 'left' ? -(widest - entry.length) / 2 : layer.align === 'right' ? (widest - entry.length) / 2 : 0,
        y: (index - (set.length - 1) / 2) * lineHeight,
      }))
      const outline = layer.outline

      if (outline) {
        context.strokeStyle = outline.color
        context.lineWidth = outline.width * fontSize * 2
        context.lineJoin = 'round'
        context.miterLimit = 2
      }

      // The widest line sets the arc; the others run round the same centre,
      // a line's height further in or out, so the lines never cross.
      const base = layer.curve ? arcGeometry({ length: widest, curve: layer.curve }) : null
      // The circle is sized so that no line bends further than the arc asked
      // for: an inner line of a tight arc would otherwise curl into a ring.
      const radius = base && placed.length > 1
        ? Math.max(...placed.map((entry) => entry.length / base.sweep + base.direction * entry.y))
        : null
      const arc = base && radius !== null && layer.curve ? arcGeometry({ length: radius * base.sweep, curve: layer.curve }) : base
      const arcOf = (entry: { y: number }) =>
        arc ? { ...arc, radius: Math.max(fontSize * 0.5, arc.radius - arc.direction * entry.y) } : null
      // A face with no italic of its own leans its upright letters.
      const slant = faceStyle({ face: layer.face, bold: layer.bold, italic: layer.italic }).slant
      const lean = (paint: (text: string, x: number, y: number) => void) =>
        slant
          ? (text: string, x: number, y: number) => {
              context.save()
              context.translate(x, y)
              context.transform(1, 0, -TEXT_SLANT, 1, 0, 0)
              paint(text, 0, 0)
              context.restore()
            }
          : paint
      // An underline sits just under the letters, a little heavier in bold.
      const underlineAt = TEXT_UNDERLINE_OFFSET * fontSize
      const underlineWidth = (layer.bold ? 0.075 : 0.055) * fontSize
      const underline = ({ entry, width, color }: { entry: (typeof placed)[number]; width: number; color: string }) => {
        if (entry.length <= 0) {
          return
        }

        context.save()
        context.beginPath()

        const ring = arcOf(entry)

        if (ring) {
          // Round the arc, under each letter as it turns.
          const steps = Math.max(8, Math.ceil(entry.length / (fontSize * 0.2)))

          for (let step = 0; step <= steps; step += 1) {
            const at = arcGlyph({ arc: ring, offset: entry.x - entry.length / 2 + (entry.length * step) / steps })
            const x = at.x - Math.sin(at.rotation) * underlineAt
            const y = at.y + entry.y + Math.cos(at.rotation) * underlineAt

            if (step === 0) {
              context.moveTo(x, y)
            } else {
              context.lineTo(x, y)
            }
          }
        } else {
          context.moveTo(entry.x - entry.length / 2, entry.y + underlineAt)
          context.lineTo(entry.x + entry.length / 2, entry.y + underlineAt)
        }

        context.lineCap = 'butt'
        context.lineJoin = 'round'
        context.lineWidth = width
        context.strokeStyle = color
        context.stroke()
        context.restore()
      }

      // Every outline first, then every fill over them, so no letter's
      // outline covers its neighbour.
      const pass = (painting: (text: string, x: number, y: number) => void, underlineStyle: { width: number; color: string }) => {
        const paint = lean(painting)

        for (const entry of placed) {
          if (layer.underline) {
            underline({ entry, ...underlineStyle })
          }

          if (!lettered) {
            paint(entry.line, entry.x, entry.y)
            continue
          }

          // Letter by letter: round the arc, each turned to follow it, or spaced apart.
          let along = entry.x - entry.length / 2
          const ring = arcOf(entry)

          for (const [index, glyph] of entry.glyphs.entries()) {
            const advance = entry.advances[index]!

            if (ring) {
              const at = arcGlyph({ arc: ring, offset: along + advance / 2 })
              context.save()
              context.translate(at.x, at.y + entry.y)
              context.rotate(at.rotation)
              paint(glyph, 0, 0)
              context.restore()
            } else {
              paint(glyph, along + advance / 2, entry.y)
            }

            along += advance + tracking
          }
        }
      }

      if (outline) {
        pass((text, x, y) => context.strokeText(text, x, y), {
          width: underlineWidth + outline.width * fontSize * 2,
          color: outline.color,
        })
      }

      pass((text, x, y) => context.fillText(text, x, y), { width: underlineWidth, color: layer.color })

      context.restore()
      const pixels = context.getImageData(0, 0, buffer.width, buffer.height)
      blitBuffer({
        dest: buffer,
        source: {
          width: buffer.width,
          height: buffer.height,
          pixels: pixels.data,
        },
        destX: 0,
        destY: 0,
        destWidth: buffer.width,
        destHeight: buffer.height,
        opacity: 1,
      })
      return
    }
  }

  const width = Math.max(0.04, layer.scale * 1.8)
  const height = Math.max(0.02, (layer.scaleY ?? layer.scale) * 0.45) * (layer.surface?.stretchY ?? 1)
  const markOpacity = Math.min(1, Math.max(0, layer.opacity ?? 1))

  for (let x = 0; x < 12; x += 1) {
    for (let y = 0; y < 4; y += 1) {
      stampDot({
        buffer,
        u: origin.u + (x / 11 - 0.5) * width,
        v: origin.v + (0.5 - y / 3) * height,
        radius: 0.008,
        color: layer.color,
        erase: false,
        opacity: markOpacity,
      })
    }
  }
}

function drawPatternMark({
  buffer,
  layer,
}: {
  buffer: AtlasBuffer
  layer: Extract<DesignLayer, { kind: 'pattern' }>
}) {
  if (layer.gradient) {
    drawGradientBase({ buffer, layer, gradient: layer.gradient })
    return
  }

  if (layer.period !== undefined && layer.patternId !== 'gradient') {
    drawPeriodicPattern({ buffer, layer, period: layer.period })
    return
  }

  const tile = 64
  const source = createAtlasBuffer({ width: tile, height: tile })
  const { r, g, b, a } = hexToRgb({ color: layer.color })
  const band = 8

  for (let row = 0; row < tile; row += 1) {
    for (let column = 0; column < tile; column += 1) {
      let fill: boolean
      let alpha = a

      if (layer.patternId === 'gradient') {
        fill = true
        alpha = Math.round(a * (1 - row / Math.max(1, tile - 1)))
      } else if (layer.patternId === 'check') {
        fill =
          (Math.floor(column / band) + Math.floor(row / band)) % 2 === 0
      } else {
        fill = Math.floor(row / band) % 2 === 0
      }

      if (!fill) {
        continue
      }

      writePixel({
        buffer: source,
        index: (row * tile + column) * 4,
        r,
        g,
        b,
        a: alpha,
      })
    }
  }

  const origin = panelPointToUv({
    rects: buffer.panelUv,
    panel: layer.panel,
    x: layer.x,
    y: layer.y,
  })
  const pixel = atlasPixelForUv({
    u: origin.u,
    v: origin.v,
    width: buffer.width,
    height: buffer.height,
  })
  const size = Math.max(
    18,
    Math.round(
      layer.scale * buffer.width * (layer.patternId === 'gradient' ? 1.35 : 1),
    ),
  )

  blitBuffer({
    dest: buffer,
    source,
    destX: pixel.column - size / 2,
    destY: pixel.row - size / 2,
    destWidth: size,
    destHeight: size,
    rotation: layer.rotation,
    opacity: layer.opacity ?? 1,
  })
}

/** The garment's box in each print space, per panel layout: the same for every panel of a compile. */
const GRADIENT_BOXES = new WeakMap<PrintSpaceTable, Map<string, GradientBox>>()

function printSpaceBox({ buffer }: { buffer: AtlasBuffer }) {
  const table = buffer.printSpace!
  const key = JSON.stringify(buffer.panelUv ?? null)
  let boxes = GRADIENT_BOXES.get(table)

  if (!boxes) {
    boxes = new Map()
    GRADIENT_BOXES.set(table, boxes)
  }

  let box = boxes.get(key)

  if (!box) {
    box = printSpaceGradientBox({ table, rects: buffer.panelUv as Record<string, { u0: number; v0: number; u1: number; v1: number }> | undefined })
    boxes.set(key, box)
  }

  return box
}

/**
 * A gradient base (21 Dec, `base-gradient.ts`): every pixel of the panel
 * takes the blend's colour where it sits on the whole garment. In a model's
 * print space the panels share one height from the hem up and one across,
 * so the blend runs on over the seams; a template with panel frames places
 * them by those; anything else blends over the panel's own rectangle.
 */
function drawGradientBase({
  buffer,
  layer,
  gradient,
}: {
  buffer: AtlasBuffer
  layer: Extract<DesignLayer, { kind: 'pattern' }>
  gradient: NonNullable<Extract<DesignLayer, { kind: 'pattern' }>['gradient']>
}) {
  const alpha = Math.round(255 * Math.min(1, Math.max(0, layer.opacity ?? 1)))

  if (alpha === 0) {
    return
  }

  const clip = buffer.clip ?? panelPixelBox({ buffer, panel: layer.panel })
  const row0 = Math.max(0, clip.y0)
  const row1 = Math.min(buffer.height, clip.y1)
  const column0 = Math.max(0, clip.x0)
  const column1 = Math.min(buffer.width, clip.x1)
  const span = Math.max(0, column1 - column0)
  const key = JSON.stringify([tableId({ table: buffer.printSpace }), layer.panel, buffer.width, buffer.height, buffer.panelUv?.[layer.panel], gradient, row0, row1, column0, column1])
  let colors = GRADIENT_PIXELS.get(key)

  if (colors) {
    GRADIENT_PIXELS.delete(key)
  } else {
    colors = gradientPixels({ buffer, layer, gradient, row0, row1, column0, column1 })
  }

  GRADIENT_PIXELS.set(key, colors)

  if (GRADIENT_PIXELS.size > PHASED_MASK_LIMIT) {
    GRADIENT_PIXELS.delete(GRADIENT_PIXELS.keys().next().value!)
  }

  const pixels = buffer.pixels

  for (let row = row0; row < row1; row += 1) {
    const at = (row - row0) * span * 3

    for (let column = column0; column < column1; column += 1) {
      const index = (row * buffer.width + column) * 4
      const from = at + (column - column0) * 3

      if (alpha === 255) {
        pixels[index] = colors[from]!
        pixels[index + 1] = colors[from + 1]!
        pixels[index + 2] = colors[from + 2]!
        pixels[index + 3] = 255
      } else {
        blendPixel(pixels, index, colors[from]!, colors[from + 1]!, colors[from + 2]!, alpha)
      }
    }
  }
}

/**
 * A gradient's colours over a panel's pixels, worked out once and kept
 * (as the patterns' masks are): the base is drawn on every atlas compile,
 * and rarely changes. RGB, row by row from `row0`.
 */
const GRADIENT_PIXELS = new Map<string, Uint8ClampedArray>()

/**
 * Where a panel's atlas pixels sit in the gradient's garment frame: per row,
 * `down` (0 at the garment's highest point, 1 at its hem) and `across` as
 * a + b × column (0 at its left as seen from the front, 1 at its right),
 * with the side seams' places across where the print space measures them.
 * `width` and `height` are the frame's size (metres in a print space), and
 * `sign` which way the panel faces: 1 the front, −1 the back, 0 a sleeve,
 * hood or anything else at the sides (`blendDepth`).
 */
function gradientPlacer({
  buffer,
  panel,
  gradient,
}: {
  buffer: AtlasBuffer
  panel: Stroke['panel']
  gradient: NonNullable<Extract<DesignLayer, { kind: 'pattern' }>['gradient']>
}): {
  place: (row: number) => { down: number; a: number; b: number; seams: readonly [number, number] | null }
  width: number
  height: number
  sign: number
} {
  const space = bufferPrintSpace({ buffer, panel })
  const rect = atlasSourceRect({ panel, width: buffer.width, height: buffer.height, rects: buffer.panelUv })
  const facing = (mirrored: boolean) => (mirrored ? -1 : panel === 'front' ? 1 : 0)

  if (space) {
    const box = printSpaceBox({ buffer })
    const shift = gradientPanelShift({ table: buffer.printSpace!, panel, box })
    const width = Math.max(1e-9, box.x1 - box.x0)
    const height = Math.max(1e-9, box.y1 - box.y0)
    return {
      width,
      height,
      sign: shift.x === null ? facing(space.mirror) : 0,
      place: (row) => {
        const { y, x0, dx, seams } = space.row(row)
        const down = (box.y1 - (y + shift.dy)) / height
        const [left, right] = seams
        const measured = left !== null && right !== null && left !== right ? ([(Math.min(left, right) - box.x0) / width, (Math.max(left, right) - box.x0) / width] as const) : null
        return shift.x === null
          ? { down, a: (x0 - box.x0) / width, b: dx / width, seams: measured }
          : { down, a: (shift.x - box.x0) / width, b: 0, seams: null }
      },
    }
  }

  if (gradient.frame && gradient.box) {
    const { frame, box } = gradient
    const width = Math.max(1e-9, box.x1 - box.x0)
    const height = Math.max(1e-9, box.y1 - box.y0)
    // Render x across the rectangle, then into the frame (mirrored on the back).
    const perColumn = (frame.x1 - frame.x0) / Math.max(1e-9, rect.sourceWidth)
    const sign = gradient.mirrorX ? -1 : 1
    const start = gradient.mirrorX ? frame.x1 : frame.x0
    return {
      width,
      height,
      sign: facing(gradient.mirrorX === true),
      place: (row) => {
        const y = frame.y1 - ((row + 0.5 - rect.sourceY) / Math.max(1e-9, rect.sourceHeight)) * (frame.y1 - frame.y0)
        const a = (start + sign * (0.5 - rect.sourceX) * perColumn - box.x0) / width
        return { down: (box.y1 - y) / height, a, b: (sign * perColumn) / width, seams: null }
      },
    }
  }

  // The panel on its own: its rectangle is the frame (the back as seen from behind).
  return {
    width: 1,
    height: 1,
    sign: panel === 'back' ? -1 : facing(false),
    place: (row) => ({
      down: (row + 0.5 - rect.sourceY) / Math.max(1e-9, rect.sourceHeight),
      a: (0.5 - rect.sourceX) / Math.max(1e-9, rect.sourceWidth),
      b: 1 / Math.max(1e-9, rect.sourceWidth),
      seams: null,
    }),
  }
}

/** A place in the blend's frame from a placer's row and a column: across, down and depth (`blendDepth`). */
function blendPosition({ placer, row, column }: { placer: ReturnType<typeof gradientPlacer>; row: number; column: number }): [number, number, number] {
  const { down, a, b, seams } = placer.place(row)
  return blendPositionAt({ placer, down, across: a + b * column, seams })
}

function blendPositionAt({
  placer,
  down,
  across,
  seams,
}: {
  placer: ReturnType<typeof gradientPlacer>
  down: number
  across: number
  seams: readonly [number, number] | null
}): [number, number, number] {
  const [left, right] = seams ?? [0, 1]
  const half = Math.max(1e-6, (right - left) / 2)
  const s = (across - (left + right) / 2) / half
  return [across * placer.width, down * placer.height, blendDepth({ s, sign: placer.sign, halfDepth: (BLEND_DEPTH * placer.width) / 2 })]
}

/**
 * Where each colour point of a blend sits in the blend's frame: its panel
 * point taken to the atlas pixel it prints at, and placed as that pixel is.
 * A point on a panel the atlas doesn't hold is left out.
 */
export function blendPointPositions({
  buffer,
  gradient,
  points,
}: {
  buffer: AtlasBuffer
  gradient: NonNullable<Extract<DesignLayer, { kind: 'pattern' }>['gradient']>
  points: ReadonlyArray<{ panel: string; x: number; y: number; color: string }>
}) {
  const rects = buffer.panelUv ?? DEFAULT_PANEL_UV
  return points.flatMap((point) => {
    const panel = point.panel as Stroke['panel']

    if (!rects[panel]) {
      return []
    }

    const { u, v } = panelPointToUv({ rects, panel, x: point.x, y: point.y })
    const { row, column } = atlasPixelForUv({ u, v, width: buffer.width, height: buffer.height })
    // The panel's own frame, with the gradient's frame for that panel where it has one.
    const placer = gradientPlacer({ buffer, panel, gradient: { ...gradient, ...(gradient.framesByPanel?.[panel] ?? {}) } })
    return [{ position: blendPosition({ placer, row, column }), rgb: rgbOf({ color: point.color }) }]
  })
}

/**
 * Colour blend areas (21 Dec, `base-gradient.ts`): each pixel's colour is
 * the points' colours weighted by nearness in the garment frame, so the
 * blend runs across the seams wherever the print space joins the panels.
 */
function blendPixels({
  buffer,
  layer,
  gradient,
  points,
  row0,
  row1,
  column0,
  column1,
  out,
}: {
  buffer: AtlasBuffer
  layer: Extract<DesignLayer, { kind: 'pattern' }>
  gradient: NonNullable<Extract<DesignLayer, { kind: 'pattern' }>['gradient']>
  points: ReadonlyArray<{ panel: string; x: number; y: number; color: string }>
  row0: number
  row1: number
  column0: number
  column1: number
  out: Uint8ClampedArray
}) {
  const span = Math.max(0, column1 - column0)
  const placer = gradientPlacer({ buffer, panel: layer.panel, gradient })
  const placed = blendPointPositions({ buffer, gradient, points })

  if (placed.length === 0) {
    return out
  }

  const count = placed.length
  const px = placed.map((point) => point.position[0])
  const py = placed.map((point) => point.position[1])
  const pz = placed.map((point) => point.position[2])
  const pr = placed.map((point) => point.rgb.r)
  const pg = placed.map((point) => point.rgb.g)
  const pb = placed.map((point) => point.rgb.b)
  // A place right on a point stays finite: a millimetre or so in the frame.
  const soften = (placer.width * 0.004) ** 2

  for (let row = row0; row < row1; row += 1) {
    const { down, a, b, seams } = placer.place(row)
    const at = (row - row0) * span * 3

    for (let column = column0; column < column1; column += 1) {
      const [x, y, z] = blendPositionAt({ placer, down, across: a + b * column, seams })
      let total = 0
      let r = 0
      let g = 0
      let bl = 0

      for (let k = 0; k < count; k += 1) {
        const d2 = (x - px[k]!) ** 2 + (y - py[k]!) ** 2 + (z - pz[k]!) ** 2 + soften
        // Inverse distance to `BLEND_POWER` (3), as `blendWeights`.
        const weight = 1 / (d2 * Math.sqrt(d2))
        total += weight
        r += pr[k]! * weight
        g += pg[k]! * weight
        bl += pb[k]! * weight
      }

      const index = at + (column - column0) * 3
      out[index] = Math.round(r / total)
      out[index + 1] = Math.round(g / total)
      out[index + 2] = Math.round(bl / total)
    }
  }

  return out
}

function gradientPixels({
  buffer,
  layer,
  gradient,
  row0,
  row1,
  column0,
  column1,
}: {
  buffer: AtlasBuffer
  layer: Extract<DesignLayer, { kind: 'pattern' }>
  gradient: NonNullable<Extract<DesignLayer, { kind: 'pattern' }>['gradient']>
  row0: number
  row1: number
  column0: number
  column1: number
}) {
  const span = Math.max(0, column1 - column0)
  const out = new Uint8ClampedArray(Math.max(0, row1 - row0) * span * 3)
  const from = rgbOf({ color: gradient.colors[0] })
  const to = rgbOf({ color: gradient.colors[1] })
  const { direction, midpoint } = gradient
  // Up and down depend on the row alone.
  const byRow = direction === 'down' || direction === 'up'
  const { place } = gradientPlacer({ buffer, panel: layer.panel, gradient })

  if (gradient.points && gradient.points.length > 0) {
    return blendPixels({ buffer, layer, gradient, points: gradient.points, row0, row1, column0, column1, out })
  }

  for (let row = row0; row < row1; row += 1) {
    const { down, a, b } = place(row)
    const at = (row - row0) * span * 3
    let color = byRow ? mixRgb({ from, to, share: gradientShare({ along: gradientAlong({ direction, across: 0, down }), midpoint }) }) : null

    for (let column = column0; column < column1; column += 1) {
      if (!byRow) {
        color = mixRgb({ from, to, share: gradientShare({ along: gradientAlong({ direction, across: a + b * column, down }), midpoint }) })
      }

      const index = at + (column - column0) * 3
      out[index] = color!.r
      out[index + 1] = color!.g
      out[index + 2] = color!.b
    }
  }

  return out
}

/**
 * Whether a point of a stripe or check pattern takes the ink colour, with
 * `x` and `y` in bands (half a repeat) along the pattern's own axes:
 * stripes ink every other band of `y`, a check every other square. The
 * base and a fill layer (reader R2) share it, so they draw alike.
 */
function periodicInk({ patternId, x, y }: { patternId: PatternId; x: number; y: number }) {
  // Dots, chevron, houndstooth, honeycomb, scales and leopard (tester, 22 Nov).
  if (isMotifId(patternId)) {
    return motifInk({ motif: patternId, x, y })
  }

  const stripe = Math.floor(y)
  return patternId === 'check' ? (Math.floor(x) + stripe) % 2 === 0 : stripe % 2 === 0
}

/**
 * Stripes or check whose repeat is `period` atlas widths (half stripe,
 * half gap), computed per atlas pixel so the period holds at every atlas
 * size: 2D panel, scene and published art agree (#161). The stamp is the
 * same rotated square as the legacy tile, and the phase starts at its
 * top-left corner.
 */
function drawPeriodicPattern({
  buffer,
  layer,
  period,
}: {
  buffer: AtlasBuffer
  layer: Extract<DesignLayer, { kind: 'pattern' }>
  period: number
}) {
  const { r, g, b, a } = hexToRgb({ color: layer.color })
  const alpha = Math.round(a * Math.min(1, Math.max(0, layer.opacity ?? 1)))

  if (alpha === 0) {
    return
  }

  const space = bufferPrintSpace({ buffer, panel: layer.panel })

  if (space) {
    drawPrintSpacePattern({ buffer, layer, space, period, color: { r, g, b, a: alpha } })
    return
  }

  if (layer.garmentPhase) {
    drawGarmentPhasedPattern({ buffer, layer, phase: layer.garmentPhase, period, color: { r, g, b, a: alpha } })
    return
  }

  const origin = panelPointToUv({ panel: layer.panel, x: layer.x, y: layer.y, rects: buffer.panelUv })
  const pixel = atlasPixelForUv({
    u: origin.u,
    v: origin.v,
    width: buffer.width,
    height: buffer.height,
  })
  const size = Math.max(18, Math.round(layer.scale * buffer.width))
  const band = Math.max(1, (period * buffer.width) / 2)
  const half = size / 2
  const pad = Math.ceil(Math.hypot(size, size) / 2)
  const cos = Math.cos(-layer.rotation)
  const sin = Math.sin(-layer.rotation)
  // Only visit pixels that can be written: the stamp within the clip.
  const clip = buffer.clip ?? { x0: 0, y0: 0, x1: buffer.width, y1: buffer.height }
  const row0 = Math.max(0, clip.y0, pixel.row - pad)
  const row1 = Math.min(buffer.height - 1, clip.y1 - 1, pixel.row + pad)
  const column0 = Math.max(0, clip.x0, pixel.column - pad)
  const column1 = Math.min(buffer.width - 1, clip.x1 - 1, pixel.column + pad)

  for (let row = row0; row <= row1; row += 1) {
    for (let column = column0; column <= column1; column += 1) {

      const localX = column - pixel.column
      const localY = row - pixel.row
      const x = localX * cos - localY * sin + half
      const y = localX * sin + localY * cos + half

      if (x < 0 || y < 0 || x >= size || y >= size) {
        continue
      }

      if (periodicInk({ patternId: layer.patternId, x: x / band, y: y / band })) {
        writePixel({ buffer, index: (row * buffer.width + column) * 4, r, g, b, a: alpha })
      }
    }
  }
}

/**
 * The pattern's own axes at a point of print space (`print-space.ts`),
 * in repeats: turned by the canonical `angle` about the print's origin, with
 * `y` measured downward as atlas rows are. Shared by base patterns and fills,
 * so both lie the same way on every panel.
 */
function printSpaceAxes({ x, y, cos, sin }: { x: number; y: number; cos: number; sin: number }) {
  const down = -y
  return { across: x * cos - down * sin, along: x * sin + down * cos }
}

/** The angle a layer turns by in canonical (wearer) terms: a mirrored panel's is reversed in render space. */
function canonicalAngle({ rotation, space }: { rotation: number; space: PanelPrintSpace }) {
  return space.mirror ? -rotation : rotation
}

/**
 * A base stripe, check or motif laid out in the model's print space
 * (collaborator point 8, 6 Dec): every panel samples one pattern, so the
 * bands keep their width from panel to panel and meet across the side and
 * shoulder seams. A square sits centred on the centre front and the bands
 * start at the hem, as a cutter would balance a check.
 */
function drawPrintSpacePattern({
  buffer,
  layer,
  space,
  period,
  color,
}: {
  buffer: AtlasBuffer
  layer: Extract<DesignLayer, { kind: 'pattern' }>
  space: PanelPrintSpace
  period: number
  color: { r: number; g: number; b: number; a: number }
}) {
  const clip = buffer.clip ?? panelPixelBox({ buffer, panel: layer.panel })
  const row0 = Math.max(0, clip.y0)
  const row1 = Math.min(buffer.height, clip.y1)
  const column0 = Math.max(0, clip.x0)
  const column1 = Math.min(buffer.width, clip.x1)
  const span = Math.max(0, column1 - column0)
  const angle = layer.garmentPhase?.angle ?? canonicalAngle({ rotation: layer.rotation, space })
  const key = JSON.stringify(['print', tableId({ table: buffer.printSpace }), layer.panel, buffer.width, buffer.height, buffer.panelUv?.[layer.panel], layer.patternId, period, angle, row0, row1, column0, column1])
  let mask = PHASED_MASKS.get(key)

  if (mask) {
    PHASED_MASKS.delete(key)
  } else {
    // Half a repeat, in metres of cloth.
    const band = Math.max(1e-6, (period * (buffer.printSpace?.metresPerUv ?? 1)) / 2)
    const cos = Math.cos(-angle)
    const sin = Math.sin(-angle)
    mask = new Uint8Array(Math.max(0, row1 - row0) * span)

    for (let row = row0; row < row1; row += 1) {
      const { y, x0, dx } = space.row(row)

      for (let column = column0; column < column1; column += 1) {
        const { across, along } = printSpaceAxes({ x: x0 + dx * column, y, cos, sin })

        if (periodicInk({ patternId: layer.patternId, x: across / band + 0.5, y: along / band })) {
          mask[(row - row0) * span + column - column0] = 1
        }
      }
    }
  }

  PHASED_MASKS.set(key, mask)

  if (PHASED_MASKS.size > PHASED_MASK_LIMIT) {
    PHASED_MASKS.delete(PHASED_MASKS.keys().next().value!)
  }

  for (let row = row0; row < row1; row += 1) {
    const at = (row - row0) * span

    for (let column = column0; column < column1; column += 1) {
      if (mask[at + column - column0]) {
        writePixel({ buffer, index: (row * buffer.width + column) * 4, ...color })
      }
    }
  }
}

/**
 * A base stripe or check phased from the garment's print-space origin
 * (seam gaps, 17 Nov): each atlas pixel of the panel is placed in that
 * space through the panel's `frame`, so the front's and back's bands meet
 * at the side seams instead of each starting from its own panel's corner.
 * The repeat is the same `period` in atlas widths as the stamped pattern.
 */
function drawGarmentPhasedPattern({
  buffer,
  layer,
  phase,
  period,
  color,
}: {
  buffer: AtlasBuffer
  layer: Extract<DesignLayer, { kind: 'pattern' }>
  phase: NonNullable<Extract<DesignLayer, { kind: 'pattern' }>['garmentPhase']>
  period: number
  color: { r: number; g: number; b: number; a: number }
}) {
  const rect = atlasSourceRect({ panel: layer.panel, width: buffer.width, height: buffer.height, rects: buffer.panelUv })
  const clip = buffer.clip ?? panelPixelBox({ buffer, panel: layer.panel })
  const row0 = Math.max(0, clip.y0)
  const row1 = Math.min(buffer.height, clip.y1)
  const column0 = Math.max(0, clip.x0)
  const column1 = Math.min(buffer.width, clip.x1)
  const mask = phasedPatternMask({ buffer, layer, phase, period, rect, row0, row1, column0, column1 })
  const span = column1 - column0

  for (let row = row0; row < row1; row += 1) {
    const at = (row - row0) * span

    for (let column = column0; column < column1; column += 1) {
      if (mask[at + column - column0]) {
        writePixel({ buffer, index: (row * buffer.width + column) * 4, ...color })
      }
    }
  }
}

/**
 * Which pixels of a panel a garment-phased stripe or check inks, worked out
 * once per pattern and panel and kept: the per-pixel trigonometry and
 * pattern test cost a full panel (a million pixels at 2048) on every atlas
 * compile otherwise, while the base rarely changes. Colours aren't part of
 * it, so a colour change reuses the mask.
 */
const PHASED_MASKS = new Map<string, Uint8Array>()
const PHASED_MASK_LIMIT = 8

function phasedPatternMask({
  buffer,
  layer,
  phase,
  period,
  rect,
  row0,
  row1,
  column0,
  column1,
}: {
  buffer: AtlasBuffer
  layer: Extract<DesignLayer, { kind: 'pattern' }>
  phase: NonNullable<Extract<DesignLayer, { kind: 'pattern' }>['garmentPhase']>
  period: number
  rect: ReturnType<typeof atlasSourceRect>
  row0: number
  row1: number
  column0: number
  column1: number
}) {
  const key = JSON.stringify([buffer.width, buffer.height, layer.patternId, period, phase, rect, row0, row1, column0, column1])
  const cached = PHASED_MASKS.get(key)

  if (cached) {
    // Most recent last, so the oldest is the one dropped.
    PHASED_MASKS.delete(key)
    PHASED_MASKS.set(key, cached)
    return cached
  }

  const { frame } = phase
  // Atlas pixels per metre of print space. Panels share one scale up the
  // garment, so this is the same on every panel and the bands keep their
  // width; across, the frame may be stretched a little to meet a seam.
  const perY = rect.sourceHeight / Math.max(1e-6, frame.y1 - frame.y0)
  const band = Math.max(1, (period * buffer.width) / 2)
  const cos = Math.cos(-phase.angle)
  const sin = Math.sin(-phase.angle)
  const span = Math.max(0, column1 - column0)
  const mask = new Uint8Array(Math.max(0, row1 - row0) * span)

  for (let row = row0; row < row1; row += 1) {
    // Canonical y runs up, atlas rows down: measured downward from the origin.
    const y = -(frame.y1 - ((row + 0.5 - rect.sourceY) / rect.sourceHeight) * (frame.y1 - frame.y0)) * perY

    for (let column = column0; column < column1; column += 1) {
      const across = (column + 0.5 - rect.sourceX) / rect.sourceWidth
      const x = (frame.x0 + (phase.mirrorX ? 1 - across : across) * (frame.x1 - frame.x0)) * perY
      const u = x * cos - y * sin
      const v = x * sin + y * cos

      if (periodicInk({ patternId: layer.patternId, x: u / band, y: v / band })) {
        mask[(row - row0) * span + column - column0] = 1
      }
    }
  }

  PHASED_MASKS.set(key, mask)

  if (PHASED_MASKS.size > PHASED_MASK_LIMIT) {
    PHASED_MASKS.delete(PHASED_MASKS.keys().next().value!)
  }

  return mask
}

/**
 * What an image layer with no bytes shows (#154): a hatched box with a
 * thin border at the layer's own box, at full strength whatever the
 * layer's opacity, so a missing or undecodable asset is never invisible.
 */
export const PLACEHOLDER_INK = '#8c8478'

function placeholderBuffer({ width, height }: { width: number; height: number }) {
  const source = createAtlasBuffer({ width, height })
  const { r, g, b } = hexToRgb({ color: PLACEHOLDER_INK })
  const border = Math.max(1, Math.round(Math.min(width, height) / 48))
  const spacing = Math.max(5, Math.round(Math.min(width, height) / 8))

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const edge = x < border || y < border || x >= width - border || y >= height - border
      const hatch = (x + y) % spacing < Math.max(1, border)
      const a = edge ? 235 : hatch ? 170 : 36

      writePixel({ buffer: source, index: (y * width + x) * 4, r, g, b, a })
    }
  }

  return source
}

const saturated = new WeakMap<AtlasBuffer, Map<number, AtlasBuffer>>()

/**
 * An image's colours at `saturation`: 0 is black and white (luminance,
 * Rec. 709), 1 as it is, above 1 richer. Alpha is kept.
 */
export function adjustSaturation({ image, saturation }: { image: AtlasBuffer; saturation: number }): AtlasBuffer {
  const pixels = new Uint8ClampedArray(image.pixels.length)

  for (let index = 0; index < image.pixels.length; index += 4) {
    const r = image.pixels[index] ?? 0
    const g = image.pixels[index + 1] ?? 0
    const b = image.pixels[index + 2] ?? 0
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
    pixels[index] = luminance + (r - luminance) * saturation
    pixels[index + 1] = luminance + (g - luminance) * saturation
    pixels[index + 2] = luminance + (b - luminance) * saturation
    pixels[index + 3] = image.pixels[index + 3] ?? 0
  }

  return { ...image, pixels }
}

/** `adjustSaturation`, once per image and amount. */
function saturatedImage({ image, saturation }: { image: AtlasBuffer; saturation: number }) {
  let byAmount = saturated.get(image)

  if (!byAmount) {
    byAmount = new Map()
    saturated.set(image, byAmount)
  }

  const cached = byAmount.get(saturation)

  if (cached) {
    return cached
  }

  const made = adjustSaturation({ image, saturation })
  byAmount.set(saturation, made)
  return made
}

type GraphicPlacement = Omit<Parameters<typeof blitBuffer>[0], 'dest'>

/** Where and how a graphic layer is drawn on its own panel, in atlas pixels. */
function graphicPlacement({
  buffer,
  layer,
  image,
}: {
  buffer: AtlasBuffer
  layer: Extract<DesignLayer, { kind: 'graphic' }>
  image?: AtlasBuffer
}): GraphicPlacement {
  const origin = panelPointToUv({
    rects: buffer.panelUv,
    panel: layer.panel,
    x: layer.x,
    y: layer.y,
  })
  const pixel = atlasPixelForUv({
    u: origin.u,
    v: origin.v,
    width: buffer.width,
    height: buffer.height,
  })
  // Width from `scale`, height from `scaleY` when stretched (reader R2).
  const box = imageBox({ scale: layer.scale, scaleY: layer.scaleY ?? layer.scale, aspect: layer.aspect ?? 1 })
  const width = Math.max(12, Math.round(box.width * buffer.width))
  const height = Math.max(12, Math.round(box.height * buffer.width))
  const stretchY = layer.surface?.stretchY ?? 1
  const tint = layer.color ? hexToRgb({ color: layer.color }) : undefined
  const at = {
    destX: pixel.column - width / 2,
    destY: pixel.row - (height * stretchY) / 2,
    destWidth: width,
    destHeight: height,
    rotation: layer.rotation,
    stretchY,
    flipX: layer.flipX,
    flipY: layer.flipY,
  }

  if (!image) {
    return { ...at, source: placeholderBuffer({ width, height }) }
  }

  return {
    ...at,
    source: layer.saturation === undefined || layer.saturation === 1 ? image : saturatedImage({ image, saturation: layer.saturation }),
    opacity: layer.opacity ?? 1,
    ...(tint ? { tint: { r: tint.r, g: tint.g, b: tint.b } } : {}),
  }
}

function drawGraphicMark({
  buffer,
  layer,
  image,
}: {
  buffer: AtlasBuffer
  layer: Extract<DesignLayer, { kind: 'graphic' }>
  image?: AtlasBuffer
}) {
  blitBuffer({ dest: buffer, ...graphicPlacement({ buffer, layer, image }) })
}

const TABLE_IDS = new WeakMap<object, number>()
let tableCount = 0

/** A short key for a model's print space table, for the mask cache. */
function tableId({ table }: { table: object | undefined }) {
  if (!table) {
    return null
  }

  if (!TABLE_IDS.has(table)) {
    tableCount += 1
    TABLE_IDS.set(table, tableCount)
  }

  return TABLE_IDS.get(table)!
}

/** The torso panel across the side seams from each. */
const ACROSS_SIDE_SEAM: Partial<Record<Stroke['panel'], Stroke['panel']>> = { front: 'back', back: 'front' }

/**
 * The part of a graphic that hangs past a side seam, printed on round the
 * side (collaborator point 8, 6 Dec: a graphic across the side seam was cut
 * off at the panel's edge). In the model's print space the neighbouring
 * panel's pixels next to the seam are folded back over it, onto the line
 * the graphic carries on along, and sampled as the graphic's own panel draws
 * it, so the two halves meet at the seam. Rows with no side seam (the
 * armholes) print nothing round. Returns the box of the other panel's
 * pixels it can write, or null where it reaches no seam.
 */
function drawAcrossSideSeam({
  buffer,
  layer,
  placement,
  region,
  measure = false,
}: {
  /** The whole atlas, not clipped to the graphic's own panel. */
  buffer: AtlasBuffer
  layer: Extract<DesignLayer, { kind: 'graphic' }>
  placement: GraphicPlacement
  /** Only pixels in here (end-exclusive), when redrawing part of the atlas. */
  region?: Region
  /** Only say which pixels it can write; draw nothing. */
  measure?: boolean
}): Region | null {
  const other = ACROSS_SIDE_SEAM[layer.panel]
  const home = bufferPrintSpace({ buffer, panel: layer.panel })
  const there = other && buffer.panelUv?.[other] ? bufferPrintSpace({ buffer, panel: other }) : null

  if (!other || !home || !there || !layer.visible) {
    return null
  }

  const { source, destX, destY, destWidth, destHeight, rotation = 0, stretchY = 1, flipX = false, flipY = false, opacity = 1, tint } = placement
  const width = Math.max(1, Math.round(destWidth))
  const height = Math.max(1, Math.round(destHeight))
  const shownHeight = Math.max(1, Math.round(destHeight * stretchY))
  const centerX = destX + width / 2
  const centerY = destY + shownHeight / 2
  const pad = Math.ceil((Math.hypot(width, height) / 2) * Math.max(1, stretchY))
  const centre = home.row(Math.round(centerY))
  const xCentre = centre.x0 + centre.dx * centerX
  // How far the graphic reaches, in metres of cloth.
  const reach = pad * home.metresPerPixel
  const [homeLeft, homeRight] = centre.seams
  const crosses = (homeLeft !== null && xCentre - reach < homeLeft) || (homeRight !== null && xCentre + reach > homeRight)

  if (!crosses) {
    return null
  }

  const box = intersectRegion(panelPixelBox({ buffer, panel: other }), region ?? { x0: 0, y0: 0, x1: buffer.width, y1: buffer.height })

  if (!box) {
    return null
  }

  let touched: Region | null = null

  const cos = Math.cos(-rotation)
  const sin = Math.sin(-rotation)
  const clampedOpacity = Math.min(1, Math.max(0, opacity))
  const target = { ...buffer, clip: box }

  for (let row = box.y0; row < box.y1; row += 1) {
    const { y, x0, dx, seams } = there.row(row)
    // The graphic's own panel's row at the same height on the cloth.
    const homeRow = centerY - (y - centre.y) / home.metresPerPixel

    if (Math.abs(homeRow - centerY) > pad) {
      continue
    }

    const atHome = home.row(Math.round(homeRow))

    for (const [side, seam] of [[0, seams[0]], [1, seams[1]]] as const) {
      // Only round a seam the graphic's own panel has at its middle too.
      if (seam === null || centre.seams[side] === null) {
        continue
      }

      // This panel's pixels within reach of the seam, on its own side of it,
      // and a texel or two past it: the measured seam is a fit, and a pixel
      // folded over it from just outside is still the graphic carrying on.
      const inward = side === 0 ? 1 : -1
      const slack = 2 * Math.abs(dx)
      const near = (seam - inward * slack - x0) / dx
      const far = (seam + inward * reach - x0) / dx
      const column0 = Math.max(box.x0, Math.floor(Math.min(near, far)))
      const column1 = Math.min(box.x1, Math.ceil(Math.max(near, far)) + 1)

      if (column1 <= column0) {
        continue
      }

      touched = regionUnion(touched, { x0: column0, y0: row, x1: column1, y1: row + 1 })

      if (measure) {
        continue
      }

      for (let column = column0; column < column1; column += 1) {
        const x = x0 + dx * column

        if ((x - seam) * inward < -slack) {
          continue
        }

        // Folded back over the seam: where the graphic carries on past it.
        const homeColumn = (2 * seam - x - atHome.x0) / atHome.dx
        const localX = homeColumn - centerX
        const localY = (homeRow - centerY) / stretchY
        const sourceX = localX * cos - localY * sin + width / 2
        const sourceY = localX * sin + localY * cos + height / 2

        if (sourceX < 0 || sourceY < 0 || sourceX >= width || sourceY >= height) {
          continue
        }

        const srcX = Math.min(source.width - 1, Math.floor((sourceX / width) * source.width))
        const srcY = Math.min(source.height - 1, Math.floor((sourceY / height) * source.height))
        samplePixel(target, source, column, row, flipX ? source.width - 1 - srcX : srcX, flipY ? source.height - 1 - srcY : srcY, clampedOpacity, tint)
      }
    }
  }

  return touched
}

/**
 * A whole-panel fill (reader R2): its source repeated across the panel's
 * atlas rectangle, clipped to it. One repeat is `tile` panel widths wide
 * (an image's height follows its aspect; stripes and checks are square),
 * turned by `rotation` about the panel's centre and shifted by
 * `offsetX`/`offsetY` repeats along the pattern's own axes. Like a mark,
 * it is drawn at the cloth's proportions (`surface.stretchY`). Stripes and
 * checks paint their ground and ink both, so the fill hides what is under
 * it; an image shows its own transparency.
 */
function drawFillLayer({
  buffer,
  layer,
  image,
}: {
  buffer: AtlasBuffer
  layer: Extract<DesignLayer, { kind: 'fill' }>
  image?: AtlasBuffer
}) {
  const space = bufferPrintSpace({ buffer, panel: layer.panel })

  if (space) {
    drawPrintSpaceFill({ buffer, layer, image, space })
    return
  }

  const opacity = Math.min(1, Math.max(0, layer.opacity))
  const rect = atlasSourceRect({ panel: layer.panel, width: buffer.width, height: buffer.height, rects: buffer.panelUv })
  const clip = buffer.clip ?? {
    x0: Math.round(rect.sourceX),
    y0: Math.round(rect.sourceY),
    x1: Math.round(rect.sourceX + rect.sourceWidth),
    y1: Math.round(rect.sourceY + rect.sourceHeight),
  }
  const row0 = Math.max(0, clip.y0)
  const row1 = Math.min(buffer.height, clip.y1)
  const column0 = Math.max(0, clip.x0)
  const column1 = Math.min(buffer.width, clip.x1)
  const centerX = rect.sourceX + rect.sourceWidth / 2
  const centerY = rect.sourceY + rect.sourceHeight / 2
  const stretchY = layer.surface?.stretchY ?? 1
  const repeatWidth = Math.max(1, layer.tile * rect.sourceWidth)
  const { source } = layer
  const repeatHeight = source.kind === 'image' ? repeatWidth / source.aspect : repeatWidth
  const cos = Math.cos(-layer.rotation)
  const sin = Math.sin(-layer.rotation)
  const offsetX = layer.offsetX ?? 0
  // Canonical y runs up; atlas rows run down.
  const offsetY = -(layer.offsetY ?? 0)
  const pattern =
    source.kind === 'pattern'
      ? {
          ground: hexToRgb({ color: source.colors[0] }),
          ink: hexToRgb({ color: source.colors[1] }),
        }
      : null
  const alpha = Math.round(255 * opacity)
  // A missing or undecodable asset shows the placeholder, at full strength (#154).
  const tile =
    source.kind === 'image'
      ? (image ?? placeholderBuffer({ width: Math.max(12, Math.round(repeatWidth)), height: Math.max(12, Math.round(repeatHeight)) }))
      : null
  const tileOpacity = image ? opacity : 1

  if (pattern && alpha === 0) {
    return
  }

  for (let row = row0; row < row1; row += 1) {
    for (let column = column0; column < column1; column += 1) {
      const localX = column + 0.5 - centerX
      const localY = (row + 0.5 - centerY) / stretchY
      const u = (localX * cos - localY * sin) / repeatWidth + offsetX
      const v = (localX * sin + localY * cos) / repeatHeight + offsetY

      if (pattern) {
        const color = periodicInk({ patternId: source.kind === 'pattern' ? source.patternId : 'stripe', x: u * 2, y: v * 2 })
          ? pattern.ink
          : pattern.ground
        writePixel({ buffer, index: (row * buffer.width + column) * 4, r: color.r, g: color.g, b: color.b, a: alpha })
        continue
      }

      if (!tile) {
        continue
      }

      const fracU = u - Math.floor(u)
      const fracV = v - Math.floor(v)
      sampleSource({
        dest: buffer,
        source: tile,
        column,
        row,
        srcX: Math.min(tile.width - 1, Math.floor(fracU * tile.width)),
        srcY: Math.min(tile.height - 1, Math.floor(fracV * tile.height)),
        opacity: tileOpacity,
      })
    }
  }
}

/**
 * A whole-panel fill laid out in the model's print space (collaborator
 * point 8, 6 Dec). Drawn per panel from each panel's own middle and width,
 * a fill on every side was offset at each side seam and smaller on the
 * sleeves; here every panel samples one length of print:
 * - one repeat is `tile` of the front's width on every panel (on the front
 *   it is as big as before), and
 * - it is placed from the centre front and the hem, so the front's and
 *   back's seams take the same part of it.
 * Stripes and checks meet across the seams at any angle (the back runs
 * mirrored, as a template's back panel does). An image's tiles read the
 * right way round on every panel, so one that isn't symmetric meets itself
 * at a seam only as nearly as its own shape allows.
 */
function drawPrintSpaceFill({
  buffer,
  layer,
  image,
  space,
}: {
  buffer: AtlasBuffer
  layer: Extract<DesignLayer, { kind: 'fill' }>
  image?: AtlasBuffer
  space: PanelPrintSpace
}) {
  const opacity = Math.min(1, Math.max(0, layer.opacity))
  const rects = buffer.panelUv!
  const reference = rects.front ?? rects[layer.panel]!
  const clip = buffer.clip ?? panelPixelBox({ buffer, panel: layer.panel })
  const row0 = Math.max(0, clip.y0)
  const row1 = Math.min(buffer.height, clip.y1)
  const column0 = Math.max(0, clip.x0)
  const column1 = Math.min(buffer.width, clip.x1)
  const { source } = layer
  // One repeat across, in metres of cloth: `tile` of the front's width.
  const repeatWidth = Math.max(1e-4, layer.tile * (reference.u1 - reference.u0) * (buffer.printSpace?.metresPerUv ?? 1))
  const repeatHeight = source.kind === 'image' ? repeatWidth / source.aspect : repeatWidth
  const angle = canonicalAngle({ rotation: layer.rotation, space })
  const cos = Math.cos(-angle)
  const sin = Math.sin(-angle)
  // Canonical phase: a mirrored panel's was reversed for render space. A
  // check's square, or an image's middle, sits on the centre front.
  const offsetX = (space.mirror ? -(layer.offsetX ?? 0) : (layer.offsetX ?? 0)) + (source.kind === 'pattern' ? 0.25 : 0.5)
  const offsetY = -(layer.offsetY ?? 0)
  const pattern =
    source.kind === 'pattern'
      ? { patternId: source.patternId, ground: hexToRgb({ color: source.colors[0] }), ink: hexToRgb({ color: source.colors[1] }) }
      : null
  const alpha = Math.round(255 * opacity)
  // A missing or undecodable asset shows the placeholder, at full strength (#154).
  const tile =
    source.kind === 'image'
      ? (image ?? placeholderBuffer({ width: 96, height: Math.max(12, Math.round(96 / source.aspect)) }))
      : null
  const tileOpacity = image ? opacity : 1

  if (pattern && alpha === 0) {
    return
  }

  for (let row = row0; row < row1; row += 1) {
    const { y, x0, dx } = space.row(row)

    for (let column = column0; column < column1; column += 1) {
      const { across, along } = printSpaceAxes({ x: x0 + dx * column, y, cos, sin })
      const u = across / repeatWidth + offsetX
      const v = along / repeatHeight + offsetY

      if (pattern) {
        const color = periodicInk({ patternId: pattern.patternId, x: u * 2, y: v * 2 }) ? pattern.ink : pattern.ground
        writePixel({ buffer, index: (row * buffer.width + column) * 4, r: color.r, g: color.g, b: color.b, a: alpha })
        continue
      }

      if (!tile) {
        continue
      }

      const fracU = u - Math.floor(u)
      const fracV = v - Math.floor(v)
      sampleSource({
        dest: buffer,
        source: tile,
        column,
        row,
        // The back's tiles are turned back the right way round.
        srcX: Math.min(tile.width - 1, Math.floor((space.mirror ? 1 - fracU : fracU) * tile.width)),
        srcY: Math.min(tile.height - 1, Math.floor(fracV * tile.height)),
        opacity: tileOpacity,
      })
    }
  }
}

export function createAtlasBuffer({
  width = ATLAS_SIZE,
  height = ATLAS_SIZE,
  panelUv,
  printSpace,
}: {
  width?: number
  height?: number
  panelUv?: DesignDocument['panelUv']
  printSpace?: PrintSpaceTable | null
} = {}): AtlasBuffer {
  return {
    width,
    height,
    pixels: new Uint8ClampedArray(width * height * 4),
    ...(panelUv ? { panelUv } : {}),
    ...(printSpace ? { printSpace } : {}),
  }
}

/** A panel's pixels in the buffer's print space, or null to draw it on its own. */
function bufferPrintSpace({ buffer, panel }: { buffer: AtlasBuffer; panel: Stroke['panel'] }): PanelPrintSpace | null {
  const rect = buffer.printSpace ? buffer.panelUv?.[panel] : undefined

  return rect && buffer.printSpace
    ? panelPrintSpace({ table: buffer.printSpace, panel, rect, width: buffer.width, height: buffer.height })
    : null
}

/** Panelled garments (the tee, template-built forms) clip marks to each panel. */
function clipsPanels({ document }: { document: DesignDocument }) {
  return document.garmentId === 'tee' || Boolean(document.panelUv)
}

type PixelBox = NonNullable<AtlasBuffer['clip']>

/**
 * A panel's atlas rectangle in whole pixels (end-exclusive), rounded
 * outward so the texels its UVs reach at the rim are drawn, not left as
 * a 1 px unprinted line. An edge that would reach into a neighbouring
 * panel's rectangle (the procedural tee's panels touch) rounds as before.
 */
function panelPixelBox({ buffer, panel }: { buffer: AtlasBuffer; panel: Stroke['panel'] }): PixelBox {
  const rects = buffer.panelUv ?? DEFAULT_PANEL_UV
  const own = atlasSourceRect({ panel, width: buffer.width, height: buffer.height, rects })
  const others = (Object.keys(rects) as Array<Stroke['panel']>)
    .filter((other) => other !== panel && rects[other])
    .map((other) => atlasSourceRect({ panel: other, width: buffer.width, height: buffer.height, rects }))
  const overlaps = ({ x0, y0, x1, y1 }: PixelBox) =>
    others.some((rect) => x0 < rect.sourceX + rect.sourceWidth && x1 > rect.sourceX && y0 < rect.sourceY + rect.sourceHeight && y1 > rect.sourceY)
  const left = own.sourceX
  const top = own.sourceY
  const right = own.sourceX + own.sourceWidth
  const bottom = own.sourceY + own.sourceHeight
  const x0 = Math.floor(left)
  const y0 = Math.floor(top)
  const x1 = Math.ceil(right)
  const y1 = Math.ceil(bottom)

  return {
    x0: x0 < left && overlaps({ x0, y0: top, x1: left, y1: bottom }) ? Math.round(left) : x0,
    y0: y0 < top && overlaps({ x0: left, y0, x1: right, y1: top }) ? Math.round(top) : y0,
    x1: x1 > right && overlaps({ x0: right, y0: top, x1, y1: bottom }) ? Math.round(right) : x1,
    y1: y1 > bottom && overlaps({ x0: left, y0: bottom, x1: right, y1 }) ? Math.round(bottom) : y1,
  }
}

/**
 * The same pixels, with writes limited to one panel's atlas rectangle, so
 * a mark near an edge never lands on a neighbouring panel (E02 #153).
 */
function clipToPanel({
  buffer,
  panel,
}: {
  buffer: AtlasBuffer
  panel: Stroke['panel']
}): AtlasBuffer {
  return { ...buffer, clip: panelPixelBox({ buffer, panel }) }
}

/**
 * Whether any dab of `stroke` lands within reach of its panel's rim, where
 * it would change the edge pixels the bleed spreads outward. Generous: the
 * widest dab (full pressure) plus two pixels.
 */
export function strokeReachesRim({ buffer, stroke }: { buffer: AtlasBuffer; stroke: Stroke }) {
  const rect = atlasSourceRect({ panel: stroke.panel, width: buffer.width, height: buffer.height, rects: buffer.panelUv })
  const reach = stroke.width * 1.25 * buffer.width + 2

  return stroke.points.some(
    (point) =>
      point.x * rect.sourceWidth < reach ||
      (1 - point.x) * rect.sourceWidth < reach ||
      point.y * rect.sourceHeight < reach ||
      (1 - point.y) * rect.sourceHeight < reach,
  )
}

/** How far each panel's edge pixels bleed into the gap around it: 8 px at 1024, 16 at 2048. */
export function bleedRadius({ width }: { width: number }) {
  return Math.max(2, Math.ceil(width / 128))
}

/**
 * Bleeds each panel's edge pixels outward into the empty atlas around it,
 * up to `bleedRadius` (seam gaps, 17 Nov). The garment's print UVs reach
 * the very rim of each rectangle, and the texture's filtering and mip
 * levels blend in texels beyond it; without this they found transparent
 * padding, so ink faded at a panel's edge and left a pale line along a seam.
 *
 * Only the band around each rectangle is visited. Marks are clipped to their
 * panel, so nothing else is drawn there; a band pixel is rewritten from the
 * edge every time, which keeps a live stroke's bleed current. A pixel
 * between two panels takes the nearer panel's edge, so neighbours split
 * the gap and never bleed into each other.
 */
export function bleedPanels({
  buffer,
  panels,
  within,
}: {
  buffer: AtlasBuffer
  panels?: ReadonlyArray<Stroke['panel']>
  /** Only band pixels in here (end-exclusive): the rest are known to be current already. */
  within?: { x0: number; y0: number; x1: number; y1: number }
}) {
  const rects = buffer.panelUv ?? DEFAULT_PANEL_UV
  const ids = (Object.keys(rects) as Array<Stroke['panel']>).filter((panel) => rects[panel])
  const boxes = ids.map((panel) => panelPixelBox({ buffer, panel }))
  const radius = bleedRadius({ width: buffer.width })
  const { width, height, pixels } = buffer
  const distance = (box: PixelBox, column: number, row: number) =>
    Math.max(box.x0 - column, column - (box.x1 - 1), box.y0 - row, row - (box.y1 - 1), 0)

  boxes.forEach((box, index) => {
    if (panels && !panels.includes(ids[index]!)) {
      return
    }

    const bandRow0 = Math.max(0, box.y0 - radius)
    const bandRow1 = Math.min(height, box.y1 + radius)
    const bandColumn0 = Math.max(0, box.x0 - radius)
    const bandColumn1 = Math.min(width, box.x1 + radius)
    // Neighbours close enough to contest the band; an even split goes to the earlier panel.
    const near = boxes
      .map((other, which) => ({ other, earlier: which < index }))
      .filter(({ other }, which) => which !== index && other.x0 - radius < bandColumn1 && other.x1 + radius > bandColumn0 && other.y0 - radius < bandRow1 && other.y1 + radius > bandRow0)
    const row0 = within ? Math.max(bandRow0, within.y0) : bandRow0
    const row1 = within ? Math.min(bandRow1, within.y1) : bandRow1
    const column0 = within ? Math.max(bandColumn0, within.x0) : bandColumn0
    const column1 = within ? Math.min(bandColumn1, within.x1) : bandColumn1

    for (let row = row0; row < row1; row += 1) {
      const inside = row >= box.y0 && row < box.y1
      const sourceRow = Math.min(box.y1 - 1, Math.max(box.y0, row))

      for (let column = column0; column < column1; column += 1) {
        // Inside the rectangle: skip straight to its right-hand band.
        if (inside && column >= box.x0 && column < box.x1) {
          column = Math.max(column, box.x1 - 1)
          continue
        }

        const index4 = (row * width + column) * 4
        const own = distance(box, column, row)

        if (near.some(({ other, earlier }) => {
          const theirs = distance(other, column, row)
          return theirs < own || (earlier && theirs === own)
        })) {
          continue
        }

        const source = (sourceRow * width + Math.min(box.x1 - 1, Math.max(box.x0, column))) * 4
        pixels[index4] = pixels[source]!
        pixels[index4 + 1] = pixels[source + 1]!
        pixels[index4 + 2] = pixels[source + 2]!
        pixels[index4 + 3] = pixels[source + 3]!
      }
    }
  })
}

/** The smallest clip holding all of these, or null for none. */
function unionClip({ clips }: { clips: Array<NonNullable<AtlasBuffer['clip']>> }) {
  if (clips.length === 0) {
    return null
  }

  return clips.reduce((union, clip) => ({
    x0: Math.min(union.x0, clip.x0),
    y0: Math.min(union.y0, clip.y0),
    x1: Math.max(union.x1, clip.x1),
    y1: Math.max(union.y1, clip.y1),
  }))
}

type MarkLayer = Extract<DesignLayer, { kind: 'text' | 'graphic' | 'pattern' | 'fill' }>

/** Every visible graphic's part that reaches round a side seam, in order. */
function drawRoundSeams({
  buffer,
  layers,
  images,
  region,
}: {
  buffer: AtlasBuffer
  layers: ReadonlyArray<DesignLayer>
  images?: Record<string, AtlasBuffer>
  region?: Region
}) {
  if (!buffer.printSpace) {
    return
  }

  for (const layer of layers) {
    if (layer.kind === 'graphic' && layer.visible) {
      drawAcrossSideSeam({ buffer, layer, region, placement: graphicPlacement({ buffer, layer, image: graphicImage({ layer, images }) }) })
    }
  }
}

/** A graphic's image: a recoloured graphic is its own image (2 Dec). */
function graphicImage({ layer, images }: { layer: Extract<DesignLayer, { kind: 'graphic' }>; images?: Record<string, AtlasBuffer> }) {
  return imageForKey({ images, key: layerImageKey({ src: layer.src, recolor: layer.recolor }) })
}

/** One text, graphic, pattern or fill layer, into `buffer` as clipped. */
function drawMark({
  buffer,
  layer,
  images,
  pendingText,
}: {
  buffer: AtlasBuffer
  layer: MarkLayer
  images?: Record<string, AtlasBuffer>
  pendingText: PendingText
}) {
  if (layer.kind === 'text') {
    drawTextMark({ buffer, layer, pendingText })
  }

  if (layer.kind === 'graphic') {
    drawGraphicMark({ buffer, layer, image: graphicImage({ layer, images }) })
  }

  if (layer.kind === 'pattern') {
    drawPatternMark({ buffer, layer })
  }

  if (layer.kind === 'fill') {
    drawFillLayer({
      buffer,
      layer,
      image: layer.source.kind === 'image' && layer.source.src ? images?.[layer.source.src] : undefined,
    })
  }
}

export function rasterizeLayers({
  document,
  extraStroke,
  extraStrokeLayerId,
  width = ATLAS_SIZE,
  height = ATLAS_SIZE,
  images,
  pendingText = 'fallback',
  roundSeams = true,
}: {
  document: DesignDocument
  extraStroke?: Stroke | null
  /**
   * The paint layer a live eraser stroke will be committed to. The eraser
   * previews inside that layer only; an id not in the document means the
   * stroke starts a new layer, where it has nothing to erase. Left out, a
   * live stroke is drawn on top of everything (concept garments).
   */
  extraStrokeLayerId?: string | null
  width?: number
  height?: number
  images?: Record<string, AtlasBuffer>
  pendingText?: PendingText
  /** Draw graphics' parts round the side seams; off for a layer edit's base, which draws them itself. */
  roundSeams?: boolean
}): AtlasBuffer {
  const buffer = createAtlasBuffer({ width, height, panelUv: document.panelUv, printSpace: printSpaceTable({ document }) })
  // Tee panels are separate print regions; concept garments keep v1 drawing.
  const target = ({ panel }: { panel: Stroke['panel'] }) =>
    clipsPanels({ document }) ? clipToPanel({ buffer, panel }) : buffer
  const liveEraser = extraStroke?.tool === 'eraser' && extraStrokeLayerId !== undefined
  // A live stroke previews inside the layer it will be committed to, so it
  // looks as it will once saved: at that layer's opacity, under its erasers.
  const liveLayerId =
    liveEraser || (extraStroke?.tool === 'brush' && extraStrokeLayerId)
      ? extraStrokeLayerId
      : undefined
  let liveDrawn = false
  // One scratch buffer, cleared over each paint layer's region in turn.
  let scratch: AtlasBuffer | null = null
  const layerBuffer = ({ region }: { region: NonNullable<AtlasBuffer['clip']> }) => {
    if (!scratch) {
      scratch = createAtlasBuffer({ width, height, panelUv: document.panelUv })
      return scratch
    }

    for (let row = region.y0; row < region.y1; row += 1) {
      scratch.pixels.fill(0, (row * width + region.x0) * 4, (row * width + region.x1) * 4)
    }
    return scratch
  }

  for (const layer of document.layers) {
    if (!layer.visible) {
      continue
    }

    if (layer.kind === 'art') {
      const image = images?.[layer.src]
      if (image) {
        drawArtLayer({ buffer, image })
      }
      continue
    }

    if (layer.kind === 'paint') {
      const opacity = paintOpacity({ layer })
      const live = liveLayerId !== undefined && layer.id === liveLayerId ? extraStroke : null
      const strokes = live ? [...layer.strokes, live] : layer.strokes
      liveDrawn ||= Boolean(live)

      // Without an eraser, an opaque layer draws straight onto the atlas.
      if (drawsDirect({ opacity, strokes })) {
        for (const stroke of strokes) {
          drawStroke({ buffer: target(stroke), stroke })
        }
        continue
      }

      // Otherwise the layer is drawn on its own and composited once (#158,
      // #159), so its erasers clear only its own strokes, never the text,
      // graphics, pattern or paint beneath.
      const region = paintRegion({ document, buffer, strokes })

      if (!region) {
        continue
      }

      const own = layerBuffer({ region })

      for (const stroke of strokes) {
        drawStroke({
          buffer: clipsPanels({ document }) ? clipToPanel({ buffer: own, panel: stroke.panel }) : own,
          stroke,
        })
      }

      compositeRegion({ dest: buffer, source: own, region, opacity })
      continue
    }

    drawMark({ buffer: target(layer), layer, images, pendingText })
  }

  // Graphics that reach round a side seam, over the other side's own print:
  // a fill there is a ground, and would hide them otherwise.
  if (roundSeams && clipsPanels({ document })) {
    drawRoundSeams({ buffer, layers: document.layers, images })
  }

  // A live eraser on a layer not drawn yet starts a new, empty layer: it
  // has nothing of its own to erase, as after it is committed. A brush that
  // starts a new layer is drawn on top, where that layer will be.
  if (extraStroke && !liveEraser && !liveDrawn) {
    drawStroke({ buffer: target(extraStroke), stroke: extraStroke })
  }

  if (clipsPanels({ document })) {
    bleedPanels({ buffer })
  }

  return buffer
}

type PaintLayer = Extract<DesignLayer, { kind: 'paint' }>
type Region = NonNullable<AtlasBuffer['clip']>

function paintOpacity({ layer }: { layer: PaintLayer }) {
  return Math.min(1, Math.max(0, layer.opacity ?? 1))
}

function drawsDirect({ opacity, strokes }: { opacity: number; strokes: readonly Stroke[] }) {
  return opacity >= 1 && !strokes.some((stroke) => stroke.tool === 'eraser')
}

/** The pixels a paint layer drawn on its own covers: only its panels on the tee. */
function paintRegion({
  document,
  buffer,
  strokes,
}: {
  document: DesignDocument
  buffer: AtlasBuffer
  strokes: readonly Stroke[]
}): Region | null {
  const region =
    clipsPanels({ document })
      ? unionClip({ clips: strokes.map((stroke) => clipToPanel({ buffer, panel: stroke.panel }).clip!) })
      : { x0: 0, y0: 0, x1: buffer.width, y1: buffer.height }

  if (!region) {
    return null
  }

  return {
    x0: Math.max(0, region.x0),
    y0: Math.max(0, region.y0),
    x1: Math.min(buffer.width, region.x1),
    y1: Math.min(buffer.height, region.y1),
  }
}

function compositeRegion({
  dest,
  source,
  region,
  opacity,
}: {
  dest: AtlasBuffer
  source: AtlasBuffer
  region: Region
  opacity: number
}) {
  for (let row = region.y0; row < region.y1; row += 1) {
    for (let column = region.x0; column < region.x1; column += 1) {
      samplePixel(dest, source, column, row, column, row, opacity, undefined)
    }
  }
}

function copyBuffer({ buffer }: { buffer: AtlasBuffer }): AtlasBuffer {
  return {
    width: buffer.width,
    height: buffer.height,
    pixels: new Uint8ClampedArray(buffer.pixels),
    ...(buffer.panelUv ? { panelUv: buffer.panelUv } : {}),
  }
}

type RasterInput = Parameters<typeof rasterizeLayers>[0]

/**
 * How a live stroke can be drawn from a cache, given where it will land:
 * - `over`: on top of the finished design (a new layer, or an opaque top
 *   layer with no erasers);
 * - `isolated`: into its layer's own pixels, composited over the design
 *   beneath (a translucent or erased layer, or any live eraser);
 * - `none`: an eraser with nothing of its own to erase;
 * - `full`: anything else, drawn by `rasterizeLayers` every frame.
 */
type LivePlan =
  | { kind: 'full' }
  | { kind: 'over' }
  | { kind: 'none' }
  | { kind: 'isolated'; index: number; layer: PaintLayer; opacity: number }

function touchesPanel({ layer, panel }: { layer: DesignLayer; panel: Stroke['panel'] }) {
  if (layer.kind === 'paint') {
    return layer.strokes.some((stroke) => stroke.panel === panel)
  }

  return layer.kind === 'art' || layer.panel === panel
}

function livePlan({
  document,
  stroke,
  layerId,
}: {
  document: DesignDocument
  stroke: Stroke
  layerId: string | null | undefined
}): LivePlan {
  // Concept garments draw without panel clips, so order matters everywhere.
  if (!clipsPanels({ document }) || stroke.tool === 'fill' || layerId === undefined) {
    return { kind: 'full' }
  }

  const index = layerId === null
    ? -1
    : document.layers.findIndex((layer) => layer.kind === 'paint' && layer.visible && layer.id === layerId)

  if (index < 0) {
    return stroke.tool === 'eraser' ? { kind: 'none' } : { kind: 'over' }
  }

  // Panels never overlap, so only what is drawn later on the same panel can
  // cover the stroke; then nothing can be cached beneath it.
  if (document.layers.slice(index + 1).some((layer) => layer.visible && touchesPanel({ layer, panel: stroke.panel }))) {
    return { kind: 'full' }
  }

  const layer = document.layers[index] as PaintLayer
  const opacity = paintOpacity({ layer })

  if (drawsDirect({ opacity, strokes: [...layer.strokes, stroke] })) {
    return { kind: 'over' }
  }

  // The layer is composited over its whole region; one panel keeps that exact.
  if (layer.strokes.some((own) => own.panel !== stroke.panel)) {
    return { kind: 'full' }
  }

  return { kind: 'isolated', index, layer, opacity }
}

type LiveCache = {
  key: readonly unknown[]
  plan: LivePlan
  base: AtlasBuffer
  own: AtlasBuffer | null
  /** The frame handed out last, reused: only `restore` is put back from `base` (and `own`) each frame. */
  out: AtlasBuffer | null
  ownOut: AtlasBuffer | null
  /** The pixels the last frame drew over `base`; null before the first frame. */
  drawn: Region | null
}

/**
 * A live atlas frame. `dirty`, when present, bounds every pixel that differs
 * from the frame this function returned last time (end-exclusive); absent,
 * any pixel may have changed. The buffer is reused between frames, so read
 * it before the next call.
 */
export type LiveAtlasBuffer = AtlasBuffer & { dirty?: Region }

function regionUnion(a: Region | null, b: Region | null): Region | null {
  if (!a) return b
  if (!b) return a
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }
}

/** Copies `region` of `source` over the same pixels of `dest` (same size buffers). */
function restoreRegion({ dest, source, region }: { dest: AtlasBuffer; source: AtlasBuffer; region: Region }) {
  const rowBytes = dest.width * 4

  for (let row = region.y0; row < region.y1; row += 1) {
    const start = row * rowBytes + region.x0 * 4
    const end = row * rowBytes + region.x1 * 4
    dest.pixels.set(source.pixels.subarray(start, end), start)
  }
}

/**
 * Every pixel `drawStroke` can write for `stroke` into a buffer clipped to
 * `clip`, end-exclusive: each point's pixel, grown by the widest dab
 * (full pressure) and a pixel to spare. Dabs between two points lie
 * between their pixels, so the points alone bound them.
 */
function strokePixelBox({ buffer, stroke, clip }: { buffer: AtlasBuffer; stroke: Stroke; clip: Region }): Region | null {
  if (stroke.points.length === 0) {
    return null
  }

  const reach = Math.max(1, Math.ceil(stroke.width * 1.25 * buffer.width)) + 1
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity

  for (const point of stroke.points) {
    const { u, v } = panelPointToUv({ rects: buffer.panelUv, panel: stroke.panel, x: point.x, y: point.y })
    const { column, row } = atlasPixelForUv({ u, v, width: buffer.width, height: buffer.height })
    x0 = Math.min(x0, column - reach)
    y0 = Math.min(y0, row - reach)
    x1 = Math.max(x1, column + reach + 1)
    y1 = Math.max(y1, row + reach + 1)
  }

  const box = { x0: Math.max(x0, clip.x0), y0: Math.max(y0, clip.y0), x1: Math.min(x1, clip.x1), y1: Math.min(y1, clip.y1) }
  return box.x1 > box.x0 && box.y1 > box.y0 ? box : null
}

function growRegion({ buffer, region, by }: { buffer: AtlasBuffer; region: Region; by: number }): Region {
  return {
    x0: Math.max(0, region.x0 - by),
    y0: Math.max(0, region.y0 - by),
    x1: Math.min(buffer.width, region.x1 + by),
    y1: Math.min(buffer.height, region.y1 + by),
  }
}

function sameKey({ a, b }: { a: readonly unknown[]; b: readonly unknown[] }) {
  return a.length === b.length && a.every((value, index) => Object.is(value, b[index]))
}

function intersectRegion(a: Region, b: Region): Region | null {
  const region = { x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) }
  return region.x1 > region.x0 && region.y1 > region.y0 ? region : null
}

/**
 * Every pixel `drawGraphicMark` can write for `layer`, end-exclusive and
 * generous: the turned box `blitBuffer` visits (it holds the unturned one
 * too), with two pixels to spare for rounding.
 */
function graphicPixelBox({ buffer, layer }: { buffer: AtlasBuffer; layer: Extract<DesignLayer, { kind: 'graphic' }> }): Region {
  const origin = panelPointToUv({ rects: buffer.panelUv, panel: layer.panel, x: layer.x, y: layer.y })
  const pixel = atlasPixelForUv({ u: origin.u, v: origin.v, width: buffer.width, height: buffer.height })
  const box = imageBox({ scale: layer.scale, scaleY: layer.scaleY ?? layer.scale, aspect: layer.aspect ?? 1 })
  const width = Math.max(12, Math.round(box.width * buffer.width))
  const height = Math.max(12, Math.round(box.height * buffer.width))
  const stretchY = layer.surface?.stretchY ?? 1
  const pad = Math.ceil((Math.hypot(width, height * Math.max(1, stretchY)) / 2) * Math.max(1, stretchY)) + 2

  return { x0: Math.floor(pixel.column - pad), y0: Math.floor(pixel.row - pad), x1: Math.ceil(pixel.column + pad) + 1, y1: Math.ceil(pixel.row + pad) + 1 }
}

/** The pixels a mark can change: a graphic's own box, anything else its whole panel. */
function markPixelBox({ buffer, layer }: { buffer: AtlasBuffer; layer: MarkLayer }): Region | null {
  if (!layer.visible) {
    return null
  }

  const panel = panelPixelBox({ buffer, panel: layer.panel })
  return layer.kind === 'graphic' ? intersectRegion(panel, graphicPixelBox({ buffer, layer })) : panel
}

function isMark(layer: DesignLayer | undefined): layer is MarkLayer {
  return layer?.kind === 'text' || layer?.kind === 'graphic' || layer?.kind === 'pattern' || layer?.kind === 'fill'
}

/**
 * The one layer that differs between two documents, by reference: its index,
 * `'same'` when nothing does, or null when anything else changed (another
 * field, the layer count, two layers, or the layer's id).
 */
function changedLayer({ before, after }: { before: DesignDocument; after: DesignDocument }): number | 'same' | null {
  if (before === after) {
    return 'same'
  }

  const keys = new Set([...Object.keys(before), ...Object.keys(after)] as Array<keyof DesignDocument>)

  for (const key of keys) {
    if (key !== 'layers' && !Object.is(before[key], after[key])) {
      return null
    }
  }

  if (before.layers.length !== after.layers.length) {
    return null
  }

  let changed: number | 'same' = 'same'

  for (let index = 0; index < after.layers.length; index += 1) {
    if (before.layers[index] === after.layers[index]) {
      continue
    }

    if (changed !== 'same' || before.layers[index]!.id !== after.layers[index]!.id) {
      return null
    }

    changed = index
  }

  return changed
}

/**
 * A mark being moved, resized or restyled (a drag, 5 Dec): `below` is the
 * design without it and without what lies over it on its panel, drawn
 * once; each frame puts back only the pixels the mark covered or covers
 * now, from there, and draws it and those layers again over just them.
 */
type MarkEdit = {
  index: number
  id: string
  panel: Stroke['panel']
  /** The layers drawn over the mark on its panel, in order. */
  over: DesignLayer[]
  below: AtlasBuffer
}

type EditCache = {
  inputs: readonly unknown[]
  document: DesignDocument
  /** The frame handed out last, redrawn in place. */
  out: AtlasBuffer
  edit: MarkEdit | null
}

/** Whether `layer` can be drawn again over part of a panel by clipping alone: a paint layer drawn on its own and composited cannot. */
function redrawsClipped(layer: DesignLayer) {
  return layer.kind !== 'paint' || drawsDirect({ opacity: paintOpacity({ layer }), strokes: layer.strokes })
}

function planMarkEdit({
  document,
  index,
  before,
  raster,
}: {
  document: DesignDocument
  index: number
  before: DesignLayer
  raster: Omit<RasterInput, 'document'>
}): MarkEdit | null {
  const layer = document.layers[index]

  if (!clipsPanels({ document }) || !isMark(layer) || !isMark(before) || before.panel !== layer.panel) {
    return null
  }

  const over = document.layers.filter((other, at) => at > index && other.visible && touchesPanel({ layer: other, panel: layer.panel }))

  if (!over.every(redrawsClipped)) {
    return null
  }

  const skip = new Set<DesignLayer>([layer, ...over])
  const below = rasterizeLayers({ ...raster, roundSeams: false, document: { ...document, layers: document.layers.filter((other) => !skip.has(other)) } })
  return { index, id: layer.id, panel: layer.panel, over, below }
}

/** Draws `layers` again, in order, over only `region` of `buffer`. */
function redrawRegion({
  buffer,
  region,
  layers,
  roundSeams,
  images,
  pendingText,
}: {
  buffer: AtlasBuffer
  region: Region
  layers: ReadonlyArray<DesignLayer>
  /** The whole design's layers, whose graphics may reach round a seam into the region. */
  roundSeams: ReadonlyArray<DesignLayer>
  images?: Record<string, AtlasBuffer>
  pendingText: PendingText
}) {
  const within = (panel: Stroke['panel']) => {
    const clip = intersectRegion(panelPixelBox({ buffer, panel }), region)
    return clip ? { ...buffer, clip } : null
  }

  for (const layer of layers) {
    if (!layer.visible) {
      continue
    }

    if (layer.kind === 'art') {
      const image = images?.[layer.src]

      if (image) {
        drawArtLayer({ buffer: { ...buffer, clip: region }, image })
      }
      continue
    }

    if (layer.kind === 'paint') {
      for (const stroke of layer.strokes) {
        const target = within(stroke.panel)

        if (target) {
          drawStroke({ buffer: target, stroke })
        }
      }
      continue
    }

    const target = within(layer.panel)

    if (target) {
      drawMark({ buffer: target, layer, images, pendingText })
    }
  }

  // The design's graphics that reach round a side seam lie over everything there.
  drawRoundSeams({ buffer, layers: roundSeams, images, region })
}

/**
 * The next frame of a design in which one mark changed since `cache`'s,
 * redrawn in place over the pixels it covered and covers now, or null
 * when that can't be drawn exactly this way.
 */
function redrawChangedMark({
  cache,
  document,
  index,
  raster,
}: {
  cache: EditCache
  document: DesignDocument
  index: number
  raster: Omit<RasterInput, 'document'>
}): LiveAtlasBuffer | null {
  const before = cache.document.layers[index]!
  const layer = document.layers[index]!
  const edit =
    cache.edit && cache.edit.index === index && cache.edit.id === layer.id && isMark(layer) && layer.panel === cache.edit.panel
      ? cache.edit
      : planMarkEdit({ document, index, before, raster })

  if (!edit || !isMark(before) || !isMark(layer)) {
    return null
  }

  const { out } = cache
  // A graphic reaching round a side seam also changes the other side's
  // pixels, beside the seam: those are redrawn too, wraps on top as a full
  // redraw draws them. (One box round both: the cache restores a box.)
  const roundSeam = (mark: MarkLayer) =>
    mark.kind === 'graphic'
      ? drawAcrossSideSeam({ buffer: out, layer: mark, measure: true, placement: graphicPlacement({ buffer: out, layer: mark, image: graphicImage({ layer: mark, images: raster.images }) }) })
      : null
  const round = regionUnion(roundSeam(before), roundSeam(layer))
  const region = regionUnion(regionUnion(markPixelBox({ buffer: out, layer: before }), markPixelBox({ buffer: out, layer })), round)
  cache.document = document
  cache.edit = edit

  if (!region) {
    return { ...out, dirty: { x0: 0, y0: 0, x1: 0, y1: 0 } }
  }

  restoreRegion({ dest: out, source: edit.below, region })
  redrawRegion({ buffer: out, region, layers: [layer, ...edit.over], roundSeams: document.layers, images: raster.images, pendingText: raster.pendingText ?? 'fallback' })
  // A band pixel copies its nearest edge pixel, so only band pixels within
  // the bleed radius of the redrawn ones can change.
  const reach = growRegion({ buffer: out, region, by: bleedRadius({ width: out.width }) })
  const other = ACROSS_SIDE_SEAM[edit.panel]
  bleedPanels({ buffer: out, panels: round && other ? [edit.panel, other] : [edit.panel], within: reach })
  return { ...out, dirty: reach }
}

/**
 * Draws the design with a live stroke, as `rasterizeLayers` does, pixel for
 * pixel, without redrawing the whole design for every point: what lies under
 * the stroke is drawn once at pen-down and reused while the stroke grows.
 * The stroke itself is redrawn whole each frame, because stamping only its
 * new points would composite overlapping dots twice.
 *
 * Each view keeps its own instance, since they differ in `pendingText`.
 * `fontVersion` must change whenever a text face finishes loading.
 */
export function createLiveAtlas() {
  let cache: LiveCache | null = null
  let edits: EditCache | null = null

  return function renderLive(input: RasterInput & { fontVersion?: unknown }): LiveAtlasBuffer {
    const { fontVersion, ...raster } = input
    const { document, extraStroke, extraStrokeLayerId, images, pendingText = 'fallback' } = raster
    const width = raster.width ?? ATLAS_SIZE
    const height = raster.height ?? ATLAS_SIZE

    if (!extraStroke) {
      cache = null
      // One mark changed since the last frame (a drag, a restyle): only what
      // it covered and covers now is drawn again, over the same buffer.
      const inputs = [images, pendingText, width, height, fontVersion]
      const changed = edits && sameKey({ a: edits.inputs, b: inputs }) ? changedLayer({ before: edits.document, after: document }) : null

      if (edits && changed === 'same') {
        return { ...edits.out, dirty: { x0: 0, y0: 0, x1: 0, y1: 0 } }
      }

      const next = edits && typeof changed === 'number' ? redrawChangedMark({ cache: edits, document, index: changed, raster: { ...raster, pendingText } }) : null

      if (next) {
        return next
      }

      const out = rasterizeLayers(raster)
      edits = { inputs, document, out, edit: null }
      return out
    }

    edits = null

    const key = [
      document,
      images,
      pendingText,
      width,
      height,
      fontVersion,
      extraStrokeLayerId,
      extraStroke.panel,
      extraStroke.tool,
    ]

    if (!cache || !sameKey({ a: cache.key, b: key })) {
      const plan = livePlan({ document, stroke: extraStroke, layerId: extraStrokeLayerId })

      if (plan.kind === 'full') {
        cache = null
        return rasterizeLayers(raster)
      }

      const shared = { images, pendingText, width, height }
      let own: AtlasBuffer | null = null
      let base: AtlasBuffer

      if (plan.kind === 'isolated') {
        base = rasterizeLayers({
          ...shared,
          document: { ...document, layers: document.layers.filter((_, index) => index !== plan.index) },
        })
        own = createAtlasBuffer({ width, height, panelUv: document.panelUv })

        for (const stroke of plan.layer.strokes) {
          drawStroke({ buffer: clipToPanel({ buffer: own, panel: stroke.panel }), stroke })
        }
      } else {
        base = rasterizeLayers({ ...shared, document })
      }

      cache = { key, plan, base, own, out: null, ownOut: null, drawn: null }
    }

    const live = cache
    const { plan, base, own } = live
    // The first frame copies the cache whole; later ones put back only what
    // the last frame drew over it. A stroke only grows, so what it covers
    // now holds what it covered then.
    const fresh = !live.out
    const out = live.out ?? copyBuffer({ buffer: base })
    live.out = out
    const panelClip = panelPixelBox({ buffer: out, panel: extraStroke.panel })
    let drawn: Region | null = null

    if (plan.kind === 'over') {
      drawn = strokePixelBox({ buffer: out, stroke: extraStroke, clip: panelClip })
      const restore = regionUnion(live.drawn, drawn)

      if (!fresh && restore) {
        restoreRegion({ dest: out, source: base, region: restore })
      }

      drawStroke({ buffer: clipToPanel({ buffer: out, panel: extraStroke.panel }), stroke: extraStroke })
    }

    if (plan.kind === 'isolated' && own) {
      const layerOwn = live.ownOut ?? copyBuffer({ buffer: own })
      const ownDrawn = strokePixelBox({ buffer: layerOwn, stroke: extraStroke, clip: panelClip })

      if (live.ownOut && ownDrawn) {
        restoreRegion({ dest: layerOwn, source: own, region: ownDrawn })
      }

      live.ownOut = layerOwn
      drawStroke({ buffer: clipToPanel({ buffer: layerOwn, panel: extraStroke.panel }), stroke: extraStroke })
      const region = paintRegion({ document, buffer: out, strokes: [...plan.layer.strokes, extraStroke] })
      drawn = region

      if (!fresh && live.drawn) {
        restoreRegion({ dest: out, source: base, region: regionUnion(live.drawn, region)! })
      }

      if (region) {
        compositeRegion({ dest: out, source: layerOwn, region, opacity: plan.opacity })
      }
    }

    // Only the stroke's panel changed, and only ink that reaches its rim
    // changes the edge pixels the bleed copies; elsewhere the band from the
    // cached compile still holds, so a live stroke skips the work. An
    // isolated layer is drawn back over a base compiled without it, so its
    // own strokes on the panel count too.
    const layerAtRim =
      plan.kind === 'isolated' &&
      plan.layer.strokes.some((stroke) => stroke.panel === extraStroke.panel && strokeReachesRim({ buffer: out, stroke }))

    if (layerAtRim || strokeReachesRim({ buffer: out, stroke: extraStroke })) {
      // A band pixel copies its nearest edge pixel, so only band pixels within
      // the bleed radius of what was drawn (this frame or the last, which may
      // have been put back) can change. The first frame bleeds the whole band.
      const reach = drawn ? growRegion({ buffer: out, region: regionUnion(live.drawn, drawn)!, by: bleedRadius({ width: out.width }) }) : null
      bleedPanels({ buffer: out, panels: [extraStroke.panel], ...(reach && !fresh ? { within: reach } : {}) })

      if (drawn) {
        drawn = growRegion({ buffer: out, region: drawn, by: bleedRadius({ width: out.width }) })
      }
    }

    const dirty = fresh ? undefined : (regionUnion(live.drawn, drawn) ?? { x0: 0, y0: 0, x1: 0, y1: 0 })
    live.drawn = regionUnion(live.drawn, drawn)
    return dirty ? { ...out, dirty } : out
  }
}

export function bakePublishedArt({
  document: designDocument,
  images,
}: {
  document: DesignDocument
  images?: Record<string, AtlasBuffer>
}) {
  if (typeof globalThis.document === 'undefined') {
    return ''
  }

  for (const size of [512, 256, 160]) {
    const buffer = rasterizeLayers({
      document: designDocument,
      width: size,
      height: size,
      images,
    })
    const canvas = globalThis.document.createElement('canvas')
    canvas.width = buffer.width
    canvas.height = buffer.height
    const context = canvas.getContext('2d')

    if (!context) {
      continue
    }

    context.putImageData(
      new ImageData(
        new Uint8ClampedArray(buffer.pixels),
        buffer.width,
        buffer.height,
      ),
      0,
      0,
    )

    for (const type of ['image/webp', 'image/png'] as const) {
      const dataUrl =
        type === 'image/webp'
          ? canvas.toDataURL(type, 0.82)
          : canvas.toDataURL(type)

      if (
        isSafeDataImage({ dataUrl, maxChars: MAX_ART_MAP_CHARS }) &&
        dataUrl.startsWith(`data:${type}`)
      ) {
        return dataUrl
      }
    }
  }

  return ''
}

export function atlasPixelAtPanel({
  buffer,
  panel,
  x,
  y,
}: {
  buffer: AtlasBuffer
  panel: DesignDocument['layers'][number] extends never ? never : Stroke['panel']
  x: number
  y: number
}) {
  const uv = panelPointToUv({ panel, x, y, rects: buffer.panelUv })
  const { index } = atlasPixelForUv({
    u: uv.u,
    v: uv.v,
    width: buffer.width,
    height: buffer.height,
  })

  return {
    r: buffer.pixels[index] ?? 0,
    g: buffer.pixels[index + 1] ?? 0,
    b: buffer.pixels[index + 2] ?? 0,
    a: buffer.pixels[index + 3] ?? 0,
  }
}

export function atlasBufferToDataUrl({
  buffer,
}: {
  buffer: AtlasBuffer
}) {
  if (typeof document === 'undefined') {
    return ''
  }

  const canvas = document.createElement('canvas')
  canvas.width = buffer.width
  canvas.height = buffer.height
  const context = canvas.getContext('2d')

  if (!context) {
    return ''
  }

  context.putImageData(
    new ImageData(
      new Uint8ClampedArray(buffer.pixels),
      buffer.width,
      buffer.height,
    ),
    0,
    0,
  )

  return canvas.toDataURL('image/png')
}

export function paintOverCloth({
  cloth,
  ink,
}: {
  cloth: { r: number; g: number; b: number }
  ink: { r: number; g: number; b: number; a: number }
}) {
  const alpha = ink.a / 255

  return {
    r: Math.round(ink.r * alpha + cloth.r * (1 - alpha)),
    g: Math.round(ink.g * alpha + cloth.g * (1 - alpha)),
    b: Math.round(ink.b * alpha + cloth.b * (1 - alpha)),
  }
}

/** The base's own colours, kept per base and panel layout (`baseColorSampler`). */
const BASE_SAMPLES = new Map<string, AtlasBuffer>()
/** How finely the base is sampled for unprinted trim: a colour per few millimetres. */
const BASE_SAMPLE_SIZE = 256

/**
 * The colour a gradient or blend base draws at a print UV, without any
 * print, text or graphic over it: for trim the print never reaches (the
 * tee's neck rib, `tintUnprinted` in `apply-ink.ts`), so it follows the
 * base, not a mark at the neckline. Null for any other base.
 */
export function baseColorSampler({ document }: { document: DesignDocument }): ((u: number, v: number) => readonly [number, number, number] | null) | null {
  const fills = document.layers.filter((layer) => layer.kind === 'pattern' && layer.id.startsWith('base-fill-') && layer.gradient && layer.visible)

  if (fills.length === 0) {
    return null
  }

  const key = JSON.stringify([document.modelSrc ?? null, document.panelUv ?? null, fills])
  let buffer = BASE_SAMPLES.get(key)

  if (!buffer) {
    buffer = rasterizeLayers({ document: { ...document, layers: fills }, width: BASE_SAMPLE_SIZE, height: BASE_SAMPLE_SIZE })
    BASE_SAMPLES.set(key, buffer)

    if (BASE_SAMPLES.size > 4) {
      BASE_SAMPLES.delete(BASE_SAMPLES.keys().next().value!)
    }
  }

  const sampled = buffer
  return (u, v) => {
    const { index } = atlasPixelForUv({ u, v, width: sampled.width, height: sampled.height })
    return sampled.pixels[index + 3]! > 0 ? [sampled.pixels[index]!, sampled.pixels[index + 1]!, sampled.pixels[index + 2]!] : null
  }
}
