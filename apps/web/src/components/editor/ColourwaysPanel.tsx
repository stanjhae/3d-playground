import { ArrowLeft, ArrowRight, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'

import { COLOURWAY_LIMITS } from '../../lib/canonical-document'
import { cn } from '../../lib/cn'
import { colourwaySwatches } from '../../lib/colourways'
import { getCanonicalDocument, useEditorStore } from '../../lib/editor-store'
import { chromeKickerClass, chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'
import { ProColour } from './ProColour'

/** A colourway's swatch: its cloth, with its print colour as a dot. */
export function ColourwayDot({ cloth, print, size = 'size-9' }: { cloth: string; print: string | null; size?: string }) {
  return (
    <span aria-hidden className={cn('relative inline-flex shrink-0 rounded-full border border-black/15', size)} style={{ backgroundColor: cloth }}>
      {print ? (
        <span className="absolute right-0 bottom-0 size-3 rounded-full border border-white/70" style={{ backgroundColor: print }} />
      ) : null}
    </span>
  )
}

/** The name field: saved on Enter or leaving it, so a rename is one undo step. */
function NameField({ name, onSave }: { name: string; onSave: (name: string) => void }) {
  const [text, setText] = useState(name)

  useEffect(() => setText(name), [name])

  return (
    <input
      type="text"
      aria-label="Colourway name"
      value={text}
      maxLength={COLOURWAY_LIMITS.nameLength}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => (text.trim() ? onSave(text) : setText(name))}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.currentTarget.blur()
        }
      }}
      className="min-h-11 w-full rounded-lg border border-flv-line bg-transparent px-3 font-body text-sm text-flv-ink"
    />
  )
}

/**
 * Colourways (2 Dec): the same design in up to four colourings, each with
 * its own cloth and, if wanted, its own print colour. Picking one shows it
 * in the 3D and flat views. Voters switch between them on the share page
 * and pick a favourite. Canonical garments only.
 */
export function ColourwaysPanel() {
  const colourways = useEditorStore((state) => state.colourways)
  const shown = useEditorStore((state) => state.colourwayShown)
  // Re-read the swatches whenever the design changes.
  useEditorStore((state) => state.revision)
  const addColourway = useEditorStore((state) => state.addColourway)
  const updateColourway = useEditorStore((state) => state.updateColourway)
  const removeColourway = useEditorStore((state) => state.removeColourway)
  const moveColourway = useEditorStore((state) => state.moveColourway)
  const showColourway = useEditorStore((state) => state.showColourway)
  const swatches = colourways ? colourwaySwatches({ document: getCanonicalDocument() }) : []
  const selectedIndex = Math.max(0, swatches.findIndex((swatch) => swatch.id === shown))
  const selected = swatches[selectedIndex]
  const stored = colourways?.[selectedIndex]

  return (
    // Said for what it is, on the Publish step where it matters (client review,
    // 21 Dec): "Colour options" under Colour & fabric read as a way to colour
    // the garment, even as a gradient. Stored as it always was.
    <section aria-label="Colour versions for voters" className="flex flex-col gap-3" data-testid="colourways">
      <h2 className={chromeKickerClass()}>Colour versions for voters</h2>
      <p className={cn(chromeMutedClass(), 'font-body text-xs')}>
        Show the same design in up to {COLOURWAY_LIMITS.max} colourways, and voters pick the one they like best.
        <br />
        Each is a whole alternative colouring, not a gradient across the garment.
      </p>
      {swatches.length > 0 ? (
        <div role="radiogroup" aria-label="Colourway shown" className="flex flex-wrap gap-2">
          {swatches.map((swatch, index) => (
            <button
              key={swatch.id}
              type="button"
              role="radio"
              aria-checked={index === selectedIndex}
              aria-label={swatch.name}
              onClick={() => showColourway({ colourwayId: index === 0 ? null : swatch.id })}
              className={cn('flex min-h-11 items-center gap-2 rounded-xl border px-2 py-1', chromeTextClass(), {
                'border-flv-accent text-flv-accent': index === selectedIndex,
                'border-flv-line text-flv-muted hover:text-flv-accent': index !== selectedIndex,
              })}
            >
              <ColourwayDot cloth={swatch.cloth} print={swatch.print} size="size-7" />
              <span className="max-w-24 truncate normal-case">{swatch.name}</span>
            </button>
          ))}
        </div>
      ) : null}
      {selected && stored ? (
        <div className="flex flex-col gap-3 rounded-xl border border-flv-line p-3" data-testid="colourway-editor">
          <NameField name={selected.name} onSave={(name) => updateColourway({ colourwayId: selected.id, name })} />
          {selectedIndex === 0 ? (
            <p className={cn(chromeMutedClass(), 'font-body text-xs')}>
              The first colourway is your design as drawn: change its colours under Colour & fabric. It is the one your published pictures show.
            </p>
          ) : (
            <>
              <p className={cn(chromeMutedClass(), 'font-body text-xs')} aria-hidden>
                Cloth
              </p>
              <ProColour label="Cloth colour" value={selected.cloth} onChange={({ color }) => updateColourway({ colourwayId: selected.id, cloth: color })} />
              {selected.print || stored.print ? (
                <>
                  <p className={cn(chromeMutedClass(), 'font-body text-xs')} aria-hidden>
                    Print
                  </p>
                  <ProColour
                    label="Print colour"
                    value={selected.print ?? '#1a1c22'}
                    onChange={({ color }) => updateColourway({ colourwayId: selected.id, print: color })}
                  />
                  {stored.print ? (
                    <button
                      type="button"
                      className={cn('min-h-11 self-start text-flv-muted hover:text-flv-accent', chromeTextClass())}
                      onClick={() => updateColourway({ colourwayId: selected.id, print: null })}
                    >
                      Use the design’s print colour
                    </button>
                  ) : null}
                </>
              ) : (
                <p className={cn(chromeMutedClass(), 'font-body text-xs')}>Add words or brush marks to give the print its own colour here.</p>
              )}
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-label="Move colourway earlier"
              disabled={selectedIndex === 0}
              onClick={() => moveColourway({ colourwayId: selected.id, toIndex: selectedIndex - 1 })}
              className="inline-flex size-11 items-center justify-center rounded-lg border border-flv-line text-flv-muted hover:text-flv-accent disabled:opacity-40"
            >
              <ArrowLeft aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              aria-label="Move colourway later"
              disabled={selectedIndex === swatches.length - 1}
              onClick={() => moveColourway({ colourwayId: selected.id, toIndex: selectedIndex + 1 })}
              className="inline-flex size-11 items-center justify-center rounded-lg border border-flv-line text-flv-muted hover:text-flv-accent disabled:opacity-40"
            >
              <ArrowRight aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => removeColourway({ colourwayId: selected.id })}
              className={cn('inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-flv-line px-3 text-flv-muted hover:text-flv-accent', chromeTextClass())}
            >
              <Trash2 aria-hidden className="size-4" />
              Delete colourway
            </button>
          </div>
        </div>
      ) : null}
      <button
        type="button"
        disabled={swatches.length >= COLOURWAY_LIMITS.max}
        onClick={() => addColourway()}
        className={cn(
          'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-flv-line px-3 text-flv-ink hover:text-flv-accent disabled:opacity-40',
          chromeTextClass(),
        )}
      >
        <Plus aria-hidden className="size-4" />
        Add colourway
      </button>
    </section>
  )
}

/** Quick switching on the stage: the colourways as small swatches, when the design has any. */
export function ColourwaySwitch() {
  const colourways = useEditorStore((state) => state.colourways)
  const shown = useEditorStore((state) => state.colourwayShown)
  useEditorStore((state) => state.revision)
  const showColourway = useEditorStore((state) => state.showColourway)

  if (!colourways) {
    return null
  }

  const swatches = colourwaySwatches({ document: getCanonicalDocument() })

  return (
    <div
      role="radiogroup"
      aria-label="Colourway shown"
      data-testid="colourway-switch"
      className="flex items-center gap-1.5 self-center rounded-full border border-flv-line bg-flv-paper/92 px-2 py-1"
    >
      {swatches.map((swatch, index) => {
        const checked = index === 0 ? !shown : shown === swatch.id

        return (
          <button
            key={swatch.id}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={swatch.name}
            title={swatch.name}
            onClick={() => showColourway({ colourwayId: index === 0 ? null : swatch.id })}
            className={cn('inline-flex size-9 items-center justify-center rounded-full', { 'ring-2 ring-flv-accent': checked })}
          >
            <ColourwayDot cloth={swatch.cloth} print={swatch.print} size="size-7" />
          </button>
        )
      })}
    </div>
  )
}
