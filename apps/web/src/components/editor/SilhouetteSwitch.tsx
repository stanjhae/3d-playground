import { useEffect, useState } from 'react'

import { Link } from '@tanstack/react-router'

import { ComingSoonBadge } from '../ui/ComingSoonBadge'
import { ConceptPreviewBadge } from '../ui/ConceptPreviewBadge'
import { cn } from '../../lib/cn'
import type { GarmentId } from '../../lib/design-schema'
import { resolveGarmentId } from '../../lib/design-schema'
import { useEditorStore } from '../../lib/editor-store'
import { FLV_COPY, GARMENT_FIT_LABELS } from '../../lib/flv-copy'
import { CONCEPT_FEATURES } from '../../lib/concept-flags'
import { garmentCanPaint, garmentPanels, getGarment, printAreas } from '../../lib/garments'
import {
  garmentCategory,
  listGarmentsByCategory,
  listPlannedGarments,
  LOCKED_GARMENT_NOTE,
  pickerCategories,
  sampleSizeMeasurements,
  SAMPLE_SIZE_IDS,
  type GarmentCategoryId,
  type SampleSizeId,
} from '../../lib/landing-demo'
import {
  choiceClass,
  chromeKickerClass,
  chromeMutedClass,
  chromeTextClass,
  panelTitleClass,
  railFrameClass,
} from '../../lib/studio-chrome'
import { RadioGroup } from '../ui/RadioGroup'
import { GarmentPicture, PlannedGlyph } from '../ui/GarmentGlyph'
import { BETA_NOTE } from '../ui/BetaBadge'
import { GarmentActions } from './GarmentActions'
import { ToolIntro } from './StudioGuide'

/** Each garment's own fit (expert audit P1-8); none for a garment without one named. */
function fitLabel({ garmentId }: { garmentId: GarmentId }): string | undefined {
  return (GARMENT_FIT_LABELS as Partial<Record<GarmentId, string>>)[garmentId]
}

/** "a zip jacket", "an overall dress", "a pair of trousers" (as Create says it). */
function withArticle({ noun }: { noun: string }) {
  if (/(trousers|shorts)$/.test(noun)) {
    return `a pair of ${noun}`
  }

  return `${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`
}

function NewDesignLink() {
  return (
    <Link to="/studio" search={{ new: true }} className="inline-flex min-h-11 items-center font-body text-sm text-flv-ink underline underline-offset-4 hover:text-flv-accent">
      Start a new design
    </Link>
  )
}

/** What a garment is made of, as the details say it. */
function garmentSummary({ garmentId, canPaint }: { garmentId: GarmentId; canPaint: boolean }) {
  if (!canPaint) {
    return 'Seated Style3D form for colour, preview and publish. Print studio is on the tee.'
  }

  return garmentId === 'tee'
    ? 'A crew-neck, short-sleeve tee with four print areas: front, back and both sleeves.'
    : `${garmentPanels({ garmentId }).length} print areas: ${printAreas({ garmentId })}.`
}

export function SilhouetteSwitch({
  garmentId,
}: {
  garmentId?: GarmentId
}) {
  const storeId = useEditorStore((state) => state.garmentId)
  const setGarmentId = useEditorStore((state) => state.setGarmentId)
  const setAvatarMeasurements = useEditorStore(
    (state) => state.setAvatarMeasurements,
  )
  // A saved design keeps its garment (`setGarmentId` ignores a change), so
  // say so instead of letting the picker silently do nothing.
  const locked = useEditorStore((state) => state.cloud !== null)
  const current = resolveGarmentId({ garmentId: garmentId ?? storeId })
  const canPaint = garmentCanPaint({ garmentId: current })
  const [category, setCategory] = useState<GarmentCategoryId>(
    garmentCategory({ garmentId: current }),
  )
  // The garment may arrive after the first render (a saved design loading):
  // the category follows it.
  useEffect(() => {
    setCategory(garmentCategory({ garmentId: current }))
  }, [current])
  const [sampleSize, setSampleSize] = useState<SampleSizeId>('L')
  const garments = listGarmentsByCategory({ category })
  const planned = listPlannedGarments({ category })
  // Only categories with a garment to pick: Coming soon pieces alone are a dead end.
  const categories = pickerCategories()
  // The details are always the garment you're on, whichever category is shown.
  const selected = getGarment({ garmentId: current })

  // A saved design keeps its garment: no gallery of tiles it can't pick
  // (client photo 4, 11 Dec), only the garment it is, its details and one
  // quiet way to start another.
  if (locked) {
    const garment = getGarment({ garmentId: current })
    return (
      <div className={railFrameClass()} data-testid="garment-chosen">
        <h2 className={panelTitleClass()}>Garment</h2>
        <ToolIntro tool="garment" />
        <div className="flex items-center gap-3">
          <span className="flex shrink-0 justify-center rounded-xl bg-flv-soft p-2 text-flv-ink">
            <GarmentPicture garmentId={current} size="lg" />
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <p className="font-display text-lg font-extrabold text-flv-ink">
              {[garment.longLabel ?? garment.label, fitLabel({ garmentId: current })].filter(Boolean).join(' / ')}
            </p>
            <p className={chromeMutedClass()}>{garmentSummary({ garmentId: current, canPaint })}</p>
          </div>
        </div>
        {/* Under the garment (client mockup, 15 Dec): its sketch and its pattern, where they apply. */}
        <GarmentActions />
        <p role="note" className="font-body text-sm text-flv-ink">
          This design is {withArticle({ noun: garment.label.toLowerCase() })}. {LOCKED_GARMENT_NOTE}
        </p>
        <NewDesignLink />
        <p className="rounded-lg bg-flv-line/40 px-3 py-2 font-body text-xs text-flv-muted" data-beta-note>
          {BETA_NOTE}
        </p>
      </div>
    )
  }

  return (
    <div className="flex w-full max-w-full flex-col gap-3">
      <h2 className={panelTitleClass()}>Garment</h2>
        <ToolIntro tool="garment" />
      <div className="flex flex-wrap gap-2">
        {categories.map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-pressed={category === entry.id}
            // A tab only shows that category's garments; a card switches. Picking
            // the first one on a tap made "just looking at Dresses" swap the tee
            // and hide its artwork (beginner audit, 10 Dec, P2-2).
            onClick={() => setCategory(entry.id)}
            className={choiceClass({ selected: category === entry.id })}
          >
            {FLV_COPY[entry.labelKey]}
          </button>
        ))}
      </div>
      <nav
        aria-label="Garment gallery"
        className="grid grid-cols-2 gap-2 sm:grid-cols-3"
      >
        {garments.map((garment) => {
          const isCurrent = current === garment.id

          return (
            <button
              key={garment.id}
              type="button"
              aria-pressed={isCurrent ? 'true' : 'false'}
              onClick={() => {
                setGarmentId({ garmentId: garment.id })
                setCategory(garmentCategory({ garmentId: garment.id }))
              }}
              className={cn(choiceClass({ selected: isCurrent, shape: 'tile', padded: false }), 'relative flex min-h-28 w-full flex-col items-center justify-center gap-1.5 px-2 py-2')}
            >
              {isCurrent ? (
                <span aria-hidden className="absolute top-2 right-2 text-flv-accent">
                  ✓
                </span>
              ) : null}
              <GarmentPicture garmentId={garment.id} />
              <span>{garment.label}</span>
              <span className="font-body text-[0.6rem] font-normal tracking-[0.04em] text-flv-muted">
                {fitLabel({ garmentId: garment.id })}
              </span>
            </button>
          )
        })}
        {planned.map((piece) => (
          <button
            key={piece.id}
            type="button"
            disabled
            aria-label={`${piece.label}, coming soon`}
            data-planned-garment={piece.id}
            className={cn(
              'relative flex min-h-28 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-flv-line px-3 py-3 text-flv-muted',
              chromeTextClass(),
            )}
          >
            <span className="opacity-60">
              <PlannedGlyph id={piece.id} />
            </span>
            <span className="opacity-60">{piece.label}</span>
            <ComingSoonBadge />
          </button>
        ))}
      </nav>
      {selected ? (
        <aside className={railFrameClass()}>
          <p className={chromeKickerClass()}>{FLV_COPY.selectDetails}</p>
          <p className="font-display text-xl text-flv-ink">
            {[selected.longLabel ?? selected.label, fitLabel({ garmentId: selected.id })].filter(Boolean).join(' / ')}
          </p>
          <p className={chromeMutedClass()}>{garmentSummary({ garmentId: selected.id, canPaint })}</p>
          {/*
            No Fit choice: each garment has one fit built, named above. The
            others showed as Coming soon (2 Dec audit); options that can't be
            chosen are left out rather than shown disabled.
          */}
          {/* Colour is the next step (Color & Pattern), with the one palette; it isn't offered twice. */}
          {CONCEPT_FEATURES ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <p className={chromeTextClass()}>{FLV_COPY.selectSampleSize}</p>
              <ConceptPreviewBadge />
            </div>
            <RadioGroup className="flex flex-wrap gap-2" aria-label={FLV_COPY.selectSampleSize}>
              {SAMPLE_SIZE_IDS.map((size) => (
                <button
                  key={size}
                  type="button"
                  role="radio"
                  aria-checked={sampleSize === size}
                  onClick={() => {
                    setSampleSize(size)
                    setAvatarMeasurements({
                      measurements: sampleSizeMeasurements({ size }),
                    })
                  }}
                  className={cn(
                    'min-h-10 min-w-10 border px-2',
                    chromeTextClass(),
                    {
                      'border-flv-accent bg-flv-accent text-white':
                        sampleSize === size,
                      'border-flv-line text-flv-muted': sampleSize !== size,
                    },
                  )}
                >
                  {size}
                </button>
              ))}
            </RadioGroup>
          </div>
          ) : null}
        </aside>
      ) : null}
      <GarmentActions />
    </div>
  )
}
