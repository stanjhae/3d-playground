import { useEditorStore } from '../../lib/editor-store'
import { garmentPanels } from '../../lib/garments'
import { announce } from '../../lib/studio-announcer'
import { type StarterDesign, startersFor } from '../../lib/starter-designs'
import { PREVIEW_SIZE, type StarterPreviewShape, outlinePath, starterPreviewShape } from '../../lib/starter-preview'
import { TEXT_FACE_CATALOGUE } from '../../lib/text-face-catalogue'

/** The tee's body in the preview, in its 48×48 box: where a panel's 0…1 lands. */
const BODY = { left: 16, top: 13, width: 16, height: 25 }
/** Text size per unit of scale and of panel width: 30 on the tee's 16-wide body. */
const TEXT_PER_WIDTH = 30 / BODY.width

/** The tee, cropped to the shirt so what is on it reads at this size. */
const TEE_VIEW_BOX = '7 8 34 31'
const TEE_PATH = 'M16 10 L8 16 L12 20 L16 16 L16 38 L32 38 L32 16 L36 20 L40 16 L32 10 L28 14 L20 14 Z'

/** The garment's outline and where a panel's 0…1 lands on it. */
function previewFrame({ shape }: { shape: StarterPreviewShape }) {
  if (shape.kind === 'tee') {
    return { viewBox: TEE_VIEW_BOX, path: TEE_PATH, box: BODY }
  }

  const { box } = shape
  const path =
    shape.kind === 'outline'
      ? outlinePath({ polygons: shape.polygons, box })
      : `M${box.left} ${box.top} H${box.left + box.width} V${box.top + box.height} H${box.left} Z`

  return { viewBox: `0 0 ${PREVIEW_SIZE} ${PREVIEW_SIZE}`, path, box }
}

/**
 * A starter drawn small on the garment's own front outline (the tee's for a
 * tee): what lands on the side it shows first, in the real fonts and marks,
 * so the card shows what you get.
 */
function StarterPreview({
  starter,
  shape,
  sideName,
}: {
  starter: StarterDesign
  shape: StarterPreviewShape
  sideName: (panel: string) => string
}) {
  // The front when it has anything; otherwise the first side used.
  const side = starter.items.some((item) => item.panel === 'front') ? 'front' : starter.items[0]!.panel
  const shown = starter.items.filter((item) => item.panel === side)
  const others = [...new Set(starter.items.map((item) => item.panel).filter((panel) => panel !== side))]
  const { viewBox, path, box } = previewFrame({ shape })
  const width = box.width
  const at = (item: { x: number; y: number }) => ({
    x: box.left + item.x * box.width,
    y: box.top + (1 - item.y) * box.height,
  })
  const note = side !== 'front' ? sideName(side) : others.length > 0 ? `+ ${others.map(sideName).join(', ')}` : null

  return (
    <span aria-hidden className="relative flex h-[4.5rem] w-full items-center justify-center overflow-hidden bg-flv-soft">
      <svg viewBox={viewBox} aria-hidden className="h-16 w-16">
        <path d={path} className="fill-white stroke-flv-muted" strokeWidth={0.6} strokeLinejoin="round" />
        {shown.map((item, index) => {
          const point = at(item)

          if (item.kind === 'graphic') {
            const size = Math.max(4, item.scale * width * 2.4)
            return (
              <image
                key={index}
                href={`/graphics/${item.graphic}.svg`}
                x={point.x - size / 2}
                y={point.y - size / 2}
                width={size}
                height={size}
              />
            )
          }

          const face = TEXT_FACE_CATALOGUE[item.face]
          return (
            <text
              key={index}
              x={point.x}
              y={point.y}
              textAnchor="middle"
              dominantBaseline="middle"
              // The tee's 30 per unit of scale, kept in step with the panel's width.
              fontSize={Math.max(2.2, item.scale * width * TEXT_PER_WIDTH)}
              fontFamily={`"${face.family}", ${face.fallback}`}
              fontWeight={face.weight}
              className="fill-flv-ink"
            >
              {item.content}
            </text>
          )
        })}
      </svg>
      {note ? (
        <span className="absolute inset-x-1 bottom-0.5 truncate text-center font-body text-[9px] leading-tight text-flv-muted">
          {note}
        </span>
      ) : null}
    </span>
  )
}

/**
 * Start from a layout (1 Dec): a few common placements for a beginner who
 * doesn't know where to begin. Each adds ordinary words and marks, one undo
 * step, grouped where they belong together, so all of it can be edited.
 */
export function StarterPicker({ heading = 'Start from a layout', showHeading = true }: { heading?: string; showHeading?: boolean }) {
  const garmentId = useEditorStore((state) => state.garmentId)
  const panels = garmentPanels({ garmentId })
  const starters = startersFor({ panels: panels.map((panel) => panel.id) })
  const sideName = (id: string) => (panels.find((panel) => panel.id === id)?.label ?? id).toLowerCase()
  const shape = starterPreviewShape({ garmentId })

  if (starters.length === 0) {
    return null
  }

  // Without its own heading it sits inside a card that names it (the guest's
  // first run), so it isn't a second landmark of the same name there.
  const Frame = showHeading ? 'section' : 'div'

  return (
    <Frame aria-label={showHeading ? heading : undefined} className="flex flex-col gap-2">
      {showHeading ? <p className="font-body text-xs font-medium text-flv-ink">{heading}</p> : null}
      <ul className="grid grid-cols-3 gap-1.5">
        {starters.map((starter) => (
          <li key={starter.id}>
            {/* Named by what it shows (voice control says what it sees), described after. */}
            <button
              type="button"
              data-tip={starter.description}
              className="flex w-full flex-col items-stretch gap-1 overflow-hidden rounded-xl border border-flv-line pb-1 text-left transition-colors hover:border-flv-ink"
              onClick={() => {
                useEditorStore.getState().applyStarter({ starterId: starter.id })
                announce({ message: `${starter.name} added. Every part of it can be changed, and Undo takes it away.` })
              }}
            >
              <StarterPreview starter={starter} shape={shape} sideName={sideName} />
              <span className="truncate px-1.5 font-body text-[11px] text-flv-ink">
                {starter.name}
                <span className="sr-only">: {starter.description}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Frame>
  )
}
