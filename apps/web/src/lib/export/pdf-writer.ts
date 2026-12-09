/**
 * Just enough PDF (1.4) for a tech pack: pages, Helvetica text, lines and
 * filled shapes, and JPEG pictures. Written here rather than taken from a
 * library: jsPDF is about 107 KiB gzip and pdf-lib about 200 KiB, and every
 * lazy chunk counts toward `scripts/budgets.json`, which had 14 KiB left
 * (M5). The two standard fonts need no embedding; text is WinAnsi, so a
 * character outside it prints as "?".
 *
 * Callers work in points from the page's top-left, y down, like a canvas.
 */

export const A4_LANDSCAPE = { width: 841.89, height: 595.28 } as const

/** One millimetre in points. */
export const PT_PER_MM = 72 / 25.4

/** Helvetica's advance widths for ASCII 32–126, in thousandths of the size (Adobe's AFM). */
const HELVETICA_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584,
  584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278,
  278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500,
  500, 334, 260, 334, 584,
]

/** Windows-1252 above Latin-1's range: what WinAnsiEncoding prints for these. */
const WIN_ANSI_EXTRA: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e,
  '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
}

/** A string as WinAnsi bytes: Latin-1 and Windows-1252 as they are, accents dropped where that helps, anything else "?". */
export function winAnsiBytes(text: string): number[] {
  const out: number[] = []

  for (const char of text) {
    const code = char.codePointAt(0)!

    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) {
      out.push(code)
    } else if (WIN_ANSI_EXTRA[char] !== undefined) {
      out.push(WIN_ANSI_EXTRA[char]!)
    } else {
      const plain = char.normalize('NFKD').replace(/[̀-ͯ]/g, '')
      const first = plain.codePointAt(0) ?? 0
      out.push(plain.length > 0 && first >= 0x20 && first <= 0x7e ? first : 0x3f)
    }
  }

  return out
}

/** How wide `text` sets in Helvetica at `size` points (bold is about 6% wider). */
export function textWidth({ text, size, bold = false }: { text: string; size: number; bold?: boolean }) {
  const units = winAnsiBytes(text).reduce((sum, byte) => sum + (byte >= 32 && byte <= 126 ? HELVETICA_WIDTHS[byte - 32]! : 556), 0)
  return (units * size * (bold ? 1.06 : 1)) / 1000
}

/** `text` cut with an ellipsis to fit `width`. */
export function fitText({ text, size, width, bold = false }: { text: string; size: number; width: number; bold?: boolean }) {
  if (textWidth({ text, size, bold }) <= width) {
    return text
  }

  let cut = [...text]

  while (cut.length > 0 && textWidth({ text: `${cut.join('')}…`, size, bold }) > width) {
    cut = cut.slice(0, -1)
  }

  return `${cut.join('').trimEnd()}…`
}

function pdfString(text: string) {
  return `(${winAnsiBytes(text)
    .map((byte) => (byte === 0x28 || byte === 0x29 || byte === 0x5c ? `\\${String.fromCharCode(byte)}` : byte > 0x7e ? `\\${byte.toString(8).padStart(3, '0')}` : String.fromCharCode(byte)))
    .join('')})`
}

const n = (value: number) => String(Math.round(value * 100) / 100)

/** `#rrggbb` as PDF's 0–1 components; black for anything else. */
export function rgb(hex: string): [number, number, number] {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())

  if (!match) {
    return [0, 0, 0]
  }

  const value = Number.parseInt(match[1]!, 16)
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255]
}

type Image = { bytes: Uint8Array; width: number; height: number }

export type TextOptions = { size?: number; bold?: boolean; color?: string; align?: 'left' | 'center' | 'right' }
export type StrokeOptions = { color?: string; width?: number; dash?: readonly number[] }

export class PdfPage {
  readonly ops: string[] = []
  readonly images = new Set<number>()

  constructor(
    readonly width: number,
    readonly height: number,
  ) {}

  private y(y: number) {
    return this.height - y
  }

  text(x: number, y: number, value: string, { size = 10, bold = false, color = '#1a1c22', align = 'left' }: TextOptions = {}) {
    const width = align === 'left' ? 0 : textWidth({ text: value, size, bold })
    const left = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x
    const [r, g, b] = rgb(color)
    // y is the baseline.
    this.ops.push(`BT /${bold ? 'F2' : 'F1'} ${n(size)} Tf ${n(r)} ${n(g)} ${n(b)} rg ${n(left)} ${n(this.y(y))} Td ${pdfString(value)} Tj ET`)
    return this
  }

  rect(x: number, y: number, width: number, height: number, { fill, stroke }: { fill?: string; stroke?: StrokeOptions } = {}) {
    this.ops.push('q')
    this.style({ fill, stroke })
    this.ops.push(`${n(x)} ${n(this.y(y + height))} ${n(width)} ${n(height)} re ${fill && stroke ? 'B' : fill ? 'f' : 'S'}`, 'Q')
    return this
  }

  /** A polyline, closed or not, stroked and/or filled. */
  path(points: readonly (readonly [number, number])[], { closed = false, fill, stroke }: { closed?: boolean; fill?: string; stroke?: StrokeOptions } = {}) {
    if (points.length < 2) {
      return this
    }

    this.ops.push('q')
    this.style({ fill, stroke })
    const moves = points.map(([x, y], index) => `${n(x)} ${n(this.y(y))} ${index === 0 ? 'm' : 'l'}`).join(' ')
    const paint = fill && stroke ? 'b' : fill ? 'f' : closed ? 's' : 'S'
    this.ops.push(`${moves} ${paint}`, 'Q')
    return this
  }

  line(x1: number, y1: number, x2: number, y2: number, stroke: StrokeOptions = {}) {
    return this.path(
      [
        [x1, y1],
        [x2, y2],
      ],
      { stroke },
    )
  }

  private style({ fill, stroke }: { fill?: string; stroke?: StrokeOptions }) {
    if (fill) {
      const [r, g, b] = rgb(fill)
      this.ops.push(`${n(r)} ${n(g)} ${n(b)} rg`)
    }

    if (stroke) {
      const [r, g, b] = rgb(stroke.color ?? '#1a1c22')
      this.ops.push(`${n(r)} ${n(g)} ${n(b)} RG ${n(stroke.width ?? 0.5)} w [${(stroke.dash ?? []).map(n).join(' ')}] 0 d 1 j`)
    }
  }

  /** A picture from `PdfDocument.addJpeg`, stretched to the box. */
  image(id: number, x: number, y: number, width: number, height: number) {
    this.images.add(id)
    this.ops.push(`q ${n(width)} 0 0 ${n(height)} ${n(x)} ${n(this.y(y + height))} cm /Im${id} Do Q`)
    return this
  }
}

export class PdfDocument {
  readonly pages: PdfPage[] = []
  private readonly jpegs: Image[] = []

  constructor(private readonly info: { title: string; creator?: string; date?: Date } = { title: '' }) {}

  addPage({ width = A4_LANDSCAPE.width, height = A4_LANDSCAPE.height }: { width?: number; height?: number } = {}) {
    const page = new PdfPage(width, height)
    this.pages.push(page)
    return page
  }

  /** A baseline JPEG (as a canvas writes it); its id for `PdfPage.image`. */
  addJpeg(image: Image) {
    this.jpegs.push(image)
    return this.jpegs.length - 1
  }

  /** The finished file. */
  toBytes(): Uint8Array {
    const encoder = new TextEncoder()
    const chunks: Uint8Array[] = []
    const offsets: number[] = []
    let length = 0
    const push = (chunk: string | Uint8Array) => {
      const bytes = typeof chunk === 'string' ? encoder.encode(chunk) : chunk
      chunks.push(bytes)
      length += bytes.length
    }
    // Object numbers: 1 catalog, 2 page tree, 3–4 fonts, 5 info, then images, then each page and its content.
    const imageBase = 6
    const pageBase = imageBase + this.jpegs.length
    const pageObject = (index: number) => pageBase + index * 2
    const object = (id: number, body: string | Uint8Array[]) => {
      offsets[id] = length
      push(`${id} 0 obj\n`)

      if (typeof body === 'string') {
        push(body)
      } else {
        body.forEach(push)
      }

      push('\nendobj\n')
    }

    // The header's second line marks the file as binary.
    push('%PDF-1.4\n')
    push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]))
    object(1, '<< /Type /Catalog /Pages 2 0 R >>')
    object(2, `<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map((_, index) => `${pageObject(index)} 0 R`).join(' ')}] >>`)
    object(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
    object(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
    const date = this.info.date ?? new Date()
    const stamp = `D:${date.toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z`
    object(5, `<< /Title ${pdfString(this.info.title)} /Creator ${pdfString(this.info.creator ?? 'Fashion Leader Vote')} /CreationDate (${stamp}) >>`)

    this.jpegs.forEach((image, index) => {
      object(imageBase + index, [
        encoder.encode(
          `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.bytes.length} >>\nstream\n`,
        ),
        image.bytes,
        encoder.encode('\nendstream'),
      ])
    })

    this.pages.forEach((page, index) => {
      const xobjects = [...page.images].map((id) => `/Im${id} ${imageBase + id} 0 R`).join(' ')
      object(
        pageObject(index),
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(page.width)} ${n(page.height)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobjects ? ` /XObject << ${xobjects} >>` : ''} >> /Contents ${pageObject(index) + 1} 0 R >>`,
      )
      const content = encoder.encode(page.ops.join('\n'))
      object(pageObject(index) + 1, [encoder.encode(`<< /Length ${content.length} >>\nstream\n`), content, encoder.encode('\nendstream')])
    })

    const count = pageBase + this.pages.length * 2
    const xref = length
    push(`xref\n0 ${count}\n0000000000 65535 f \n`)

    for (let id = 1; id < count; id += 1) {
      push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`)
    }

    push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`)

    const out = new Uint8Array(length)
    let at = 0

    for (const chunk of chunks) {
      out.set(chunk, at)
      at += chunk.length
    }

    return out
  }
}

/** A `data:image/jpeg;base64,…` URL's bytes. */
export function jpegBytesOf(dataUrl: string): Uint8Array | null {
  const match = /^data:image\/jpeg;base64,(.*)$/.exec(dataUrl)

  if (!match) {
    return null
  }

  const binary = atob(match[1]!)
  const bytes = new Uint8Array(binary.length)

  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }

  return bytes
}

/** A baseline or progressive JPEG's own size, from its frame header; null when there is none. */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  let at = 2

  while (at + 9 < bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!
    const length = (bytes[at + 2]! << 8) | bytes[at + 3]!

    // SOF0 to SOF15, but not DHT (C4), JPG (C8) or DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (bytes[at + 5]! << 8) | bytes[at + 6]!, width: (bytes[at + 7]! << 8) | bytes[at + 8]! }
    }

    at += 2 + length
  }

  return null
}
