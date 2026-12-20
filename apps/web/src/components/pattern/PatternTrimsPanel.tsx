import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react'
import { useEffect, useId, useState } from 'react'

import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { commitPattern } from '../../lib/pattern/commit-pattern'
import type { CanonicalPattern } from '../../lib/pattern/pattern-document'
import { usePatternTrimPick } from '../../lib/pattern/trim-resize-3d'
import { usePatternTrimTools } from '../../lib/pattern/trim-tools-store'
import { addButtonSomewhere, addPocket, defaultPocketPiece, defaultTrimPiece, describeTrim, moveTrim, removeTrim } from '../../lib/pattern/trims'
import { announce } from '../../lib/studio-announcer'
import { choiceClass, chromeMutedClass, chromeTextClass, panelTitleClass, railFrameClass } from '../../lib/studio-chrome'
import { SelectedTrimTools, TrimTools } from './TrimTools'

const NUDGE_MM = 10
const NUDGES = [
  { label: 'Left', dx: -NUDGE_MM, dy: 0, Icon: ArrowLeft },
  { label: 'Right', dx: NUDGE_MM, dy: 0, Icon: ArrowRight },
  { label: 'Up', dx: 0, dy: NUDGE_MM, Icon: ArrowUp },
  { label: 'Down', dx: 0, dy: -NUDGE_MM, Icon: ArrowDown },
] as const

/** "Pocket 1", from "Pocket 1 on Front, 12.0 by…". */
const shortName = (text: string) => text.split(' on ')[0]!

/**
 * Pockets and buttons for a design in Pattern mode, where they are cloth
 * sewn into the pattern (`pattern.trims`) rather than laid on a ready-made
 * garment. Works with the pieces sheet closed: a pocket or button goes to
 * the first place it fits, then is picked, moved and sized from here. With
 * the sheet open, it can also be placed and dragged there. While the sheet
 * fills the screen it holds these tools itself, so this steps aside.
 */
export default function PatternTrimsPanel() {
  const pattern = useEditorStore((state) => state.document.pattern?.pattern)
  const picked = usePatternTrimPick((state) => state.id)
  const { sheet, pieceId, placing } = usePatternTrimTools()
  const [messages, setMessages] = useState<string[]>([])
  const headingId = useId()

  useEffect(() => () => usePatternTrimPick.setState({ id: null }), [])

  if (!pattern || sheet === 'expanded') {
    return null
  }

  const stored = pattern
  const labelOf = (id: string | null) => stored.pieces.find((piece) => piece.id === id)?.label ?? 'the piece'
  const trimPiece = pieceId ?? defaultTrimPiece({ pattern: stored })
  const pocketPiece = pieceId ?? defaultPocketPiece({ pattern: stored })
  const ids = [...(stored.trims?.pockets ?? []), ...(stored.trims?.buttons ?? [])].map((entry) => entry.id)

  function refuse(reasons: string[]) {
    setMessages(reasons)
    announce({ message: `Not applied: ${reasons[0]}` })
  }

  function commit(next: CanonicalPattern, what: string) {
    const result = commitPattern({ next, what })

    if (!result.ok) {
      refuse(result.messages)
      return false
    }

    setMessages([])

    if (result.changed) {
      announce({ message: what })
    }

    return true
  }

  function add({ kind, to }: { kind: 'pocket' | 'button'; to: string | null }) {
    if (!to) {
      return
    }

    const added = kind === 'pocket' ? addPocket({ pattern: stored, pieceId: to }) : addButtonSomewhere({ pattern: stored, pieceId: to })
    usePatternTrimTools.setState({ placing: false })

    if (!added.ok) {
      refuse([added.message])
      return
    }

    if (commit(added.pattern, `Added a ${kind} to ${labelOf(to)}`) && added.id) {
      const id = added.id
      usePatternTrimPick.setState({ id })
      // Arrow keys move it at once: on the sheet when that is open, else from its name here.
      requestAnimationFrame(() => {
        const mark =
          document.querySelector<SVGElement>(`[data-testid="pattern-sheet"] [data-trim="${CSS.escape(id)}"]`) ??
          document.querySelector<HTMLElement>(`[data-pattern-trim="${CSS.escape(id)}"]`)
        mark?.focus({ preventScroll: true })
      })
    }
  }

  function nudge({ id, dx, dy }: { id: string; dx: number; dy: number }) {
    const name = shortName(describeTrim({ pattern: stored, id }))
    commit(moveTrim({ pattern: stored, id, dx, dy }), `Moved ${name} ${Math.abs(dx || dy)} mm`)
  }

  function remove(id: string) {
    if (commit(removeTrim({ pattern: stored, id }), `Removed ${shortName(describeTrim({ pattern: stored, id }))}`)) {
      usePatternTrimPick.setState({ id: null })
    }
  }

  return (
    <section className={railFrameClass()} aria-labelledby={headingId} data-testid="pattern-trims-panel">
      <h3 id={headingId} className={panelTitleClass()}>
        Pockets &amp; buttons
      </h3>
      <TrimTools
        pattern={stored}
        pieceLabel={labelOf(trimPiece)}
        pocketLabel={labelOf(pocketPiece)}
        sheetOpen={sheet === 'docked'}
        placing={placing}
        onAddPocket={() => add({ kind: 'pocket', to: pocketPiece })}
        onAddButton={(fromKeyboard) => {
          // With the sheet open a click waits for its place there; without it there is nowhere to click.
          if (fromKeyboard || sheet === 'closed') {
            add({ kind: 'button', to: trimPiece })
          } else {
            usePatternTrimTools.setState({ placing: !placing })
          }
        }}
        onCommit={commit}
      />
      {messages.length > 0 ? (
        <ul role="alert" className={cn('flex flex-col gap-1 border border-flv-accent px-3 py-2 text-flv-accent', chromeTextClass())} data-testid="pattern-trims-issues">
          {messages.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      ) : null}
      {ids.length > 0 ? (
        <div role="group" aria-label="Pockets and buttons on this design" className="flex flex-wrap gap-2">
          {ids.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={picked === id}
              data-pattern-trim={id}
              className={choiceClass({ selected: picked === id })}
              onClick={() => usePatternTrimPick.setState({ id: picked === id ? null : id })}
              onKeyDown={(event) => {
                const move = NUDGES.find((entry) => event.key === `Arrow${entry.label}`)

                if (move) {
                  event.preventDefault()
                  nudge({ id, dx: move.dx, dy: move.dy })
                } else if (event.key === 'Delete' || event.key === 'Backspace') {
                  event.preventDefault()
                  remove(id)
                }
              }}
            >
              {shortName(describeTrim({ pattern: stored, id }))}
            </button>
          ))}
        </div>
      ) : null}
      {picked && ids.includes(picked) ? (
        <>
          <div role="group" aria-label="Move 1 cm" className="flex flex-wrap items-center gap-2">
            <span className={chromeMutedClass()}>Move 1 cm</span>
            {NUDGES.map(({ label, dx, dy, Icon }) => (
              <button
                key={label}
                type="button"
                aria-label={`Move ${label.toLowerCase()} 1 cm`}
                className="inline-flex size-11 items-center justify-center rounded-lg border border-flv-line text-flv-ink hover:border-flv-ink"
                onClick={() => nudge({ id: picked, dx, dy })}
              >
                <Icon aria-hidden className="size-4" />
              </button>
            ))}
          </div>
          <SelectedTrimTools key={picked} pattern={stored} id={picked} onCommit={commit} onRemove={() => remove(picked)} />
        </>
      ) : null}
    </section>
  )
}
