import { type DragEvent, useId, useRef, useState } from 'react'

import { trackFabricImported } from '../../lib/assumption-events'
import { cn } from '../../lib/cn'
import { getAssetSources, useEditorStore } from '../../lib/editor-store'
import type { CanonicalCustomFabric } from '../../lib/fabric-import/custom-fabric'
import { FABRIC_IMPORT } from '../../lib/fabric-import/flag'
import { getFabricById } from '../../lib/fabrics'
import { chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'
import { uploadForStudio } from '../../lib/uploaded-images'
import { buttonClass } from '../ui/Button'

/** What the import is for, and what it isn't: a look and a guess at the hang, never a lab result. */
// The zip reader, only in a build with the flag on: the literal env read is
// folded early enough to leave its chunk out of other builds (as `MoodBoard`
// in create.tsx), so it costs nothing until importing is turned on.
const loadImporter = import.meta.env.VITE_FABRIC_IMPORT === 'true' ? () => import('../../lib/fabric-import/import-fabric') : null

export const FABRIC_IMPORT_COPY = {
  button: 'Import fabric (U3M)…',
  explainer: 'From CLO, Browzwear, Vizoo or Swatchbook. Look and approximate drape; check the real cloth before sampling.',
  working: 'Importing the fabric…',
  failed: 'That fabric couldn’t be imported. Check your connection and try again.',
  remove: 'Remove',
} as const

/** "300 g/m² · 100% Cotton · drapes like denim": what the swatch says under its name. */
export function importedFabricDetail({ customFabric, fallbackName }: { customFabric: CanonicalCustomFabric; fallbackName?: string }) {
  return [
    customFabric.weightGsm !== undefined ? `${Math.round(customFabric.weightGsm)} g/m²` : null,
    customFabric.composition ?? null,
    fallbackName ? `drapes like ${fallbackName.toLowerCase()}` : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/**
 * The imported fabric's swatch and the import itself, under the Fabric
 * grid. The swatch shows while the garment is made of it, and after another
 * cloth is picked, so it can be picked again; Remove takes it off and
 * forgets it. Importing needs a cloud design: the maps are uploads.
 */
export function FabricImport() {
  const cloudDesign = useEditorStore((state) => state.cloud !== null)
  const current = useEditorStore((state) => state.baseCustomFabric)
  const recent = useEditorStore((state) => state.recentImport)
  const fallbackId = useEditorStore((state) => state.baseFabricId)
  const applyCustomFabric = useEditorStore((state) => state.applyCustomFabric)
  const removeCustomFabric = useEditorStore((state) => state.removeCustomFabric)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [dropping, setDropping] = useState(false)
  const explainerId = useId()

  // The document's own import wins; the session's last one is offered after another cloth is picked.
  const shown = current ?? recent?.customFabric ?? null
  const applied = current !== null
  const fallback = getFabricById({ id: applied ? (fallbackId ?? '') : (recent?.fabric ?? '') })
  const colorMap = shown?.maps.color ? getAssetSources()[shown.maps.color.assetId] : undefined

  async function importFiles({ files }: { files: File[] }) {
    setError(null)
    setNote(null)

    if (files.length === 0 || !loadImporter) {
      return
    }

    setBusy(true)

    try {
      // Loaded only when someone imports: the zip reader isn't part of the studio's first load.
      const { IMPORT_MESSAGES, importFabric } = await loadImporter()

      if (!cloudDesign) {
        setError(IMPORT_MESSAGES.signIn)
        void trackFabricImported({ result: 'sign_in' })
        return
      }

      const result = await importFabric({ files, upload: uploadForStudio })

      if (!result.ok) {
        setError(result.message)
        void trackFabricImported({ result: result.result })
        return
      }

      if (!applyCustomFabric({ imported: result.imported, sources: result.sources })) {
        setError(IMPORT_MESSAGES.refused)
        void trackFabricImported({ result: 'refused' })
        return
      }

      const like = getFabricById({ id: result.imported.fabric })?.name
      setNote([`${result.imported.customFabric.name} imported${like ? `; it drapes about like ${like.toLowerCase()}` : ''}.`, ...result.notes].join(' '))
      void trackFabricImported({ result: 'imported' })
    } catch {
      // The reader didn't load (a lost connection, a new deployment), or
      // something it didn't foresee went wrong: say so, never a stack trace.
      setError(FABRIC_IMPORT_COPY.failed)
      void trackFabricImported({ result: 'failed' })
    } finally {
      setBusy(false)
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDropping(false)

    if (!busy) {
      void importFiles({ files: [...event.dataTransfer.files] })
    }
  }

  if (!FABRIC_IMPORT && !shown) {
    return null
  }

  return (
    // `min-w-0` and wrapping text: inside the picker's fieldset, unbreakable text would widen the whole rail.
    <div className="flex min-w-0 flex-col gap-2" data-testid="fabric-import">
      {shown ? (
        <div className="flex min-w-0 flex-col gap-1">
          <button
            type="button"
            aria-pressed={applied}
            data-testid="imported-fabric"
            disabled={busy}
            onClick={() => {
              if (!applied && recent) {
                applyCustomFabric({ imported: recent })
              }
            }}
            className={cn('relative flex min-h-11 min-w-0 items-center gap-2 rounded-xl border py-1.5 pr-6 pl-2 text-left', chromeTextClass(), {
              'border-flv-accent text-flv-accent': applied,
              'border-flv-line text-flv-ink hover:text-flv-accent': !applied,
            })}
          >
            <span
              aria-hidden
              className="size-7 shrink-0 rounded-full border border-black/10 bg-flv-soft"
              style={colorMap ? { backgroundImage: `url(${colorMap})`, backgroundSize: 'cover' } : shown.tone ? { backgroundColor: shown.tone } : undefined}
            />
            <span className="flex min-w-0 flex-col break-words">
              <span>{shown.name}</span>
              <span className={cn(chromeMutedClass(), 'text-xs')}>{importedFabricDetail({ customFabric: shown, fallbackName: fallback?.name })}</span>
            </span>
            {applied ? <span aria-hidden className="absolute top-1 right-1.5 text-flv-accent">✓</span> : null}
          </button>
          <button
            type="button"
            className={cn(buttonClass({ variant: 'quiet' }), 'self-start')}
            disabled={busy}
            aria-label={`${FABRIC_IMPORT_COPY.remove} ${shown.name}`}
            data-testid="imported-fabric-remove"
            onClick={() => {
              removeCustomFabric()
              setNote(null)
            }}
          >
            {FABRIC_IMPORT_COPY.remove}
          </button>
        </div>
      ) : null}
      {FABRIC_IMPORT ? (
        <div
          onDragOver={(event) => {
            event.preventDefault()
            setDropping(true)
          }}
          onDragLeave={() => setDropping(false)}
          onDrop={onDrop}
          className={cn('flex flex-col gap-1 rounded-xl border border-dashed p-2', dropping ? 'border-flv-accent' : 'border-flv-line')}
        >
          <button
            type="button"
            className={buttonClass({ variant: 'secondary', wide: true })}
            aria-describedby={explainerId}
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            {FABRIC_IMPORT_COPY.button}
          </button>
          <p id={explainerId} className={cn(chromeMutedClass(), 'text-xs')}>
            {FABRIC_IMPORT_COPY.explainer}
          </p>
          <input
            ref={inputRef}
            type="file"
            hidden
            multiple
            accept=".u3ma,.u3m,.zip,image/png,image/jpeg,image/webp,application/json"
            data-testid="fabric-import-input"
            onChange={(event) => {
              const files = [...(event.target.files ?? [])]
              // The same file can be picked again after a fix.
              event.target.value = ''
              void importFiles({ files })
            }}
          />
        </div>
      ) : null}
      {busy ? (
        <p className="font-body text-sm text-flv-muted" role="status">
          {FABRIC_IMPORT_COPY.working}
        </p>
      ) : null}
      {note ? (
        <p className="font-body text-sm break-words text-flv-muted" role="status">
          {note}
        </p>
      ) : null}
      {error ? (
        <p className="font-body text-sm break-words text-flv-accent" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
