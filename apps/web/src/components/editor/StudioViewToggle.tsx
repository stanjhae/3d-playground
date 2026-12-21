import { Box, Layers2 } from 'lucide-react'

import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { HOUSE_COPY } from '../../lib/house-copy'
import { RadioGroup } from '../ui/RadioGroup'

/**
 * Below lg the studio shows one view at a time: the sides laid flat, or the
 * 3D garment. A labelled segmented control under the header, so what each
 * view is reads at a glance (it was "Draw / Cloth" in the header).
 */
export function StudioViewToggle({
  compact = false,
}: {
  /**
   * The phone's stage row (client review, 21 Dec): a short pair, "Flat" and
   * "3D", inside the row it shares with the camera views, which has the
   * frame. The full names stay the accessible ones.
   */
  compact?: boolean
} = {}) {
  const studioView = useEditorStore((state) => state.studioView)
  const setStudioView = useEditorStore((state) => state.setStudioView)
  // "Flat sides / 3D garment" read as jargon to a beginner (beginner audit, 10 Dec, P2-1).
  const choices = [
    { view: 'draw', label: 'Flat view', short: 'Flat', tip: HOUSE_COPY.flatViewTip, icon: Layers2 },
    { view: 'cloth', label: '3D view', short: '3D', tip: HOUSE_COPY.garmentViewTip, icon: Box },
  ] as const

  return (
    <RadioGroup
      as="nav"
      aria-label={HOUSE_COPY.studioView}
      data-hint-anchor="garment draw"
      data-stage-overlay
      className={cn('flex shrink-0 lg:hidden', compact ? 'gap-0' : 'rounded-full border border-flv-line bg-white p-0.5')}
    >
      {choices.map((choice) => {
        const Icon = choice.icon
        const checked = studioView === choice.view

        return (
          <button
            key={choice.view}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={compact ? choice.label : undefined}
            data-tip={choice.tip}
            onClick={() => {
              setStudioView({ studioView: choice.view })
            }}
            className={cn(
              'inline-flex items-center rounded-full font-body whitespace-nowrap',
              compact ? 'min-h-9 gap-1 px-2 text-xs' : 'min-h-9 gap-1.5 px-3 text-sm pointer-coarse:min-h-11',
              {
                'bg-flv-soft font-medium text-flv-ink': checked,
                'text-flv-muted hover:text-flv-accent': !checked,
              },
            )}
          >
            <Icon aria-hidden className={cn(compact ? 'size-3.5' : 'size-4', { 'text-flv-accent': checked })} />
            {compact ? choice.short : choice.label}
          </button>
        )
      })}
    </RadioGroup>
  )
}
