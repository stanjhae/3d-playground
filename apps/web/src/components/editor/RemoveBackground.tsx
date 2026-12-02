import { useEffect, useRef, useState } from 'react'

import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { uploadAsset } from '../../lib/flp-api/assets'
import { encodePng, imagePixels, loadImage } from '../../lib/image-canvas'
import { type Pixels, TOLERANCE_RANGE, removeBackground } from '../../lib/remove-background'
import { chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'
import { announce } from '../../lib/studio-announcer'

/** The preview is worked out small, so the slider answers at once. */
const PREVIEW_SIDE = 240
/** Less than this cleared means the edges weren't one plain colour. */
const NOTHING_REMOVED = 0.005

/**
 * Remove background (uploads, roadmap): a flood fill from the edges takes
 * away the plain colour round the artwork, previewed as the tolerance
 * changes. Applying stores the result as a new PNG upload and points the
 * image at it in one undo step; the original upload is untouched, so Undo
 * brings it straight back. Loaded only when opened.
 */
export default function RemoveBackground({
  layerId,
  src,
  name,
  onClose,
}: {
  layerId: string
  src: string
  name: string
  onClose: () => void
}) {
  const replaceUploadedImage = useEditorStore((state) => state.replaceUploadedImage)
  const [tolerance, setTolerance] = useState<number>(TOLERANCE_RANGE.initial)
  const [preview, setPreview] = useState<Pixels | null>(null)
  const [status, setStatus] = useState<'idle' | 'working' | 'failed'>('idle')
  const [message, setMessage] = useState<string | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    let live = true

    void loadImage({ src })
      .then((image) => {
        if (live) {
          setPreview(imagePixels({ image, maxSide: PREVIEW_SIDE }))
        }
      })
      .catch(() => {
        if (live) {
          setStatus('failed')
          setMessage('This image could not be read. Try again.')
        }
      })

    return () => {
      live = false
    }
  }, [src])

  useEffect(() => {
    const canvas = canvasRef.current

    if (!preview || !canvas) {
      return
    }

    const result = removeBackground({ pixels: preview, tolerance })
    canvas.width = result.pixels.width
    canvas.height = result.pixels.height
    canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(result.pixels.data), result.pixels.width, result.pixels.height), 0, 0)
  }, [preview, tolerance])

  async function apply() {
    setStatus('working')
    setMessage(null)

    try {
      const image = await loadImage({ src })
      const result = removeBackground({ pixels: imagePixels({ image }), tolerance })

      if (result.removed < NOTHING_REMOVED) {
        setStatus('failed')
        setMessage('No plain background was found at the edges. Try a higher tolerance.')
        return
      }

      const encoded = await encodePng({ pixels: result.pixels })
      const uploaded = await uploadAsset({ file: encoded.blob })

      if (!uploaded.ok) {
        setStatus('failed')
        setMessage(uploaded.code === 'account-changed' ? null : `Couldn’t save the result: ${uploaded.message}`)
        return
      }

      // The bytes are already here: draw them without fetching them back.
      const placed = replaceUploadedImage({ layerId, assetId: uploaded.data.assetId, src: URL.createObjectURL(encoded.blob) })

      if (!placed) {
        setStatus('failed')
        setMessage('The image changed while this was working. Try again.')
        return
      }

      announce({ message: `Background removed from ${name}. Undo brings back the original.` })
      onClose()
    } catch (error) {
      setStatus('failed')
      setMessage(error instanceof Error && error.message.includes('10 MB') ? 'The result is too large to save.' : 'Couldn’t remove the background. Try again.')
    }
  }

  const working = status === 'working'

  return (
    <div role="group" aria-label={`Remove background of ${name}`} className="flex flex-col gap-2">
      <div
        className="flex items-center justify-center rounded-lg border border-flv-line p-2"
        // A chequerboard shows what will be see-through.
        style={{ backgroundImage: 'repeating-conic-gradient(#e6e6e6 0 25%, #ffffff 0 50%)', backgroundSize: '16px 16px' }}
      >
        <canvas ref={canvasRef} role="img" aria-label="Preview with the background removed" className="max-h-40 max-w-full" />
      </div>
      <label className="flex flex-col gap-1">
        <span className="flex items-center justify-between font-body text-xs font-medium text-flv-ink">
          Tolerance
          <span className="font-normal text-flv-muted">{Math.round(tolerance * 100)}%</span>
        </span>
        <input
          type="range"
          min={TOLERANCE_RANGE.min}
          max={TOLERANCE_RANGE.max}
          step={TOLERANCE_RANGE.step}
          value={tolerance}
          disabled={working}
          aria-label="Background tolerance"
          aria-describedby={`${layerId}-tolerance-help`}
          className="accent-[var(--color-flv-accent)]"
          onChange={(event) => setTolerance(Number(event.target.value))}
        />
        <span id={`${layerId}-tolerance-help`} className={chromeMutedClass()}>
          Higher takes away more shades near the edge colour.
        </span>
      </label>
      <p className={chromeMutedClass()}>Saved as a new image. Your original upload is kept: Undo brings it back.</p>
      {message ? (
        <p role="alert" className="font-body text-xs text-flv-accent">
          {message}
        </p>
      ) : null}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={working || !preview}
          onClick={() => void apply()}
          className={cn('min-h-11 flex-1 border border-flv-accent px-3 text-flv-accent disabled:opacity-50', chromeTextClass())}
        >
          {working ? 'Removing…' : 'Remove background'}
        </button>
        <button
          type="button"
          disabled={working}
          onClick={onClose}
          className={cn('min-h-11 flex-1 border border-flv-line px-3 text-flv-muted hover:text-flv-accent disabled:opacity-50', chromeTextClass())}
        >
          Cancel
        </button>
      </div>
    </div>
  )
}
