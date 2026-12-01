import { useEditorStore } from '../../lib/editor-store'
import { garmentPanels } from '../../lib/garments'
import { announce } from '../../lib/studio-announcer'
import { type StarterDesign, startersFor } from '../../lib/starter-designs'
import { TEXT_FACE_CATALOGUE } from '../../lib/text-face-catalogue'

/** The tee's body in the preview, in its 48×48 box: where a panel's 0…1 lands. */
const BODY = { left: 16, right: 32, top: 13, bottom: 38 }

/**
 * A starter drawn small on the tee's outline: what lands on the side it
 * shows first, in the real fonts and marks, so the card shows what you get.
 */
function StarterPreview({ starter, sideName }: { starter: StarterDesign; sideName: (panel: string) => string }) {
  // The front when it has anything; otherwise the first side used.
  const side = starter.items.some((item) => item.panel === 'front') ? 'front' : starter.items[0]!.panel
  const shown = starter.items.filter((item) => item.panel === side)
  const others = [...new Set(starter.items.map((item) => item.panel).filter((panel) => panel !== side))]
  const width = BODY.right - BODY.left
  const height = BODY.bottom - BODY.top
  const at = (item: { x: number; y: number }) => ({
    x: BODY.left + item.x * width,
    y: BODY.top + (1 - item.y) * height,
  })
  const note = side !== 'front' ? sideName(side) : others.length > 0 ? `+ ${others.map(sideName).join(', ')}` : null

  return (
    <span aria-hidden className="relative flex h-[4.5rem] w-full items-center justify-center overflow-hidden rounded-lg bg-flv-soft">
      {/* Cropped to the shirt, so what is on it reads at this size. */}
      <svg viewBox="7 8 34 31" aria-hidden className="h-16 w-16">
        <path
          d="M16 10 L8 16 L12 20 L16 16 L16 38 L32 38 L32 16 L36 20 L40 16 L32 10 L28 14 L20 14 Z"
          className="fill-white stroke-flv-muted"
          strokeWidth={0.6}
          strokeLinejoin="round"
        />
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
              fontSize={Math.max(2.2, item.scale * 30)}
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
export function StarterPicker({ heading = 'Start from a layout' }: { heading?: string }) {
  const garmentId = useEditorStore((state) => state.garmentId)
  const panels = garmentPanels({ garmentId })
  const starters = startersFor({ panels: panels.map((panel) => panel.id) })
  const sideName = (id: string) => (panels.find((panel) => panel.id === id)?.label ?? id).toLowerCase()

  if (starters.length === 0) {
    return null
  }

  return (
    <section aria-label={heading} className="flex flex-col gap-2">
      <p className="font-body text-xs font-medium text-flv-ink">{heading}</p>
      <ul className="grid grid-cols-3 gap-1.5">
        {starters.map((starter) => (
          <li key={starter.id}>
            {/* Named by what it shows (voice control says what it sees), described after. */}
            <button
              type="button"
              data-tip={starter.description}
              className="flex w-full flex-col items-stretch gap-1 rounded-xl border border-flv-line p-1 text-left transition-colors hover:border-flv-ink"
              onClick={() => {
                useEditorStore.getState().applyStarter({ starterId: starter.id })
                announce({ message: `${starter.name} added. Every part of it can be changed, and Undo takes it away.` })
              }}
            >
              <StarterPreview starter={starter} sideName={sideName} />
              <span className="truncate px-0.5 font-body text-[11px] text-flv-ink">
                {starter.name}
                <span className="sr-only">: {starter.description}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
