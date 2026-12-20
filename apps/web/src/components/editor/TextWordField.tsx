import { Plus } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { cn } from '../../lib/cn'
import { createObjectId } from '../../lib/design-document'
import { type CameraPreset, useEditorStore, useSelectionIds } from '../../lib/editor-store'
import { garmentPanels } from '../../lib/garments'
import { HOUSE_COPY } from '../../lib/house-copy'
import { READABLE_WORD_SCALE, selectedTextLayer } from '../../lib/layer-hit'
import { announce } from '../../lib/studio-announcer'
import { chromeMutedClass } from '../../lib/studio-chrome'
import { TEXT_LINE_LETTERS, TEXT_MAX_LINES } from '../../lib/text-style'
import { useTouchFirst } from '../../lib/viewport'
import { listenForWordTaps, sideInView } from '../../lib/word-tap'
import { buttonClass } from '../ui/Button'
import { cameraBarPresets } from './CameraPresetBar'

const newSession = () => createObjectId({ prefix: 'typing' })

/** Typed text kept to the lines a word may have. */
function limitLines(value: string) {
  return value.split('\n').slice(0, TEXT_MAX_LINES).join('\n')
}

/**
 * The one box for words (client review, 19 Dec): what is typed shows on the
 * chest of the side in view at the first letter, picked, and the box goes on
 * editing that word. Dragging it, or tapping the garment, moves it
 * (`listenForWordTaps`). A second word is asked for by name, so typing never
 * leaves a stray one behind.
 */
export function TextWordField() {
  const touch = useTouchFirst()
  const selection = useSelectionIds()
  // Several picked (a repeated word, a group): the box is for a new word.
  const word = useEditorStore((state) =>
    selection.length > 1 ? null : selectedTextLayer({ document: state.document, selectedLayerId: state.selectedLayerId }),
  )
  const [text, setText] = useState(word?.content ?? '')
  const field = useRef<HTMLTextAreaElement | null>(null)
  const session = useRef(newSession())
  // What the box itself last put on the garment: anything else there came from elsewhere.
  const own = useRef<{ id: string | null; content: string }>({ id: word?.id ?? null, content: word?.content ?? '' })
  const hintId = useId()
  const id = word?.id ?? null
  const content = word?.content ?? ''

  useEffect(() => listenForWordTaps(), [])

  // Another word picked, an undo, an edit elsewhere: the box follows.
  useEffect(() => {
    if (own.current.id !== id || own.current.content !== content) {
      own.current = { id, content }
      session.current = newSession()
      setText(content)
    }
  }, [id, content])

  function type({ value }: { value: string }) {
    const next = limitLines(value)
    setText(next)
    const state = useEditorStore.getState()
    const typed = state.typeText({
      layerId: id,
      content: next,
      session: session.current,
      panel: sideInView({ cameraPreset: state.cameraPreset, studioView: state.studioView, paintPanel: state.paintPanel, garmentId: state.garmentId }),
    })
    const after = useEditorStore.getState()
    const layer = selectedTextLayer({ document: after.document, selectedLayerId: typed })

    if (layer || !next.trim()) {
      own.current = { id: layer?.id ?? null, content: layer?.content ?? '' }
    }

    if (layer && !id) {
      face({ panel: layer.panel })
    }
  }

  /** Done with this word for now: the next letters are a step of their own. */
  function settle() {
    session.current = newSession()

    if (word) {
      setText(word.content)
    }
  }

  function another() {
    const state = useEditorStore.getState()
    session.current = newSession()
    own.current = { id: null, content: '' }
    setText('')
    state.selectLayer({ selectedLayerId: null })
    field.current?.focus()
  }

  return (
    <div className="flex flex-col gap-2">
      <label className="flex min-w-0 items-center">
        <span className="sr-only">{HOUSE_COPY.type}</span>
        <textarea
          ref={field}
          value={text}
          // One row until a line is broken; grows to four.
          rows={Math.min(TEXT_MAX_LINES, text.split('\n').length)}
          maxLength={TEXT_MAX_LINES * (TEXT_LINE_LETTERS + 1)}
          disabled={Boolean(word?.locked)}
          onChange={(event) => {
            // Letters still being composed (Japanese, Chinese, accents) wait for the whole.
            if ((event.nativeEvent as InputEvent).isComposing) {
              setText(limitLines(event.target.value))
            } else {
              type({ value: event.target.value })
            }
          }}
          onCompositionEnd={(event) => type({ value: event.currentTarget.value })}
          onBlur={settle}
          onKeyDown={(event) => {
            // Shift + Enter starts a new line (client mockups, 11 Dec); on a phone, whose
            // keyboard has no Shift + Enter, Return does. Enter alone is done with the word.
            if (event.key !== 'Enter' || event.shiftKey || touch || event.nativeEvent.isComposing) {
              return
            }

            event.preventDefault()
            settle()

            if (word) {
              announce({ message: `“${word.content}” is on the ${sideName({ panel: word.panel })}, selected.` })
            }
          }}
          placeholder={HOUSE_COPY.type}
          aria-description={touch ? 'Return starts a new line' : 'Shift + Enter starts a new line'}
          aria-describedby={word && word.scale < READABLE_WORD_SCALE ? hintId : undefined}
          // Esc here lets go of the word (studio keys); other fields keep their Esc.
          data-type-field
          className="min-h-11 min-w-0 flex-1 resize-none border border-flv-line bg-flv-paper px-3 py-2.5 font-body text-sm leading-5 text-flv-ink disabled:opacity-50"
        />
      </label>
      {word && word.scale < READABLE_WORD_SCALE && !word.content.includes('\n') && word.content.includes(' ') ? (
        <p id={hintId} className={chromeMutedClass()}>
          One long line prints small. {touch ? 'Return' : 'Shift + Enter'} starts a new line.
        </p>
      ) : null}
      <button type="button" disabled={!word} onClick={another} className={cn(buttonClass({ variant: 'secondary' }), 'w-full rounded-lg')}>
        <Plus aria-hidden className="size-4" />
        {HOUSE_COPY.anotherWord}
      </button>
    </div>
  )
}

function sideName({ panel }: { panel: string }) {
  const { garmentId } = useEditorStore.getState()
  return (garmentPanels({ garmentId }).find((entry) => entry.id === panel)?.label ?? HOUSE_COPY.front).toLowerCase()
}

/** Turns the 3D garment to the word's side, so it is seen going on. */
function face({ panel }: { panel: string }) {
  const state = useEditorStore.getState()
  const views = cameraBarPresets({ garmentId: state.garmentId }).map((preset) => preset.id as string)
  const facing = state.cameraPreset === panel || (panel === 'front' && state.cameraPreset === 'threeQuarter')

  if (!facing && views.includes(panel)) {
    state.setCameraPreset({ cameraPreset: panel as CameraPreset })
  }
}
