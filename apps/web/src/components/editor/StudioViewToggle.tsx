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
export function StudioViewToggle() {
  const studioView = useEditorStore((state) => state.studioView)
  const setStudioView = useEditorStore((state) => state.setStudioView)
  // "Flat sides / 3D garment" read as jargon to a beginner (beginner audit, 10 Dec, P2-1).
  const choices = [
    { view: 'draw', label: 'Flat view', tip: HOUSE_COPY.flatViewTip, icon: Layers2 },
    { view: 'cloth', label: '3D view', tip: HOUSE_COPY.garmentViewTip, icon: Box },
  ] as const

  return (
    <RadioGroup
      as="nav"
      aria-label={HOUSE_COPY.studioView}
      data-hint-anchor="garment draw"
      data-stage-overlay
      className="flex rounded-full border border-flv-line bg-white p-0.5 lg:hidden"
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
            data-tip={choice.tip}
            onClick={() => {
              setStudioView({ studioView: choice.view })
            }}
            className={cn('inline-flex min-h-9 pointer-coarse:min-h-11 items-center gap-1.5 rounded-full px-3 font-body text-sm whitespace-nowrap', {
              'bg-flv-soft font-medium text-flv-ink': checked,
              'text-flv-muted hover:text-flv-accent': !checked,
            })}
          >
            <Icon aria-hidden className={cn('size-4', { 'text-flv-accent': checked })} />
            {choice.label}
          </button>
        )
      })}
    </RadioGroup>
  )
}
