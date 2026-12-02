/**
 * The file a cloud upload sends: PNG and JPEG as chosen, an SVG drawn to a
 * PNG first (the server stores no SVG; see svg-upload.ts). The drawing
 * code loads only when an SVG is picked. Used by the Upload tool and the
 * mood board, so both upload the same way.
 */
export async function uploadablePng({
  file,
}: {
  file: File
}): Promise<{ ok: true; file: Blob } | { ok: false; code: 'invalid'; message: string }> {
  if (file.type !== 'image/svg+xml' && !/\.svg$/i.test(file.name)) {
    return { ok: true, file }
  }

  const { rasteriseSvg } = await import('./svg-upload')
  const drawn = await rasteriseSvg({ file })
  return drawn.ok ? drawn : { ok: false, code: 'invalid', message: drawn.message }
}
