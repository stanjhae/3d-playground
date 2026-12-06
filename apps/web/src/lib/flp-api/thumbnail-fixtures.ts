/**
 * WebP containers built in code for the thumbnail tests: a real RIFF/WEBP
 * header and first chunk with the given size, then filler. The API reads
 * only the header (`webpSize`), so the bitstream needn't decode.
 */

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0))
const le32 = (value: number) => [value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255]
const le24 = (value: number) => [value & 255, (value >>> 8) & 255, (value >>> 16) & 255]

export function webpFixture({
  width,
  height,
  chunk = 'VP8L',
  animated = false,
  filler = 64,
}: {
  width: number
  height: number
  chunk?: 'VP8 ' | 'VP8L' | 'VP8X'
  animated?: boolean
  filler?: number
}) {
  let payload: number[]

  if (chunk === 'VP8L') {
    const w = width - 1
    const h = height - 1
    // 14 bits of width - 1, then 14 bits of height - 1, little-endian.
    const bits = (w | (h << 14)) >>> 0
    payload = [0x2f, ...le32(bits)]
  } else if (chunk === 'VP8 ') {
    // Frame tag (3 bytes), start code, then 14-bit width and height.
    payload = [0x50, 0x05, 0x00, 0x9d, 0x01, 0x2a, width & 255, (width >>> 8) & 0x3f, height & 255, (height >>> 8) & 0x3f]
  } else {
    payload = [animated ? 0x02 : 0x10, 0, 0, 0, ...le24(width - 1), ...le24(height - 1)]
  }

  payload = [...payload, ...new Array<number>(filler).fill(0)]
  const body = [...ascii(chunk), ...le32(payload.length), ...payload]
  return new Uint8Array([...ascii('RIFF'), ...le32(4 + body.length), ...ascii('WEBP'), ...body])
}

export function toBase64(bytes: Uint8Array) {
  let binary = ''

  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }

  return btoa(binary)
}
