import { useId, useMemo, useState } from 'react'

import { cn } from '../../lib/cn'
import { flattenOutline } from '../../lib/pattern/bezier'
import type { CanonicalPattern } from '../../lib/pattern/pattern-document'
import { type Assembled, assemblePattern } from '../../lib/pattern-import/assemble'
import { type SeamSuggestion, pointRoles, suggestSeams, withSeams } from '../../lib/pattern-import/auto-sew'
import type { ImportedPiece } from '../../lib/pattern-import/pieces'
import { type ImportedPattern, PATTERN_FILE_MAX_BYTES, readPatternFile } from '../../lib/pattern-import/read-pattern'
import { PIECE_ROLES, type PieceRole, ROLE_LABELS, suggestRoles } from '../../lib/pattern-import/roles'
import { chromeKickerClass, chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'

/**
 * Import a pattern (Phase C, behind `VITE_FLP_PATTERN_IMPORT`), loaded only
 * when the designer opens it, so the DXF and SVG readers stay out of the
 * studio's first load. A file's pieces come in with a suggested role each,
 * which the designer confirms; then suggested seams, each one kept or left
 * out; then the pattern replaces the design's, as one undo step, and drapes.
 * Sew edges and Place on body adjust it afterwards.
 */

type Step = { at: 'file' } | { at: 'roles'; file: string; imported: ImportedPattern; roles: Record<string, PieceRole> } | { at: 'seams'; file: string; imported: ImportedPattern; roles: Record<string, PieceRole>; assembled: Assembled; seams: SeamSuggestion[]; kept: boolean[] }

const buttonClass = cn('min-h-11 border border-flv-line px-3 text-flv-ink hover:text-flv-accent disabled:opacity-50', chromeTextClass())
const primaryClass = cn('min-h-11 border border-flv-ink bg-flv-ink px-3 text-flv-paper disabled:opacity-50', chromeTextClass())
const fieldClass = cn('min-h-11 border border-flv-line bg-flv-paper px-2 text-flv-ink', chromeTextClass())
const cm = (mm: number) => `${(mm / 10).toFixed(1)} cm`

/** The piece's outline, small, for telling pieces apart. */
function Thumbnail({ piece }: { piece: ImportedPiece }) {
  const points = useMemo(() => flattenOutline({ outline: piece.outline }).points, [piece])
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  const minX = Math.min(...xs)
  const maxY = Math.max(...ys)
  const size = Math.max(Math.max(...xs) - minX, maxY - Math.min(...ys), 1)
  const d = points.map(([x, y], index) => `${index ? 'L' : 'M'}${(x - minX).toFixed(1)} ${(maxY - y).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`-${size * 0.05} -${size * 0.05} ${size * 1.1} ${size * 1.1}`} className="h-12 w-12 shrink-0" aria-hidden="true">
      <path d={`${d} Z`} fill="none" stroke="currentColor" strokeWidth={size / 60} />
    </svg>
  )
}

export default function PatternImport({
  pattern,
  onCommit,
  onAnnounce,
  onClose,
}: {
  pattern: CanonicalPattern
  onCommit: (pattern: CanonicalPattern, what: string) => boolean
  onAnnounce: (message: string) => void
  onClose: () => void
}) {
  const [step, setStep] = useState<Step>({ at: 'file' })
  const [problem, setProblem] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const fileId = useId()

  const read = async (file: File) => {
    setProblem(null)

    if (file.size > PATTERN_FILE_MAX_BYTES) {
      setProblem(`That file is ${Math.round(file.size / 1024 / 1024)} MB; a pattern file can be ${PATTERN_FILE_MAX_BYTES / 1024 / 1024} MB at most.`)
      return
    }

    setReading(true)

    try {
      const result = readPatternFile({ name: file.name, text: await file.text() })

      if (!result.ok) {
        setProblem(result.message)
        return
      }

      setStep({ at: 'roles', file: file.name, imported: result.pattern, roles: suggestRoles(result.pattern) })
      onAnnounce(`Read ${result.pattern.pieces.length} pieces from ${file.name}. Check what each one is.`)
    } finally {
      setReading(false)
    }
  }

  const toSeams = (current: Extract<Step, { at: 'roles' }>) => {
    const assembled = assemblePattern({ imported: current.imported, roles: current.roles, base: pattern })

    if (!assembled.ok) {
      setProblem(assembled.message)
      return
    }

    setProblem(null)
    const seams = suggestSeams({ assembled: assembled.assembled })
    // Say now if a skirt's waist can't hold it up.
    const withNotes = { ...assembled.assembled, notes: [...assembled.assembled.notes, ...pointRoles({ assembled: assembled.assembled }).notes] }
    setStep({ ...current, at: 'seams', assembled: withNotes, seams, kept: seams.map(() => true) })
    onAnnounce(seams.length ? `${seams.length} seams found by matching edge lengths. Keep the ones that are right.` : 'No seams matched. Sew edges by hand after the import.')
  }

  const use = (current: Extract<Step, { at: 'seams' }>) => {
    const seams = current.seams.filter((_, index) => current.kept[index]).map((entry) => entry.seam)
    const next = withSeams({ assembled: current.assembled, seams })
    const pieces = next.pieces.length

    // A refused commit shows the editor's reasons; this says what to try.
    if (onCommit(next, `Imported ${pieces} pieces from ${current.file}, ${seams.length} seams sewn`)) {
      onClose()
    } else {
      setProblem('Not imported: leave out the seams named above, or change a piece’s role.')
    }
  }

  return (
    <section className="flex flex-col gap-2 border-t border-flv-line pt-2" aria-label="Import pattern" data-testid="pattern-import">
      <div className="flex items-center justify-between gap-2">
        <h3 className={chromeKickerClass()}>Import pattern</h3>
        <button type="button" className={buttonClass} onClick={onClose}>
          Cancel
        </button>
      </div>

      {step.at === 'file' ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={fileId} className={chromeMutedClass()}>
            A DXF (AAMA/ASTM, as CLO, Gerber, Optitex or Seamly2D save it) or an SVG (Seamly2D, Valentina, FreeSewing, or our own download). Its pieces replace this design’s.
          </label>
          <input
            id={fileId}
            type="file"
            accept=".dxf,.svg,image/svg+xml,application/dxf"
            disabled={reading}
            className={fieldClass}
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void read(file)
            }}
          />
        </div>
      ) : null}

      {step.at === 'roles' ? (
        <div className="flex flex-col gap-2" data-testid="pattern-import-roles">
          <p className={chromeMutedClass()}>
            {step.file}: {step.imported.pieces.length} pieces. What is each one?
          </p>
          {step.imported.notes.map((note) => (
            <p key={note} className={chromeMutedClass()}>
              {note}
            </p>
          ))}
          <ul className="flex flex-col gap-2">
            {step.imported.pieces.map((piece) => (
              <li key={piece.key} className="flex flex-wrap items-center gap-2" data-import-piece={piece.key}>
                <Thumbnail piece={piece} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className={cn('truncate', chromeTextClass())}>{piece.name}</span>
                  <span className={chromeMutedClass()}>
                    {cm(piece.widthMm)} × {cm(piece.heightMm)}
                    {piece.quantity > 1 ? `, cut ${piece.quantity}` : ''}
                    {step.imported.mirrors[piece.key] ? ', mirrored' : ''}
                    {piece.exact ? '' : ', curves fitted'}
                  </span>
                </div>
                <select
                  aria-label={`What ${piece.name} is`}
                  name={`role-${piece.key}`}
                  className={cn(fieldClass, 'w-full')}
                  value={step.roles[piece.key] ?? 'other'}
                  onChange={(event) => setStep({ ...step, roles: { ...step.roles, [piece.key]: event.target.value as PieceRole } })}
                >
                  {PIECE_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {ROLE_LABELS[role]}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primaryClass} onClick={() => toSeams(step)}>
              Next: seams
            </button>
            <button type="button" className={buttonClass} onClick={() => setStep({ at: 'file' })}>
              Another file
            </button>
          </div>
        </div>
      ) : null}

      {step.at === 'seams' ? (
        <div className="flex flex-col gap-2" data-testid="pattern-import-seams">
          <p className={chromeMutedClass()}>{step.seams.length ? 'Seams that match in length. Untick any that are wrong; Sew edges adds more afterwards.' : 'No edges matched in length. Sew them with Sew edges after the import.'}</p>
          {step.assembled.notes.map((note) => (
            <p key={note} className={chromeMutedClass()}>
              {note}
            </p>
          ))}
          <ul className="flex flex-col gap-1">
            {step.seams.map((entry, index) => (
              <li key={entry.seam.id}>
                <label className={cn('flex min-h-11 items-center gap-2', chromeTextClass())}>
                  <input
                    type="checkbox"
                    name={`import-seam-${index + 1}`}
                    checked={step.kept[index]}
                    onChange={(event) => setStep({ ...step, kept: step.kept.map((kept, k) => (k === index ? event.target.checked : kept)) })}
                  />
                  <span>
                    {entry.label}: {cm(entry.lengthsMm[0])} and {cm(entry.lengthsMm[1])}
                    {entry.seam.kind === 'ease' ? ', eased' : ''}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primaryClass} onClick={() => use(step)}>
              Use this pattern
            </button>
            <button type="button" className={buttonClass} onClick={() => setStep({ at: 'roles', file: step.file, imported: step.imported, roles: step.roles })}>
              Back to pieces
            </button>
          </div>
        </div>
      ) : null}

      {problem ? (
        <p role="alert" className={cn('text-flv-accent', chromeTextClass())} data-testid="pattern-import-problem">
          {problem}
        </p>
      ) : null}
    </section>
  )
}
