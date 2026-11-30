import { useState } from 'react'

import { askForStart, prepareSketch } from '../../lib/ai-assist'
import { track } from '../../lib/assumption-events'
import { cn } from '../../lib/cn'
import type { CanonicalPattern } from '../../lib/pattern/pattern-document'
import { applyPatternOps } from '../../lib/pattern/pattern-ops'
import { patternPresetFor, patternTemplateFor } from '../../lib/pattern/templates'
import { chromeKickerClass, chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'

/**
 * "Start from a sketch (beta)" in My Studio (roadmap M2, Step 1): a sketch
 * or a few words in; Claude picks the closest garment and shapes its
 * pattern. The edits pass the editor's own checks here, then `onStart`
 * creates the design on that garment, in Pattern mode, and opens it in the
 * pattern editor to refine. A design's garment is fixed once it's created,
 * which is why this starts a new one.
 */
export default function StartFromSketch({
  disabled,
  onStart,
}: {
  disabled: boolean
  /** Creates the design; resolves false when it wasn't created (the caller shows why). */
  onStart: (start: { garmentId: string; pattern: CanonicalPattern }) => Promise<boolean>
}) {
  const [open, setOpen] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [sketch, setSketch] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  if (!open) {
    return (
      <button
        type="button"
        disabled={disabled}
        data-testid="start-from-sketch-open"
        onClick={() => {
          setOpen(true)
          void track({ name: 'ai_start_opened' })
        }}
        className="min-h-9 font-body text-sm text-flv-muted underline underline-offset-2 hover:text-flv-ink disabled:opacity-50"
      >
        Start from a sketch (beta)
      </button>
    )
  }

  const start = async () => {
    setBusy(true)
    setMessage(null)
    void track({ name: 'ai_start_requested', properties: { sketch: Boolean(sketch), words: Boolean(prompt.trim()) } })
    const result = (value: string) => void track({ name: 'ai_start_result', properties: { result: value } })

    try {
      const image = sketch ? await prepareSketch(sketch) : null
      const answer = await askForStart({ prompt: prompt.trim(), image })

      if (!answer.ok) {
        result('failed')
        setMessage(answer.message)
        return
      }

      const { garmentId, template, preset, ops, notes } = answer.data
      const at = { templateId: template.id, templateVersion: template.version }
      const base = preset ? patternPresetFor({ ...at, preset }) : patternTemplateFor(at)
      const applied = base ? applyPatternOps({ pattern: base.pattern, ops }) : null

      if (!applied?.ok) {
        result('unsewable')
        setMessage('That garment couldn’t be started from the suggestion. Try again, or create one above.')
        return
      }

      setMessage(notes || null)
      result((await onStart({ garmentId, pattern: applied.pattern })) ? 'started' : 'not_created')
    } catch {
      result('unreadable')
      setMessage('That sketch couldn’t be read. Try a PNG or JPEG.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-2 border border-flv-line p-3 text-left" aria-label="Start from a sketch" data-testid="start-from-sketch">
      <p className={chromeKickerClass()}>Start from a sketch (beta)</p>
      <p className={chromeMutedClass()}>
        Add a sketch or describe the garment. Claude picks the closest garment and shapes its pattern to match, then the design opens in the pattern
        editor for you to refine. Sketches and words are sent to Anthropic and not kept.
      </p>
      <label className={cn('flex flex-col gap-1', chromeTextClass())}>
        Sketch (optional)
        <input type="file" accept="image/png,image/jpeg" onChange={(event) => setSketch(event.target.files?.[0] ?? null)} />
      </label>
      <label className={cn('flex flex-col gap-1', chromeTextClass())}>
        Describe it (optional)
        <textarea
          value={prompt}
          maxLength={500}
          rows={3}
          onChange={(event) => setPrompt(event.target.value)}
          className="border border-flv-line p-2"
          placeholder="A cropped hoodie with a round cut-out on the back"
        />
      </label>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={disabled || busy || (!prompt.trim() && !sketch)}
          onClick={() => void start()}
          className="flv-cta min-h-11 px-4 font-body text-sm font-medium disabled:opacity-40"
        >
          {busy ? 'Thinking…' : 'Start'}
        </button>
        <button
          type="button"
          onClick={() => {
            void track({ name: 'ai_start_closed' })
            setOpen(false)
            setMessage(null)
          }}
          className={cn('min-h-11 border border-flv-line px-3', chromeTextClass())}
        >
          Close
        </button>
      </div>
      {message ? (
        <p role="status" className={cn('text-flv-ink', chromeTextClass())} data-testid="start-from-sketch-message">
          {message}
        </p>
      ) : null}
    </section>
  )
}
