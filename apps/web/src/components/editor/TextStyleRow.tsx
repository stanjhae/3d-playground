import { AlignCenter, AlignLeft, AlignRight, Bold, Italic, Underline } from 'lucide-react'
import { useEffect, useId } from 'react'

import type { CanonicalTextFace, TextAlign } from '../../lib/canonical-document'
import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import { selectedTextLayer } from '../../lib/layer-hit'
import { choiceClass, chromeMutedClass } from '../../lib/studio-chrome'
import { IS_APPLE_KEYBOARD, textStyleKeyAction } from '../../lib/studio-keys'
import { TEXT_FACE_CATALOGUE } from '../../lib/text-face-catalogue'
import type { TextStyleFlags, TextStylePatch } from '../../lib/text-style'
import { useTouchFirst } from '../../lib/viewport'

/** Bold and italic as a face can draw them (`text-face-catalogue.ts`). */
export function faceTakes({ face }: { face: CanonicalTextFace }) {
  const info = TEXT_FACE_CATALOGUE[face]
  return { bold: info.bold !== null, italic: info.italic !== null }
}

/** A word's style in words, for a closed group's summary. */
export function textStyleSummary({ style, face }: { style: TextStyleFlags; face: CanonicalTextFace }) {
  const takes = faceTakes({ face })
  const parts = [
    style.bold && takes.bold ? 'Bold' : null,
    style.italic && takes.italic ? 'Italic' : null,
    style.underline ? 'Underline' : null,
    style.align === 'left' ? 'Left' : style.align === 'right' ? 'Right' : null,
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(', ') : 'Regular'
}

const ALIGNS: ReadonlyArray<{ align: TextAlign; label: string; Icon: typeof AlignLeft }> = [
  { align: 'left', label: 'Align left', Icon: AlignLeft },
  { align: 'centre', label: 'Align centre', Icon: AlignCenter },
  { align: 'right', label: 'Align right', Icon: AlignRight },
]

/**
 * Bold, Italic, Underline and line alignment as one compact row of toggles
 * (client mockups, 11 Dec), in the shared choice style. A face with no bold
 * or italic of its own keeps that button off and says why beneath. Alignment
 * lines up the lines of a word broken with Shift + Enter.
 */
export function TextStyleRow({
  name,
  style,
  face,
  multiLine,
  disabled = false,
  onChange,
}: {
  /** Whose style it is, for screen readers: "SPACE", or "the next word". */
  name: string
  style: TextStyleFlags
  face: CanonicalTextFace
  /** The word has more than one line, so alignment shows. */
  multiLine: boolean
  disabled?: boolean
  onChange: ({ patch }: { patch: TextStylePatch }) => void
}) {
  const touch = useTouchFirst()
  const noteId = useId()
  const takes = faceTakes({ face })
  const note = !takes.bold || !takes.italic ? TEXT_FACE_CATALOGUE[face].styleNote : undefined
  const mod = IS_APPLE_KEYBOARD ? '⌘' : 'Ctrl+'
  const align = style.align ?? 'centre'
  const toggles = [
    { flag: 'bold' as const, label: 'Bold', Icon: Bold, key: 'B', on: Boolean(style.bold) && takes.bold, can: takes.bold },
    { flag: 'italic' as const, label: 'Italic', Icon: Italic, key: 'I', on: Boolean(style.italic) && takes.italic, can: takes.italic },
    { flag: 'underline' as const, label: 'Underline', Icon: Underline, key: 'U', on: Boolean(style.underline), can: true },
  ]

  useTextStyleShortcuts({ on: !touch })

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap gap-1.5">
        <div role="group" aria-label={`Style of ${name}`} className="flex gap-1.5">
          {toggles.map(({ flag, label, Icon, key, on, can }) => (
            <button
              key={flag}
              type="button"
              aria-label={label}
              aria-pressed={on}
              aria-describedby={!can && note ? noteId : undefined}
              data-text-style={flag}
              data-tip={touch ? label : `${label} (${mod}${key})`}
              disabled={disabled || !can}
              onClick={() => onChange({ patch: { [flag]: !on } })}
              className={cn(choiceClass({ selected: on, padded: false }), 'inline-flex min-w-11 items-center justify-center')}
            >
              <Icon aria-hidden className="size-4" />
            </button>
          ))}
        </div>
        <div role="group" aria-label={`Line alignment of ${name}`} className="flex gap-1.5">
          {ALIGNS.map(({ align: value, label, Icon }) => (
            <button
              key={value}
              type="button"
              aria-label={label}
              aria-pressed={align === value}
              data-text-align={value}
              data-tip={label}
              disabled={disabled}
              onClick={() => onChange({ patch: { align: value } })}
              className={cn(choiceClass({ selected: align === value, padded: false }), 'inline-flex min-w-11 items-center justify-center')}
            >
              <Icon aria-hidden className="size-4" />
            </button>
          ))}
        </div>
      </div>
      {note ? (
        <p id={noteId} className={chromeMutedClass()}>
          {note}.
        </p>
      ) : null}
      {!multiLine ? <p className={chromeMutedClass()}>Alignment lines up a word’s lines: {touch ? 'Return' : 'Shift + Enter'} starts a new line.</p> : null}
    </div>
  )
}

let listening = 0

function onKeyDown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.repeat) {
    return
  }

  const flag = textStyleKeyAction({
    key: event.key,
    shiftKey: event.shiftKey,
    metaKey: event.metaKey,
    ctrlKey: event.ctrlKey,
    altKey: event.altKey,
    target: event.target,
  })

  if (!flag) {
    return
  }

  const state = useEditorStore.getState()
  const word = selectedTextLayer({ document: state.document, selectedLayerId: state.selectedLayerId })

  if (word) {
    event.preventDefault()

    if (word.locked || (flag !== 'underline' && !faceTakes({ face: word.face })[flag])) {
      return
    }

    state.updateLayer({ layerId: word.id, patch: { [flag]: !word[flag] } })
    return
  }

  // No word picked: the style the next word takes, as the Text panel's buttons set it.
  if (state.designTool !== 'text') {
    return
  }

  event.preventDefault()

  if (flag !== 'underline' && !faceTakes({ face: state.textFace })[flag]) {
    return
  }

  state.setTextStyle({ patch: { [flag]: !state.textStyle[flag] } })
}

/**
 * ⌘B, ⌘I and ⌘U on desktop. One listener however many rows are on screen
 * (the Text panel and the inspector can both show one), acting on the store.
 */
function useTextStyleShortcuts({ on }: { on: boolean }) {
  useEffect(() => {
    if (!on) {
      return
    }

    listening += 1

    if (listening === 1) {
      window.addEventListener('keydown', onKeyDown)
    }

    return () => {
      listening -= 1

      if (listening === 0) {
        window.removeEventListener('keydown', onKeyDown)
      }
    }
  }, [on])
}
