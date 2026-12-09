import { type KeyboardEvent, useId, useRef, useState } from 'react'

import { MOTIF_IDS, MOTIF_LABELS, type MotifId, isMotifId, motifInk } from '../../lib/base-motifs'
import { ConceptPreviewBadge } from '../ui/ConceptPreviewBadge'
import { Swatch } from '../ui/Swatch'
import { cn } from '../../lib/cn'
import { buttonClass } from '../ui/Button'
import { isCanonicalGarment } from '../../lib/concept-flags'
import {
  BASE_FINISH_PRESETS,
  useEditorStore,
  type BasePatternId,
} from '../../lib/editor-store'
import { getFabricById } from '../../lib/fabrics'
import { FLV_COPY } from '../../lib/flv-copy'
import { HOUSE_COPY } from '../../lib/house-copy'
import { INK_COLORS } from '../../lib/paint-colors'
import {
  MATERIALS_TABS,
  type MaterialsTab,
  materialsTabForKey,
  readMaterialsTab,
  writeMaterialsTab,
} from '../../lib/studio-chrome-prefs'
import {
  chromeKickerClass,
  chromeTextClass,
  railFrameClass,
} from '../../lib/studio-chrome'
import { BasePatternControls } from './BasePatternControls'
import { ColourwaysPanel } from './ColourwaysPanel'
import { FabricGrid, GarmentMaterialHint } from './FabricChooser'
import { FabricImport } from './FabricImport'
import { ProColour } from './ProColour'
import { SurfaceChooser } from './SurfaceChooser'

const PATTERN_OPTIONS: { id: BasePatternId; label: string }[] = [
  { id: 'solid', label: HOUSE_COPY.solid },
  { id: 'stripe', label: HOUSE_COPY.stripe },
  { id: 'check', label: HOUSE_COPY.check },
  { id: 'gradient', label: HOUSE_COPY.gradient },
]

/** More patterns for template-built garments (tester, 22 Nov). */
const MOTIF_OPTIONS: { id: BasePatternId; label: string }[] = MOTIF_IDS.map((id) => ({ id, label: MOTIF_LABELS[id] }))

/**
 * A small picture of each base pattern in the garment's own colours
 * (2 Dec: grey previews hid what a pattern would look like on the cloth).
 */
function patternPreview({ id, ground, ink }: { id: BasePatternId; ground: string; ink: string }) {
  if (id === 'stripe') {
    return { backgroundColor: ground, backgroundImage: `repeating-linear-gradient(180deg, ${ink} 0 4px, transparent 4px 10px)` }
  }

  if (id === 'check') {
    return {
      backgroundColor: ground,
      backgroundImage: `repeating-linear-gradient(0deg, ${ink}99 0 5px, transparent 5px 10px), repeating-linear-gradient(90deg, ${ink}99 0 5px, transparent 5px 10px)`,
    }
  }

  if (id === 'gradient') {
    return { backgroundImage: `linear-gradient(90deg, ${ground}, ${ink})` }
  }

  if (isMotifId(id)) {
    return { backgroundImage: `url(${motifTile({ motif: id, ground, ink })})`, backgroundSize: '24px 24px' }
  }

  return { backgroundColor: ground }
}

/** Drawn tiles by motif and colours; a few colour changes' worth is plenty. */
const motifTiles = new Map<string, string>()
const MOTIF_TILE_LIMIT = 64

/** A 48px tile of a motif, drawn by the same rule as the garment, as a data URL. */
function motifTile({ motif, ground, ink }: { motif: MotifId; ground: string; ink: string }) {
  const key = `${motif} ${ground} ${ink}`
  const cached = motifTiles.get(key)

  if (cached || typeof document === 'undefined') {
    return cached ?? ''
  }

  const size = 48
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')

  if (!context) {
    return ''
  }

  context.fillStyle = ground
  context.fillRect(0, 0, size, size)
  context.fillStyle = ink
  // One repeat across the tile: two bands, so 24px a band.
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (motifInk({ motif, x: x / 24, y: y / 24 })) {
        context.fillRect(x, y, 1, 1)
      }
    }
  }

  const url = canvas.toDataURL()
  motifTiles.set(key, url)

  if (motifTiles.size > MOTIF_TILE_LIMIT) {
    motifTiles.delete(motifTiles.keys().next().value!)
  }

  return url
}

const MATERIALS_TAB_LABELS: Record<MaterialsTab, string> = {
  colour: 'Colour',
  fabric: 'Fabric',
  surface: 'Surface',
}

function finishLacksRealMap({ fabricId }: { fabricId: string }) {
  const fabric = getFabricById({ id: fabricId })
  return !fabric?.mapId
}

export function ColorPatternPanel() {
  const garmentId = useEditorStore((state) => state.garmentId)
  // Canonical garments have Solid/Stripes/Check bases and a saved fabric.
  const v2Tee = isCanonicalGarment({ garmentId })
  const basePatternId = useEditorStore((state) => state.basePatternId)
  const baseFinishId = useEditorStore((state) => state.baseFinishId)
  const applyBaseColor = useEditorStore((state) => state.applyBaseColor)
  const setBasePattern = useEditorStore((state) => state.setBasePattern)
  const setBaseFinish = useEditorStore((state) => state.setBaseFinish)
  const applyFabric = useEditorStore((state) => state.applyFabric)
  const fabricId = useEditorStore((state) => state.fabricId)
  const overrides = useEditorStore((state) => state.overrides)
  const baseFabricId = useEditorStore((state) => state.baseFabricId)
  // An imported fabric's own colour is its scan's average (`tone`).
  const customFabric = useEditorStore((state) => state.baseCustomFabric)
  const garmentBase = useEditorStore((state) => state.garmentBase)
  const paintColor = useEditorStore((state) => state.paintColor)
  const finish = BASE_FINISH_PRESETS.find((entry) => entry.id === baseFinishId)
  // A canonical garment's cloth is the document's (writer W).
  const clothFabricId = v2Tee ? baseFabricId : fabricId
  const activeFabric =
    getFabricById({ id: clothFabricId ?? finish?.fabricId ?? 'cotton' }) ??
    getFabricById({ id: 'cotton' })
  const ownColor = (v2Tee ? customFabric?.tone : undefined) ?? activeFabric?.color
  const ownName = (v2Tee ? customFabric?.name : undefined) ?? activeFabric?.name
  const activeColor =
    overrides.find((entry) => entry.meshName === 'body')?.color ??
    activeFabric?.color
  // Previews in the cloth's colours: the pattern's own once it has one, else
  // the colour picking a pattern would bring in.
  const previewGround = garmentBase && garmentBase.kind !== 'solid' ? garmentBase.colors[0] : (activeColor ?? '#f1efea')
  const previewInk = garmentBase && garmentBase.kind !== 'solid' ? garmentBase.colors[1] : paintColor
  const conceptFinishes = BASE_FINISH_PRESETS.filter((entry) =>
    finishLacksRealMap({ fabricId: entry.fabricId }),
  )
  const ids = useId()
  const [tab, setTab] = useState<MaterialsTab>(() => readMaterialsTab())
  const tabRefs = useRef<Partial<Record<MaterialsTab, HTMLButtonElement | null>>>({})

  function choose({ tab: next, focus = false }: { tab: MaterialsTab; focus?: boolean }) {
    setTab(next)
    writeMaterialsTab({ tab: next })

    if (focus) {
      tabRefs.current[next]?.focus()
    }
  }

  return (
    <aside className={cn(railFrameClass(), 'gap-4 lg:max-w-80')} aria-labelledby={`${ids}-heading`}>
      <h2 id={`${ids}-heading`} className={chromeKickerClass()}>
        Materials & colours
      </h2>
      {/* One part at a time (collaborator, 5 Dec, point 15): the panel was one long scroll. */}
      <div
        role="tablist"
        aria-label="Materials"
        className="grid grid-cols-3 gap-1 rounded-xl border border-flv-line p-1"
        onKeyDown={(event: KeyboardEvent) => {
          const next = materialsTabForKey({ tab, key: event.key })

          if (next) {
            event.preventDefault()
            choose({ tab: next, focus: true })
          }
        }}
      >
        {MATERIALS_TABS.map((id) => (
          <button
            key={id}
            ref={(node) => {
              tabRefs.current[id] = node
            }}
            type="button"
            role="tab"
            id={`${ids}-tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`${ids}-panel`}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => choose({ tab: id })}
            className={cn('min-h-10 rounded-lg font-body text-sm transition-colors', {
              'bg-flv-soft font-medium text-flv-accent': tab === id,
              'text-flv-muted hover:text-flv-ink': tab !== id,
            })}
          >
            {MATERIALS_TAB_LABELS[id]}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${ids}-panel`}
        aria-labelledby={`${ids}-tab-${tab}`}
        className="flex flex-col gap-4"
      >
        {tab === 'colour' ? (
          <>
            <p className={chromeKickerClass()}>{HOUSE_COPY.baseColor}</p>
            <div className="grid grid-cols-4 gap-2">
              {INK_COLORS.map((ink) => (
                <Swatch
                  key={ink.id}
                  name={ink.name}
                  color={ink.value}
                  selected={activeColor?.toLowerCase() === ink.value.toLowerCase()}
                  onClick={() => {
                    applyBaseColor({ color: ink.value })
                  }}
                />
              ))}
            </div>
            {/* Any colour, as words and ink have (audit): the swatches are a start, not the limit. */}
            <ProColour
              label={HOUSE_COPY.baseColor}
              value={activeColor ?? '#ffffff'}
              onChange={({ color }) => applyBaseColor({ color })}
            />
            {activeColor ? (
              <div className="flex items-center gap-3 rounded-xl border border-flv-line p-3">
                <span
                  aria-hidden
                  className="size-10 shrink-0 rounded-full border border-black/10"
                  style={{ backgroundColor: activeColor }}
                />
                <p className="flex flex-col font-body text-sm text-flv-ink">
                  {INK_COLORS.find((ink) => ink.value.toLowerCase() === activeColor.toLowerCase())?.name ??
                    (activeColor.toLowerCase() === ownColor?.toLowerCase() ? 'Natural' : 'Custom colour')}
                  <span className="text-xs text-flv-muted uppercase">{activeColor}</span>
                </p>
              </div>
            ) : null}
            <p className={cn(chromeKickerClass(), 'border-t border-flv-line pt-4')}>{HOUSE_COPY.patternFill}</p>
            <div className={cn('grid gap-2', v2Tee ? 'grid-cols-3' : 'grid-cols-2')}>
              {[...PATTERN_OPTIONS, ...(v2Tee ? MOTIF_OPTIONS : [])].filter(
                (pattern) => !v2Tee || pattern.id !== 'gradient',
              ).map((pattern) => (
                <button
                  key={pattern.id}
                  type="button"
                  aria-pressed={basePatternId === pattern.id}
                  onClick={() => {
                    setBasePattern({ patternId: pattern.id })
                  }}
                  className={cn(
                    'relative flex min-h-14 items-end rounded-xl border px-2 py-2',
                    chromeTextClass(),
                    {
                      'border-flv-accent text-flv-accent':
                        basePatternId === pattern.id,
                      'border-flv-line text-flv-muted hover:text-flv-accent':
                        basePatternId !== pattern.id,
                    },
                  )}
                >
                  {basePatternId === pattern.id ? (
                    <span className="absolute top-1 right-1 text-flv-accent">✓</span>
                  ) : null}
                  <span className="flex w-full flex-col gap-1.5">
                    <span aria-hidden className="h-8 w-full rounded-md border border-flv-line" style={patternPreview({ id: pattern.id, ground: previewGround, ink: previewInk })} />
                    {pattern.label}
                  </span>
                </button>
              ))}
            </div>
            {v2Tee ? <BasePatternControls /> : null}
            {v2Tee ? <ColourwaysPanel /> : null}
          </>
        ) : null}
        {tab === 'fabric' && v2Tee ? (
          <>
            {/* Each part says what it changes (tester, 22 Nov: what does Surface do?). */}
            <fieldset className="flex flex-col gap-2 border-t border-flv-line pt-4" data-testid="fabric-chooser">
              <legend className={cn(chromeKickerClass(), 'float-left w-full')} data-tip={HOUSE_COPY.fabricHint}>
                {HOUSE_COPY.fabric}
              </legend>
              <FabricGrid />
              <FabricImport />
            </fieldset>
          </>
        ) : null}
        {tab === 'fabric' && !v2Tee ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className={chromeKickerClass()}>{HOUSE_COPY.finish}</p>
              {conceptFinishes.length > 0 ? <ConceptPreviewBadge /> : null}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {BASE_FINISH_PRESETS.map((finishOption) => (
                <button
                  key={finishOption.id}
                  type="button"
                  aria-pressed={baseFinishId === finishOption.id}
                  onClick={() => {
                    setBaseFinish({ finishId: finishOption.id })
                  }}
                  className={cn(
                    'relative flex min-h-12 items-end rounded-xl border px-2 py-2',
                    chromeTextClass(),
                    {
                      'border-flv-accent text-flv-accent':
                        baseFinishId === finishOption.id,
                      'border-flv-line text-flv-muted hover:text-flv-accent':
                        baseFinishId !== finishOption.id,
                    },
                  )}
                >
                  {baseFinishId === finishOption.id ? (
                    <span className="absolute top-1 right-1 text-flv-accent">✓</span>
                  ) : null}
                  {finishOption.label}
                </button>
              ))}
            </div>
            {activeFabric ? (
              <div className="flex flex-col gap-2 rounded-xl border border-flv-line p-3">
                <div
                  className="aspect-[5/3] rounded-lg border border-flv-line"
                  style={{ backgroundColor: activeFabric.color }}
                />
                <p className={chromeKickerClass()}>{FLV_COPY.colorMaterial}</p>
                <p className="font-body text-sm text-flv-ink">{activeFabric.name}</p>
                <ul className="flex flex-col gap-1 font-body text-xs text-flv-muted">
                  <li>Roughness {activeFabric.roughness.toFixed(2)}</li>
                  <li>Metalness {activeFabric.metalness.toFixed(2)}</li>
                  {activeFabric.mapId ? <li>Map {activeFabric.mapId}</li> : null}
                </ul>
              </div>
            ) : null}
          </>
        ) : null}
        {tab === 'fabric' && clothFabricId ? (
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => {
                // A canonical cloth keeps the chosen colour: this puts its own back.
                if (v2Tee) {
                  applyBaseColor({ color: ownColor ?? '#f3efe6' })
                  return
                }

                applyFabric({ fabricId: clothFabricId, colorId: clothFabricId })
              }}
              // Said in full: a lone "Cloth" didn't say it puts the fabric's own colour back (MVP pass, 8 Dec).
              className={buttonClass({ variant: 'secondary' })}
            >
              Use {ownName ?? 'the fabric'}’s own colour
            </button>
          </div>
        ) : null}
        {tab === 'surface' ? <SurfaceChooser /> : null}
      </div>
      {/* Hidden, read by tests and support whichever tab is open. */}
      {v2Tee ? <GarmentMaterialHint /> : null}
    </aside>
  )
}
