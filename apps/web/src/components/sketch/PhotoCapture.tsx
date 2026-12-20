import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react'

import type { CaptureRequest } from '../../lib/capture/capture'
import { capture, decodePhoto, pictureUrl } from '../../lib/capture/client'
import type { Pt, Rgba } from '../../lib/capture/rectify'
import { PAPERS, type PaperSize } from '../../lib/capture/sheet'
import { cn } from '../../lib/cn'
import type { SketchPoint } from '../../lib/sketch/path'
import { chromeKickerClass, chromeMutedClass } from '../../lib/studio-chrome'

/**
 * "Use a photo" in Draw a garment (behind `VITE_FLP_PAPER_CAPTURE`): reads
 * the photo in the trace worker. On the sketch sheet its markers place it;
 * on any other paper (or when they're out of view) the person drags the
 * four corners onto the page's and says which paper it is. The traced
 * outline and the flattened picture go back to the studio. The photo stays
 * in this browser and is not kept.
 */

export type Traced = {
  /** The flattened drawing, an object URL the studio revokes. */
  href: string
  width: number
  height: number
  /** Drawing millimetres: from the picture's top-left, x right, y up. */
  outline: SketchPoint[]
  markers: number | null
}

type State =
  | { kind: 'reading'; note: string }
  | { kind: 'corners'; image: Rgba; url: string; corners: Pt[]; paper: PaperSize; message: string | null }
  | { kind: 'failed'; message: string }

const quietButton =
  'inline-flex min-h-11 items-center justify-center border border-flv-line bg-white px-3 font-body text-sm font-medium text-flv-ink hover:border-flv-ink disabled:opacity-40'

const CORNER_LABELS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'] as const

function startingCorners(image: Rgba): Pt[] {
  const x = image.width * 0.12
  const y = image.height * 0.1
  return [
    [x, y],
    [image.width - x, y],
    [image.width - x, image.height - y],
    [x, image.height - y],
  ]
}

function Corners({ state, onMove }: { state: Extract<State, { kind: 'corners' }>; onMove: (corners: Pt[]) => void }) {
  const svg = useRef<SVGSVGElement>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  const { image, corners } = state
  // Handles stay a finger's size whatever the photo's.
  const r = Math.max(image.width, image.height) / 45

  const toImage = (event: PointerEvent): Pt => {
    const matrix = svg.current!.getScreenCTM()!.inverse()
    const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix)
    return [Math.min(image.width, Math.max(0, at.x)), Math.min(image.height, Math.max(0, at.y))]
  }

  const onKey = (event: KeyboardEvent, index: number) => {
    const step = (event.shiftKey ? 0.02 : 0.004) * Math.max(image.width, image.height)
    const moves: Record<string, Pt> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    const move = moves[event.key]

    if (move) {
      event.preventDefault()
      onMove(corners.map((corner, at) => (at === index ? [corner[0] + move[0], corner[1] + move[1]] : corner)))
    }
  }

  return (
    <svg
      ref={svg}
      viewBox={`0 0 ${image.width} ${image.height}`}
      preserveAspectRatio="xMidYMid meet"
      className="h-full w-full touch-none select-none"
      data-testid="photo-corners"
      onPointerMove={(event) => {
        if (dragging !== null) {
          const at = toImage(event)
          onMove(corners.map((corner, index) => (index === dragging ? at : corner)))
        }
      }}
      onPointerUp={() => setDragging(null)}
      onPointerCancel={() => setDragging(null)}
    >
      <image href={state.url} x={0} y={0} width={image.width} height={image.height} preserveAspectRatio="none" />
      <polygon points={corners.map(([x, y]) => `${x},${y}`).join(' ')} fill="rgba(224, 20, 31, 0.08)" stroke="#e0141f" strokeWidth={r / 5} />
      {corners.map(([x, y], index) => (
        <circle
          key={CORNER_LABELS[index]}
          cx={x}
          cy={y}
          r={r}
          fill="rgba(255,255,255,0.7)"
          stroke="#e0141f"
          strokeWidth={r / 4}
          role="button"
          tabIndex={0}
          aria-label={`The page’s ${CORNER_LABELS[index]} corner. Drag it, or use the arrow keys.`}
          data-photo-corner={index}
          // Focused: a black ring on a solid white disc, which shows on a photo of any colour.
          className="cursor-grab outline-none focus-visible:fill-white focus-visible:stroke-black"
          onPointerDown={(event) => {
            svg.current!.setPointerCapture(event.pointerId)
            setDragging(index)
          }}
          onKeyDown={(event) => onKey(event, index)}
        />
      ))}
    </svg>
  )
}

export default function PhotoCapture({ file, onTraced, onCancel }: { file: File; onTraced: (traced: Traced) => void; onCancel: () => void }) {
  const [state, setState] = useState<State>({ kind: 'reading', note: 'Reading your photo…' })
  const live = useRef(true)
  const urls = useRef<string[]>([])

  const run = async (request: CaptureRequest, onMissingMarkers?: (image: Rgba) => Promise<void>) => {
    const result = await capture(request)

    if (!live.current) {
      return
    }

    if (result.ok) {
      const href = await pictureUrl(result.picture)
      onTraced({ href, width: result.width, height: result.height, outline: result.outline, markers: result.markers })
      return
    }

    if (result.code === 'no-markers' && onMissingMarkers) {
      await onMissingMarkers(request.image)
      return
    }

    if (request.kind === 'corners') {
      setState({ kind: 'corners', image: request.image, url: urls.current[0]!, corners: request.corners, paper: request.paper, message: result.message })
      return
    }

    setState({ kind: 'failed', message: result.message })
  }

  useEffect(() => {
    live.current = true
    const owned = urls.current

    void (async () => {
      try {
        const image = await decodePhoto(file)
        await run({ kind: 'sheet', image }, async (photo) => {
          const url = await pictureUrl(photo)
          owned.push(url)

          if (live.current) {
            setState({ kind: 'corners', image: photo, url, corners: startingCorners(photo), paper: 'a4', message: null })
          }
        })
      } catch {
        if (live.current) {
          setState({ kind: 'failed', message: 'We couldn’t open that photo. Try a JPEG or PNG taken with your camera.' })
        }
      }
    })()

    return () => {
      live.current = false
      owned.forEach((url) => URL.revokeObjectURL(url))
    }
    // `run` reads only refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file])

  return (
    <div className="absolute inset-0 z-10 flex flex-col bg-white" role="region" aria-label="Your photo" data-testid="photo-capture">
      {state.kind === 'corners' ? (
        <div className="relative min-h-0 flex-1 bg-flv-paper">
          <Corners state={state} onMove={(corners) => setState({ ...state, corners, message: null })} />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 items-center justify-center p-6">
          <p className={cn('max-w-sm text-center font-body text-sm', state.kind === 'failed' ? 'text-flv-accent' : 'text-flv-ink')} role={state.kind === 'failed' ? 'alert' : 'status'}>
            {state.kind === 'failed' ? state.message : state.note}
          </p>
        </div>
      )}

      <div className="flex flex-col gap-2 border-t border-flv-line p-3">
        {state.kind === 'corners' ? (
          <>
            <p className={chromeKickerClass()}>Place the page’s corners</p>
            <p className={chromeMutedClass()}>
              We couldn’t see the sketch sheet’s corner squares, so drag the four red handles onto the corners of the paper, and say which paper it is.
            </p>
            {state.message ? (
              <p role="alert" className="font-body text-sm text-flv-accent">
                {state.message}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <div role="radiogroup" aria-label="Paper" className="flex">
                {(Object.keys(PAPERS) as PaperSize[]).map((paper) => (
                  <button
                    key={paper}
                    type="button"
                    role="radio"
                    aria-checked={state.paper === paper}
                    className={cn(quietButton, state.paper === paper && 'border-flv-accent text-flv-accent')}
                    onClick={() => setState({ ...state, paper })}
                  >
                    {PAPERS[paper].label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="flv-cta inline-flex min-h-11 items-center justify-center px-4 font-body text-sm font-medium"
                onClick={() => {
                  const { image, corners, paper } = state
                  setState({ kind: 'reading', note: 'Tracing your drawing…' })
                  void run({ kind: 'corners', image, corners, paper }).catch(() => setState({ kind: 'failed', message: 'Tracing stopped. Try the photo again.' }))
                }}
              >
                Trace it
              </button>
              <button type="button" className={quietButton} onClick={onCancel}>
                Cancel
              </button>
            </div>
          </>
        ) : (
          <div className="flex justify-end">
            <button type="button" className={quietButton} onClick={onCancel}>
              {state.kind === 'failed' ? 'Close' : 'Cancel'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
