import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'

import { ConceptPreviewBadge } from '../ui/ConceptPreviewBadge'
import { cn } from '../../lib/cn'
import { isCanonicalGarment } from '../../lib/concept-flags'
import { BASE_FINISH_PRESETS, useEditorStore } from '../../lib/editor-store'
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
import { endClothGlide, glideToCloth } from '../../lib/studio-camera-glide'
import {
  choiceClass,
  chromeKickerClass,
  panelTitleClass,
  railFrameClass,
} from '../../lib/studio-chrome'
import { ColourwaysPanel } from './ColourwaysPanel'
import { FabricGrid, GarmentMaterialHint } from './FabricChooser'
import { FabricImport } from './FabricImport'
import { ColourChoice } from './ColourChoice'
import { SurfaceChooser } from './SurfaceChooser'
import { ToolIntro } from './StudioGuide'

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
  const baseFinishId = useEditorStore((state) => state.baseFinishId)
  const applyBaseColor = useEditorStore((state) => state.applyBaseColor)
  const setBaseFinish = useEditorStore((state) => state.setBaseFinish)
  const fabricId = useEditorStore((state) => state.fabricId)
  const overrides = useEditorStore((state) => state.overrides)
  const baseFabricId = useEditorStore((state) => state.baseFabricId)
  // An imported fabric's own colour is its scan's average (`tone`).
  const customFabric = useEditorStore((state) => state.baseCustomFabric)
  const finish = BASE_FINISH_PRESETS.find((entry) => entry.id === baseFinishId)
  // A canonical garment's cloth is the document's (writer W).
  const clothFabricId = v2Tee ? baseFabricId : fabricId
  const activeFabric =
    getFabricById({ id: clothFabricId ?? finish?.fabricId ?? 'cotton' }) ??
    getFabricById({ id: 'cotton' })
  const ownColor = (v2Tee ? customFabric?.tone : undefined) ?? activeFabric?.color
  const activeColor =
    overrides.find((entry) => entry.meshName === 'body')?.color ??
    activeFabric?.color
  const conceptFinishes = BASE_FINISH_PRESETS.filter((entry) =>
    finishLacksRealMap({ fabricId: entry.fabricId }),
  )
  const ids = useId()
  const [tab, setTab] = useState<MaterialsTab>(() => readMaterialsTab())
  const tabRefs = useRef<Partial<Record<MaterialsTab, HTMLButtonElement | null>>>({})

  // The camera comes in to show a Fabric or Surface (`studio-camera-glide.ts`)
  // and goes back with the choice: another tab, or another step.
  useEffect(() => endClothGlide, [tab])

  function glide() {
    glideToCloth({ preset: useEditorStore.getState().cameraPreset })
  }

  function choose({ tab: next, focus = false }: { tab: MaterialsTab; focus?: boolean }) {
    setTab(next)
    writeMaterialsTab({ tab: next })

    if (focus) {
      tabRefs.current[next]?.focus()
    }
  }

  return (
    <aside className={cn(railFrameClass(), 'gap-4 lg:max-w-80')} aria-labelledby={`${ids}-heading`}>
      <h2 id={`${ids}-heading`} className={panelTitleClass()}>
        Colour & fabric
      </h2>
      <ToolIntro tool="cloth" />
      {/* One part at a time (collaborator, 5 Dec, point 15): the panel was one long scroll. */}
      <div
        role="tablist"
        aria-label="Materials"
        className="grid grid-cols-3 gap-1.5"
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
            className={choiceClass({ selected: tab === id })}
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
            {/* The house colours, any colour, the eyedropper and recent ones in one grid (client photos 7, 8). */}
            <ColourChoice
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
              <FabricGrid onPicked={glide} />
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
                  className={cn(choiceClass({ selected: baseFinishId === finishOption.id, shape: 'tile', padded: false }), 'relative flex min-h-12 items-end px-2 py-2')}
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
        {tab === 'surface' ? <SurfaceChooser onPicked={glide} /> : null}
      </div>
      {/* Hidden, read by tests and support whichever tab is open. */}
      {v2Tee ? <GarmentMaterialHint /> : null}
    </aside>
  )
}
