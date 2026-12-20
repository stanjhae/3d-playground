import { useId, useMemo, useState } from 'react'
import { retryableLazy } from '../../lib/retryable-lazy'
import { ToolSuspense } from '../ui/ToolBoundary'

import { type AvatarDisplay, useAvatarDisplay } from '../../lib/avatar-display'
import { avatarFigure, FIGURE_BOX } from '../../lib/avatar-figure'
import { cn } from '../../lib/cn'
import { chipClass } from '../ui/Button'
import {
  getAvatarById,
  listAvatars,
  nextAvatarSelection,
  type AvatarFilter,
  type AvatarPreset,
} from '../../lib/avatars'
import { useEditorStore } from '../../lib/editor-store'
import { FLV_COPY } from '../../lib/flv-copy'
import { HOUSE_COPY } from '../../lib/house-copy'
import {
  choiceClass,
  chromeMutedClass,
  chromeTextClass,
  railFrameClass,
} from '../../lib/studio-chrome'
import { isTryOnAvailable, PATTERN_FIGURE_NOTE, TRY_ON_UNAVAILABLE_NOTE } from '../../lib/try-on'
import { RadioGroup } from '../ui/RadioGroup'
import { OptionGroup } from '../ui/OptionGroup'
import { BackgroundChoice, backgroundSummary } from './BackgroundChoice'

// Size & fit loads with the first figure tried on: the studio's first load doesn't carry it.
const FitPanel = retryableLazy(() => import('./FitPanel'))

/** The panel's id, so the virtual shoot can send the designer here to pick the figure it shoots. */
export const AVATAR_RAIL_ID = 'studio-avatar'

const DISPLAY_OPTIONS: { id: AvatarDisplay; label: string }[] = [
  { id: 'figure', label: 'Figure' },
  { id: 'ghost', label: 'Ghost' },
]

const FILTERS: { id: AvatarFilter | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'male', label: 'Male' },
  { id: 'female', label: 'Female' },
  { id: 'athletic', label: 'Athletic' },
]

function AvatarSilhouette({
  avatar,
}: {
  avatar: AvatarPreset
}) {
  // Each preset its own figure, from its own numbers (avatar-figure.ts).
  const figure = avatarFigure({ avatar })

  return (
    <svg
      viewBox={`0 0 ${FIGURE_BOX.width} ${FIGURE_BOX.height}`}
      aria-hidden
      className="h-14 w-9 shrink-0 fill-current"
    >
      {figure.hair ? <path d={figure.hair} opacity={0.65} /> : null}
      <circle cx={figure.head.cx} cy={figure.head.cy} r={figure.head.r} />
      <path d={figure.body} />
    </svg>
  )
}

/** A tile's first line: the build ("Tall"), from the label's first part. */
function tileName({ avatar }: { avatar: AvatarPreset }) {
  return avatar.label.split(' · ')[0] ?? avatar.label
}

/** A tile's second line: who it is ("Male"), from the rest of the label. */
function tileKind({ avatar }: { avatar: AvatarPreset }) {
  return avatar.label.split(' · ').slice(1).join(' · ') || avatar.label
}

export function visibleAvatarsForFilter({
  filter,
  selectedId,
}: {
  filter: AvatarFilter | 'all'
  selectedId?: string | null
}): AvatarPreset[] {
  const filtered = listAvatars({
    filter: filter === 'all' ? undefined : filter,
  })
  const selected = getAvatarById({ avatarId: selectedId })

  if (!selected || filtered.some((avatar) => avatar.id === selected.id)) {
    return filtered
  }

  return [selected, ...filtered]
}

export function AvatarRail() {
  const avatarId = useEditorStore((state) => state.avatarId)
  const setAvatarId = useEditorStore((state) => state.setAvatarId)
  const [filter, setFilter] = useState<AvatarFilter | 'all'>('all')
  const background = useEditorStore((state) => state.background)
  const display = useAvatarDisplay((state) => state.display)
  const setDisplay = useAvatarDisplay((state) => state.setDisplay)
  const hasPattern = useEditorStore((state) => Boolean(state.document.pattern))
  // A garment with no real model isn't worn on a figure yet (`isTryOnAvailable`): the panel says so and offers none to pick; a
  // figure already saved with the design stays as it is.
  const available = useEditorStore(isTryOnAvailable)
  const noteId = useId()
  const avatars = useMemo(
    () =>
      visibleAvatarsForFilter({
        filter,
        selectedId: avatarId,
      }),
    [avatarId, filter],
  )
  const selectedOutsideFilter =
    Boolean(avatarId) &&
    filter !== 'all' &&
    !listAvatars({ filter }).some((avatar) => avatar.id === avatarId)

  return (
    <aside id={AVATAR_RAIL_ID} className={railFrameClass()}>
      {/* The figure is saved with the design (`CanonicalDocument.avatar`): the
          published pictures and the share page's 3D view wear it. */}
      {/* Avatar, Size & fit, Mannequin, Background: one group each, Avatar open (client mockups, 11 Dec). */}
      <OptionGroup id="publish.avatar" title={HOUSE_COPY.avatar} summary={available ? (getAvatarById({ avatarId })?.label ?? 'None') : 'Not available yet'} defaultOpen divider={false}>
      {available ? (
        <p className={chromeMutedClass()}>
          {hasPattern ? PATTERN_FIGURE_NOTE : FLV_COPY.visualFitNote} Your pick is saved and shown when you publish.
        </p>
      ) : (
        // Above the figures it explains, and their group's description, so a screen reader says it with them.
        <p id={noteId} className={chromeTextClass()} data-testid="avatar-unavailable-note">
          {TRY_ON_UNAVAILABLE_NOTE}
        </p>
      )}
      {/* Disabled as one group where no figure can wear the design: each figure reads as unavailable, not only paler. */}
      <fieldset
        disabled={!available}
        aria-label="Figures"
        aria-describedby={available ? undefined : noteId}
        className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0"
      >
      <RadioGroup
        className="flex flex-wrap gap-2"
        aria-label="Avatar filter"
      >
        {FILTERS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="radio"
            aria-checked={filter === entry.id}
            onClick={() => {
              setFilter(entry.id)
            }}
            className={chipClass({ selected: filter === entry.id })}
          >
            {entry.label}
          </button>
        ))}
      </RadioGroup>
      {selectedOutsideFilter ? (
        <p className={chromeMutedClass()}>
          Current avatar is outside this filter — still selected above.
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        {avatars.map((avatar) => {
          const isCurrent = avatarId === avatar.id

          return (
            <button
              key={avatar.id}
              type="button"
              aria-pressed={isCurrent}
              // Its name stays the preset's label ("Tall · Male"); the two lines below show the same words.
              aria-label={avatar.label}
              onClick={() => {
                const nextId = nextAvatarSelection({
                  currentId: avatarId,
                  clickedId: avatar.id,
                })

                if (nextId === avatarId) {
                  return
                }

                // Also sets the figure's measurements; saved with the design.
                setAvatarId({ avatarId: nextId })
              }}
              className={cn(choiceClass({ selected: isCurrent, shape: 'tile', padded: false }), 'flex min-h-14 items-center gap-2 px-2 py-2 text-left')}
            >
              <AvatarSilhouette avatar={avatar} />
              {/* "Compact" over "Male": no "· Male" left on a line of its own. */}
              {/* The space between the lines keeps the visible words those of the name (label-in-name). */}
              <span className="min-w-0">
                <span className={cn('block', chromeTextClass())}>{tileName({ avatar })}</span>{' '}
                <span className="mt-0.5 block font-body text-xs text-flv-muted">{tileKind({ avatar })}</span>
              </span>
            </button>
          )
        })}
      </div>
      </fieldset>
      </OptionGroup>
      {/* Size & fit and Figure / Ghost change nothing where no figure is worn. */}
      {avatarId && available ? (
        <OptionGroup id="publish.fit" title="Size & fit">
          <ToolSuspense>
            <FitPanel />
          </ToolSuspense>
        </OptionGroup>
      ) : null}
      {/* Figure or Ghost only means something once a figure is chosen (MVP pass, 8 Dec). */}
      {avatarId && available ? (
      <OptionGroup id="publish.mannequin" title="Mannequin" summary={DISPLAY_OPTIONS.find((entry) => entry.id === display)?.label}>
        {/* A viewing choice on this device: published pictures always show the figure. */}
        <p className={chromeMutedClass()}>Ghost hides the figure and keeps the garment's shape.</p>
        <RadioGroup className="flex flex-wrap gap-2" aria-label="Mannequin">
          {DISPLAY_OPTIONS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="radio"
              aria-checked={display === entry.id}
              onClick={() => {
                setDisplay(entry.id)
              }}
              className={chipClass({ selected: display === entry.id })}
            >
              {entry.label}
            </button>
          ))}
        </RadioGroup>
      </OptionGroup>
      ) : null}
      <OptionGroup id="publish.background" title="Background" summary={backgroundSummary({ id: background })}>
        <BackgroundChoice />
      </OptionGroup>
    </aside>
  )
}
