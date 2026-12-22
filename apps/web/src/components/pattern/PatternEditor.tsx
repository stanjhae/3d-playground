import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { retryableLazy } from '../../lib/retryable-lazy'
import { ToolSuspense } from '../ui/ToolBoundary'
import { createPortal } from 'react-dom'

import { track } from '../../lib/assumption-events'
import { commitPattern } from '../../lib/pattern/commit-pattern'
import { usePatternTrimTools } from '../../lib/pattern/trim-tools-store'
import { cn } from '../../lib/cn'
import { useEditorStore } from '../../lib/editor-store'
import {
  CUTOUT_SIZE_LIMITS,
  type SheetEdge,
  type SheetPiece,
  addCutout,
  addPoint,
  describeEdge,
  describeHole,
  EDGE_LENGTH_LIMITS,
  edgeLength,
  edgePath,
  holeOfPoint,
  holePath,
  layoutSheet,
  moveHole,
  movePoint,
  piecePath,
  removeCutout,
  quickEdit,
  quickEditsFor,
  removePoint,
  setEdgeLength,
  sheetEdges,
  slitChoice,
  slitEdit,
  toSheet,
} from '../../lib/pattern/editor-model'
import { keepsOwnFabric } from '../../lib/pattern/fabric-drape'
import { FabricGrid } from '../editor/FabricChooser'
import type { CanonicalPattern, PatternPocket } from '../../lib/pattern/pattern-document'
import { CUTOUT_SHAPES, type CutoutShape, PATTERN_OP_LIMITS, closeSlit } from '../../lib/pattern/pattern-ops'
import { PATTERN_LIMITS } from '../../lib/pattern/pattern-document'
import { patternPresetFor, patternPresetsFor, patternTemplateFor } from '../../lib/pattern/templates'
import { usePatternDrape } from '../../lib/pattern-drape-status'
import { chromeKickerClass, chromeMutedClass, chromeTextClass, framedCardClass } from '../../lib/studio-chrome'
import { patternKeyAction, patternKeyList } from '../../lib/studio-keys'
import { PATTERN_BUILD, STRAIN_MAP, TRIMS } from '../../lib/studio-flags'
import { pickedSide, usePatternBuild } from '../../lib/pattern/build-store'
import { addButton, addButtonSomewhere, addPocket, defaultPocketPiece, defaultTrimPiece, describeTrim, flapButtonAt, flapShape, moveTrim, pocketOutline, pocketStitchRuns, removeTrim, resizePocket } from '../../lib/pattern/trims'
import type { Point2 } from '../../lib/pattern/triangulate'
import { usePatternTrimPick } from '../../lib/pattern/trim-resize-3d'
import { SelectedTrimTools, TrimTools } from './TrimTools'
import { type PatternLink, linkKey, usePatternLink } from '../../lib/pattern/pattern-link'
import { StrainMapControls } from './StrainMapControls'

// The AI suggestion loads only with `VITE_AI_ASSIST`; the literal env read drops its chunk otherwise.
const AiAssist = import.meta.env.VITE_AI_ASSIST === 'true' ? retryableLazy(() => import('./AiAssist')) : null
// Pattern build (pen, seams, placing) loads only with its flag on.
// Reads the env var directly so a build with the flag off drops the chunk (as matchups do).
const PatternBuild = import.meta.env.VITE_FLP_PATTERN_BUILD === 'true' ? retryableLazy(() => import('./PatternBuild')) : null

/** Picked edges while sewing: the first side, and what it's sewn to. */
const PICK_COLOURS = { first: '#dc2626', second: '#2563eb' } as const

type Selection = { pieceId: string; pointId: string } | null
/** An edge by its first point's place on the outline; `seamId` follows a seam whose points shift. */
type EdgeSelection = { pieceId: string; index: number; seamId: string | null } | null
/** A whole cut-out, by its place in the piece's holes. */
type HoleSelection = { pieceId: string; hole: number } | null
type Drag = {
  pieceId: string
  pointId: string
  part: 'point' | 'hi' | 'ho'
  /** Dragging a whole cut-out (by its outline) rather than a point. */
  hole?: number
  start: CanonicalPattern
  from: { x: number; y: number }
  /** Screen pixels to sheet millimetres. */
  mmPerPx: number
}

/** Dragging a pocket or button on the sheet, or a pocket's resize corner. */
type TrimDrag = { id: string; part: 'move' | 'resize'; start: CanonicalPattern; from: { x: number; y: number }; mmPerPx: number; w: number; h: number }

const PIECE_COLOURS = ['#c2410c', '#1d4ed8', '#15803d', '#a16207', '#7e22ce', '#0f766e', '#be123c', '#4d7c0f']

/**
 * Pattern: the garment's pieces on a sheet. Drag a point (or a
 * curve handle) to reshape a piece, or use the quick edits; arrow keys
 * nudge the selected point 1 mm (10 with Shift). Edges are drawn by what
 * sews them: solid in the seam's colour, dashed where open. Select an
 * edge to add a point on it or open a slit in its seam. A selected piece
 * can take a cut-out; drag a cut-out's outline (or its arrow keys) to
 * move it, or its points to reshape it. An edit is
 * committed as one undo step only if the pattern can still be sewn;
 * otherwise it snaps back and says why. The 3D garment re-drapes after
 * each commit.
 */
export default function PatternEditor() {
  const stored = useEditorStore((state) => state.document.pattern?.pattern)
  const drapeState = usePatternDrape((status) => status.state)
  const drapeRuns = usePatternDrape((status) => status.runs)
  const [preview, setPreview] = useState<CanonicalPattern | null>(null)
  const [selected, setSelected] = useState<Selection>(null)
  const [edge, setEdge] = useState<EdgeSelection>(null)
  const [hole, setHole] = useState<HoleSelection>(null)
  /** A piece picked by clicking it, for its cut-out tools. */
  const [pieceFocus, setPieceFocus] = useState<string | null>(null)
  /** A point or edge to focus once the next render has it. */
  const pendingFocus = useRef<string | null>(null)
  const [messages, setMessages] = useState<string[]>([])
  const [announce, setAnnounce] = useState('')
  // The rail is narrow; expanded, the sheet fills the screen for fine work.
  const [expanded, setExpanded] = useState(false)
  const drag = useRef<Drag | null>(null)
  /** Trims (behind `VITE_FLP_TRIMS`): the selected pocket or button, and whether a button waits for a click. */
  // Shared with the 3D drape, whose corner handles resize it (`PatternResizeHandles`).
  const trim = usePatternTrimPick((state) => state.id)
  const setTrim = (id: string | null) => usePatternTrimPick.setState({ id })
  useEffect(() => () => usePatternTrimPick.setState({ id: null }), [])
  // Shared with the pockets and buttons panel above the pieces (`PatternTrimsPanel`).
  const placing = usePatternTrimTools((state) => state.placing)
  const setPlacing = (next: boolean) => usePatternTrimTools.setState({ placing: next })
  useEffect(() => {
    usePatternTrimTools.setState({ sheet: expanded ? 'expanded' : 'docked' })
  }, [expanded])
  useEffect(() => () => usePatternTrimTools.setState({ sheet: 'closed', pieceId: null, placing: false }), [])
  const trimDrag = useRef<TrimDrag | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  /** Pattern build: sewing routes edge picks to the build tools; placing, piece picks. */
  const buildTool = usePatternBuild((state) => (PATTERN_BUILD ? state.tool : null))
  const firstPicks = usePatternBuild((state) => state.first)
  const secondPicks = usePatternBuild((state) => state.second)
  const sewing = buildTool === 'sew'
  const pattern = preview ?? stored
  const sheet = useMemo(() => (pattern ? layoutSheet({ pattern }) : null), [pattern])

  // A stored change (undo, another tab) drops any stale preview.
  useEffect(() => setPreview(null), [stored])

  // A tap on the draped cloth picks its piece here (pattern-link.ts).
  const tapped = usePatternLink((state) => state.tapped)
  const lit = usePatternLink((state) => state.lit)
  const setHover = usePatternLink((state) => state.setHover)

  useEffect(() => {
    if (!tapped) {
      return
    }

    setSelected(null)
    setEdge(null)
    setHole(null)
    setPieceFocus(tapped.pieceId)
    const label = useEditorStore.getState().document.pattern?.pattern.pieces.find((piece) => piece.id === tapped.pieceId)?.label ?? 'A piece'
    setAnnounce(`${label} picked on the garment`)
  }, [tapped])

  useEffect(() => {
    const selector = pendingFocus.current

    if (selector) {
      pendingFocus.current = null
      svgRef.current?.querySelector<SVGElement>(selector)?.focus()
    }
  })

  if (!pattern || !sheet || !stored) {
    return null
  }

  /** Commit if it can be sewn; else snap back and say why. */
  function commit(next: CanonicalPattern, what: string) {
    const result = commitPattern({ next, what })
    setPreview(null)

    if (!result.ok) {
      setMessages(result.messages)
      setAnnounce(`Not applied: ${result.messages[0]}`)
      return false
    }

    setMessages([])

    if (result.changed) {
      setAnnounce(what)
    }

    return true
  }

  /** Says why something can't be done, without changing anything. */
  function refuse(message: string) {
    void track({ name: 'pattern_edit_refused', properties: { action: 'refused' } })
    setMessages([message])
    setAnnounce(`Not applied: ${message}`)
  }

  function selectPoint(pieceId: string, pointId: string) {
    setSelected({ pieceId, pointId })
    setEdge(null)
    setHole(null)
    setTrim(null)
  }

  /** Sewing: an edge picked for the seam being built (or unpicked). */
  function pickEdge(piece: SheetPiece, entry: SheetEdge) {
    const build = usePatternBuild.getState()
    const was = pickedSide(build, { pieceId: piece.id, index: entry.index })
    build.pick({ pieceId: piece.id, index: entry.index })
    const where = describeEdge({ piece, edge: entry })
    setAnnounce(was ? `Unpicked ${where}` : `Picked for the ${build.slot === 'first' ? 'first side' : 'other side'}: ${where}`)
  }

  function selectEdge(piece: SheetPiece, entry: SheetEdge) {
    setSelected(null)
    setHole(null)
    setTrim(null)
    setEdge({ pieceId: piece.id, index: entry.index, seamId: entry.seam?.id ?? null })
    setAnnounce(describeEdge({ piece, edge: entry }))
  }

  function selectHole(piece: SheetPiece, index: number) {
    setSelected(null)
    setEdge(null)
    setTrim(null)
    setHole({ pieceId: piece.id, hole: index })
    setAnnounce(describeHole({ piece, hole: index }))
  }

  function focusCutoutTools() {
    document.querySelector<HTMLSelectElement>('[data-testid="pattern-cutout-tools"] select[name="cutout-shape"]')?.focus()
  }

  function addCutoutTo(pieceId: string, shape: CutoutShape, wMm: number, hMm: number) {
    const result = addCutout({ pattern: stored!, pieceId, shape, wMm, hMm })

    if ('message' in result) {
      refuse(result.message)
      return
    }

    const holes = expandHoles(result.ok ? result.pattern : result.attempted, pieceId)
    const what = `Added a ${shape} cut-out, ${(wMm / 10).toFixed(1)} by ${((shape === 'circle' ? wMm : hMm) / 10).toFixed(1)} cm, to ${labelOf(pieceId)}`

    if (commit(result.ok ? result.pattern : result.attempted, what)) {
      setHole({ pieceId, hole: holes - 1 })
      setSelected(null)
      setEdge(null)
      pendingFocus.current = `[data-hole="${pieceId}:${holes - 1}"]`
    }
  }

  function removeCutoutOf(pieceId: string, index: number) {
    if (commit(removeCutout({ pattern: stored!, pieceId, hole: index }), `Removed cut-out ${index + 1} from ${labelOf(pieceId)}`)) {
      setHole(null)
      setSelected(null)
    }
  }

  function onHoleKey(event: KeyboardEvent<SVGElement>, piece: SheetPiece, index: number) {
    const action = patternKeyAction({ key: event.key, shiftKey: event.shiftKey, metaKey: event.metaKey, ctrlKey: event.ctrlKey, altKey: event.altKey, on: 'hole' })

    if (!action) {
      return
    }

    event.preventDefault()

    if (action.type === 'nudge') {
      const step = Math.abs(action.dx || action.dy)
      commit(moveHole({ pattern: stored!, pieceId: piece.id, hole: index, dx: action.dx, dy: action.dy }), `Moved cut-out ${index + 1} ${step} mm`)
    } else if (action.type === 'removeCutout') {
      removeCutoutOf(piece.id, index)
    } else if (action.type === 'cutout') {
      focusCutoutTools()
    } else if (action.type === 'deselect') {
      setHole(null)
      ;(event.target as SVGElement).blur()
    }
  }

  function addPointOn(pieceId: string, index: number) {
    const added = addPoint({ pattern: stored!, pieceId, index })

    if (added && commit(added.pattern, `Added point ${added.pointId} on ${labelOf(pieceId)}`)) {
      selectPoint(pieceId, added.pointId)
      pendingFocus.current = `[data-point="${pieceId}:${added.pointId}"]`
    }
  }

  function removePointOf(pieceId: string, pointId: string) {
    const removed = removePoint({ pattern: stored!, pieceId, pointId })

    if (!removed.ok) {
      refuse(removed.message)
      return
    }

    if (commit(removed.pattern, `Removed point ${pointId} from ${labelOf(pieceId)}`)) {
      setSelected(null)
    }
  }

  function onPointKey(event: KeyboardEvent<SVGElement>, piece: SheetPiece, pointId: string) {
    const action = patternKeyAction({ key: event.key, shiftKey: event.shiftKey, metaKey: event.metaKey, ctrlKey: event.ctrlKey, altKey: event.altKey, on: 'point' })

    if (!action) {
      return
    }

    event.preventDefault()

    if (action.type === 'nudge') {
      const step = Math.abs(action.dx || action.dy)
      commit(movePoint({ pattern: stored!, pieceId: piece.id, pointId, dx: action.dx, dy: action.dy }), `Nudged ${pointId} ${step} mm`)
    } else if (action.type === 'removePoint') {
      removePointOf(piece.id, pointId)
    } else if (action.type === 'cutout') {
      focusCutoutTools()
    } else if (action.type === 'deselect') {
      setSelected(null)
      ;(event.target as SVGElement).blur()
    }
  }

  function onEdgeKey(event: KeyboardEvent<SVGElement>, piece: SheetPiece, entry: SheetEdge) {
    if (sewing && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault()
      pickEdge(piece, entry)
      return
    }

    const action = patternKeyAction({ key: event.key, shiftKey: event.shiftKey, metaKey: event.metaKey, ctrlKey: event.ctrlKey, altKey: event.altKey, on: 'edge' })

    if (!action) {
      return
    }

    event.preventDefault()

    if (action.type === 'addPoint') {
      addPointOn(piece.id, entry.index)
    } else if (action.type === 'slit') {
      const slider = document.querySelector<HTMLInputElement>('[data-testid="pattern-edge-tools"] input[name="slit-length"]')

      if (slider) {
        slider.focus()
      } else {
        refuse(entry.seam ? 'This seam is too short for a slit.' : 'This edge is open already; pick a sewn edge for a slit.')
      }
    } else if (action.type === 'cutout') {
      focusCutoutTools()
    } else if (action.type === 'deselect') {
      setEdge(null)
      ;(event.target as SVGElement).blur()
    }
  }

  function startDrag(event: PointerEvent<SVGElement>, piece: SheetPiece, pointId: string, part: Drag['part'], holeIndex?: number) {
    const svg = svgRef.current

    if (!svg || !event.isPrimary) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    ;(event.target as Element).setPointerCapture?.(event.pointerId)
    drag.current = {
      pieceId: piece.id,
      pointId,
      part,
      start: stored!,
      from: { x: event.clientX, y: event.clientY },
      mmPerPx: mmPerPxOf(svg, sheet!.width),
      ...(holeIndex === undefined ? {} : { hole: holeIndex }),
    }

    if (holeIndex === undefined) {
      selectPoint(piece.id, pointId)
    } else {
      selectHole(piece, holeIndex)
    }
  }

  function moveDrag(event: PointerEvent<SVGElement>) {
    if (trimDrag.current) {
      moveTrimDrag(event)
      return
    }

    const current = drag.current

    if (!current) {
      return
    }

    const dx = (event.clientX - current.from.x) * current.mmPerPx
    // The sheet's y runs down; the pattern's runs up.
    const dy = -(event.clientY - current.from.y) * current.mmPerPx
    setPreview(
      current.hole === undefined
        ? movePoint({ pattern: current.start, pieceId: current.pieceId, pointId: current.pointId, part: current.part, dx, dy })
        : moveHole({ pattern: current.start, pieceId: current.pieceId, hole: current.hole, dx, dy }),
    )
  }

  function endDrag() {
    if (trimDrag.current) {
      const current = trimDrag.current
      trimDrag.current = null

      if (preview) {
        commit(preview, `${current.part === 'move' ? 'Moved' : 'Resized'} ${trimNameOf(current.id)}`)
      }

      return
    }

    const current = drag.current
    drag.current = null

    if (current && preview) {
      commit(preview, current.hole === undefined ? `Moved ${current.pointId} on ${labelOf(current.pieceId)}` : `Moved cut-out ${current.hole + 1} on ${labelOf(current.pieceId)}`)
    }
  }

  /** "Pocket 1", "Button 2". */
  function trimNameOf(id: string) {
    return describeTrim({ pattern: stored!, id }).split(' on ')[0] || 'the trim'
  }

  function selectTrim(id: string) {
    setSelected(null)
    setEdge(null)
    setHole(null)
    setTrim(id)
  }

  /** The piece new trims go on: the one picked, else the front. */
  function trimPieceId() {
    return toolPieceId ?? defaultTrimPiece({ pattern: stored! })
  }

  function addPocketTo(pieceId: string | null) {
    if (!pieceId) {
      return
    }

    const added = addPocket({ pattern: stored!, pieceId })

    if (!added.ok) {
      refuse(added.message)
      return
    }

    if (commit(added.pattern, `Added a pocket to ${labelOf(pieceId)}`) && added.id) {
      selectTrim(added.id)
      pendingFocus.current = `[data-trim="${added.id}"]`
    }
  }

  function placeButton(added: ReturnType<typeof addButton>, pieceId: string) {
    setPlacing(false)

    if (!added.ok) {
      refuse(added.message)
      return
    }

    if (commit(added.pattern, `Added a button to ${labelOf(pieceId)}`) && added.id) {
      selectTrim(added.id)
      pendingFocus.current = `[data-trim="${added.id}"]`
    }
  }

  function removeTrimOf(id: string) {
    const name = trimNameOf(id)

    if (commit(removeTrim({ pattern: stored!, id }), `Removed ${name}`)) {
      setTrim(null)
    }
  }

  /** A sheet point (SVG user units, y down) for a pointer event. */
  function sheetPoint(event: { clientX: number; clientY: number }): Point2 | null {
    const matrix = svgRef.current?.getScreenCTM()

    if (!matrix) {
      return null
    }

    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    return [point.x, point.y]
  }

  function onTrimKey(event: KeyboardEvent<SVGElement>, id: string) {
    // A trim takes a cut-out's keys: arrows move it, Delete removes it.
    const action = patternKeyAction({ key: event.key, shiftKey: event.shiftKey, metaKey: event.metaKey, ctrlKey: event.ctrlKey, altKey: event.altKey, on: 'hole' })

    if (!action || action.type === 'cutout') {
      return
    }

    event.preventDefault()

    if (action.type === 'nudge') {
      const step = Math.abs(action.dx || action.dy)
      commit(moveTrim({ pattern: stored!, id, dx: action.dx, dy: action.dy }), `Moved ${trimNameOf(id)} ${step} mm`)
    } else if (action.type === 'removeCutout') {
      removeTrimOf(id)
    } else if (action.type === 'deselect') {
      setTrim(null)
      ;(event.target as SVGElement).blur()
    }
  }

  function startTrimDrag(event: PointerEvent<SVGElement>, id: string, part: TrimDrag['part']) {
    const svg = svgRef.current

    if (!svg || !event.isPrimary) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    const pocket = stored!.trims?.pockets?.find((entry) => entry.id === id)

    // Placing a button: a click on a pocket puts it there (a pocket button).
    if (placing) {
      const at = sheetPoint(event)
      const piece = pocket ? sheet!.pieces.find((entry) => entry.id === pocket.piece) : undefined

      if (at && piece) {
        placeButton(addButton({ pattern: stored!, pieceId: piece.id, x: at[0] - piece.offset[0], y: -at[1] - piece.offset[1] }), piece.id)
      }

      return
    }

    ;(event.target as Element).setPointerCapture?.(event.pointerId)
    trimDrag.current = {
      id,
      part,
      start: stored!,
      from: { x: event.clientX, y: event.clientY },
      mmPerPx: mmPerPxOf(svg, sheet!.width),
      w: pocket?.w ?? 0,
      h: pocket?.h ?? 0,
    }
    selectTrim(id)
  }

  function moveTrimDrag(event: PointerEvent<SVGElement>) {
    const current = trimDrag.current!
    const dx = (event.clientX - current.from.x) * current.mmPerPx
    // The sheet's y runs down; the pattern's runs up.
    const dy = -(event.clientY - current.from.y) * current.mmPerPx
    setPreview(
      current.part === 'move'
        ? moveTrim({ pattern: current.start, id: current.id, dx, dy })
        : resizePocket({ pattern: current.start, id: current.id, w: current.w + dx, h: current.h - dy, anchor: 'top-left' }),
    )
  }

  /** How many cut-outs the piece the user sees has in `next`. */
  function expandHoles(next: CanonicalPattern, pieceId: string) {
    return layoutSheet({ pattern: next }).pieces.find((piece) => piece.id === pieceId)?.holes.length ?? 0
  }

  function labelOf(pieceId: string) {
    return stored!.pieces.find((piece) => piece.id === pieceId)?.label ?? 'the piece'
  }

  const edgesOf = new Map(sheet.pieces.map((piece) => [piece.id, sheetEdges({ pattern, piece })]))
  // The selected edge, following its seam if a slit moved its points: as
  // drawn (a preview may have shifted them), and as stored, for its tools.
  const edgePiece = edge ? sheet.pieces.find((piece) => piece.id === edge.pieceId) : undefined
  const drawnEdge = edge && edgePiece ? resolveEdge(edgesOf.get(edgePiece.id)!, edge) : null
  const storedPiece = edge && preview ? layoutSheet({ pattern: stored }).pieces.find((piece) => piece.id === edge.pieceId) : edgePiece
  const toolEdge = edge && storedPiece ? (preview ? resolveEdge(sheetEdges({ pattern: stored, piece: storedPiece }), edge) : drawnEdge) : null
  const selectedPoint = selected ? sheet.pieces.find((piece) => piece.id === selected.pieceId) : undefined
  // A cut-out is selected by its outline, or by one of its points.
  const pointHole = selected && selectedPoint ? holeOfPoint({ piece: selectedPoint, pointId: selected.pointId }) : -1
  const activeHole = hole ?? (selected && pointHole >= 0 ? { pieceId: selected.pieceId, hole: pointHole } : null)
  const holePiece = activeHole ? layoutSheet({ pattern: stored }).pieces.find((piece) => piece.id === activeHole.pieceId) : undefined
  const toolHole = activeHole && holePiece?.holes[activeHole.hole] ? activeHole : null
  // The piece the cut-out tools act on: whatever on it is selected, or the piece clicked.
  const toolPieceId = selected?.pieceId ?? edge?.pieceId ?? hole?.pieceId ?? pieceFocus
  const toolPiece = toolPieceId ? sheet.pieces.find((piece) => piece.id === toolPieceId) : undefined

  const pad = 60
  const viewBox = `${-pad} ${-pad} ${sheet.width + pad * 2} ${sheet.height + pad * 2}`

  const editor = (
    <aside
      className={
        expanded
          ? 'flv-panel fixed inset-2 z-[100] flex flex-col gap-3 overflow-auto bg-flv-paper p-4 shadow-xl sm:inset-6 lg:overflow-hidden'
          : cn(framedCardClass(), 'gap-3')
      }
      data-testid="pattern-editor"
      data-expanded={expanded}
      aria-label="Pattern editor"
      {...(expanded ? { role: 'dialog', 'aria-modal': true } : {})}
      onKeyDown={(event) => {
        if (placing && event.key === 'Escape') {
          setPlacing(false)
          setAnnounce('Button not added')
          return
        }

        if (expanded && event.key === 'Escape') {
          setExpanded(false)
        }
      }}
    >
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      <div className="flex items-baseline justify-between gap-2">
        <p className={chromeKickerClass()}>Pieces</p>
        <span className="flex items-baseline gap-3">
          <span className={chromeMutedClass()} data-testid="pattern-drape-state" data-state={drapeState} data-runs={drapeRuns}>
            {drapeState === 'draping' ? 'Draping…' : drapeState === 'failed' ? 'Couldn’t drape' : 'Draped'}
          </span>
          <button
            type="button"
            onClick={() => setExpanded((open) => !open)}
            aria-expanded={expanded}
            className={cn('min-h-11 border border-flv-line px-3 text-flv-ink hover:text-flv-accent', chromeTextClass())}
          >
            {expanded ? 'Done' : 'Expand'}
          </button>
        </span>
      </div>

      {/* On a phone the docked sheet keeps a gutter each side and a third of the
          screen at most: it takes every touch, so the page is scrolled past it there. */}
      {/* Expanded: the sheet on the left at most of the screen's height, the
          tools in their own scrolling column (stacked under it on a narrow
          screen). Docked, both wrappers drop out of the layout. */}
      <div className={expanded ? 'flex min-h-0 flex-col gap-4 lg:flex-1 lg:flex-row' : 'contents'}>
        <div className={expanded ? 'h-[60vh] shrink-0 lg:h-auto lg:min-h-[60vh] lg:flex-1' : 'max-lg:px-8'}>
          <svg
            ref={svgRef}
            viewBox={viewBox}
            role="group"
            aria-label={`Pattern pieces. ${patternKeyList()
              .map((entry) => `${entry.keys}: ${entry.does}.`)
              .join(' ')}`}
            className={cn('w-full touch-none select-none rounded-sm bg-flv-paper', expanded ? 'h-full' : 'max-lg:max-h-[32dvh]')}
            style={expanded ? undefined : { aspectRatio: `${sheet.width + pad * 2} / ${sheet.height + pad * 2}` }}
            data-testid="pattern-sheet"
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={() => {
              drag.current = null
              setPreview(null)
            }}
          >
            {sheet.pieces.map((piece, index) => {
              const colour = PIECE_COLOURS[index % PIECE_COLOURS.length]!
              const [lx, ly] = toSheet(piece, (piece.box.minX + piece.box.maxX) / 2, (piece.box.minY + piece.box.maxY) / 2)

              return (
                <g key={piece.id} data-piece={piece.id}>
                  <path
                    d={piecePath(piece)}
                    fill={colour}
                    fillOpacity={pieceFocus === piece.id ? 0.2 : 0.12}
                    fillRule="evenodd"
                    stroke="none"
                    data-piece-fill={piece.id}
                    data-focused={pieceFocus === piece.id}
                    className={placing ? 'cursor-crosshair' : undefined}
                    onPointerEnter={() => setHover({ kind: 'piece', pieceId: piece.id })}
                    onPointerLeave={() => setHover(null)}
                    onClick={(event) => {
                      if (placing) {
                        const at = sheetPoint(event)

                        if (at) {
                          // The sheet point in the piece's own frame (`toSheet`, reversed).
                          placeButton(addButton({ pattern: stored, pieceId: piece.id, x: at[0] - piece.offset[0], y: -at[1] - piece.offset[1] }), piece.id)
                        }

                        return
                      }

                      setPieceFocus(piece.id)
                      setAnnounce(`${piece.label} picked`)

                      if (buildTool === 'place') {
                        usePatternBuild.getState().setPlacing(piece.id)
                      }
                    }}
                  />
                  <text x={lx} y={ly} textAnchor="middle" fontSize={44} fill={colour} className="font-body" pointerEvents="none">
                    {piece.label}
                  </text>
                  {edgesOf.get(piece.id)!.map((entry) => {
                    const d = edgePath(piece, entry.index)
                    const isSelected = !sewing && drawnEdge !== null && edgePiece?.id === piece.id && drawnEdge.index === entry.index
                    const picked = sewing ? pickedSide({ first: firstPicks, second: secondPicks }, { pieceId: piece.id, index: entry.index }) : null

                    return (
                      <g key={`edge-${entry.index}`}>
                        {/* Sewn: solid in the seam's colour. Open: dashed in the piece's. */}
                        <path
                          d={d}
                          fill="none"
                          stroke={entry.seam?.colour ?? colour}
                          strokeWidth={isSelected ? 9 : entry.seam ? 5 : 3}
                          strokeDasharray={entry.seam ? undefined : '8 6'}
                          vectorEffect="non-scaling-stroke"
                          pointerEvents="none"
                          data-seam={entry.seam?.id ?? ''}
                        />
                        {picked ? (
                          <path
                            d={d}
                            fill="none"
                            stroke={PICK_COLOURS[picked]}
                            strokeWidth={12}
                            strokeOpacity={0.55}
                            strokeLinecap="round"
                            vectorEffect="non-scaling-stroke"
                            pointerEvents="none"
                            data-picked={picked}
                          />
                        ) : null}
                        <path
                          d={d}
                          fill="none"
                          stroke="transparent"
                          strokeWidth={22}
                          vectorEffect="non-scaling-stroke"
                          tabIndex={0}
                          role="button"
                          aria-label={sewing ? `${describeEdge({ piece, edge: entry })}${picked ? `, picked (${picked === 'first' ? 'first side' : 'sewn to'})` : ''}` : describeEdge({ piece, edge: entry })}
                          aria-pressed={sewing ? picked !== null : isSelected}
                          className="cursor-pointer outline-none focus-visible:stroke-flv-ink/30"
                          data-edge={`${piece.id}:${entry.index}`}
                          onPointerEnter={() => setHover(edgeLink(piece.id, entry))}
                          onPointerLeave={() => setHover(null)}
                          onClick={() => (sewing ? pickEdge(piece, entry) : selectEdge(piece, entry))}
                          onFocus={() => (sewing ? setAnnounce(describeEdge({ piece, edge: entry })) : selectEdge(piece, entry))}
                          onKeyDown={(event) => onEdgeKey(event, piece, entry)}
                        />
                      </g>
                    )
                  })}
                  {piece.holes.map((_, holeIndex) => {
                    const d = holePath(piece, holeIndex)
                    const isSelected = toolHole?.pieceId === piece.id && toolHole.hole === holeIndex

                    return (
                      <g key={`hole-${holeIndex}`}>
                        {/* A cut-out's edge is open: dashed, like a hem. */}
                        <path
                          d={d}
                          fill="none"
                          stroke={colour}
                          strokeWidth={isSelected ? 7 : 3}
                          strokeDasharray="8 6"
                          vectorEffect="non-scaling-stroke"
                          pointerEvents="none"
                        />
                        <path
                          d={d}
                          fill="none"
                          stroke="transparent"
                          strokeWidth={22}
                          vectorEffect="non-scaling-stroke"
                          tabIndex={0}
                          role="button"
                          aria-label={`${describeHole({ piece, hole: holeIndex })}. Arrow keys move it; Delete removes it.`}
                          aria-pressed={isSelected}
                          className="cursor-move outline-none focus-visible:stroke-flv-ink/30"
                          data-hole={`${piece.id}:${holeIndex}`}
                          onPointerDown={(event) => startDrag(event, piece, '', 'point', holeIndex)}
                          onFocus={() => selectHole(piece, holeIndex)}
                          onKeyDown={(event) => onHoleKey(event, piece, holeIndex)}
                        />
                      </g>
                    )
                  })}
                  {[...piece.outline, ...piece.holes.flat()].map((point) => {
                    const [px, py] = toSheet(piece, point.x, point.y)
                    const isSelected = selected?.pieceId === piece.id && selected.pointId === point.id
                    const holeIndex = holeOfPoint({ piece, pointId: point.id })
                    const onHole = holeIndex >= 0
                    const handles = isSelected
                      ? (['hi', 'ho'] as const).filter((part) => point[part]).map((part) => {
                          const [hx, hy] = toSheet(piece, point.x + point[part]![0], point.y + point[part]![1])
                          return (
                            <g key={part}>
                              <line x1={px} y1={py} x2={hx} y2={hy} stroke={colour} strokeWidth={2} vectorEffect="non-scaling-stroke" />
                              <rect
                                x={hx - 14}
                                y={hy - 14}
                                width={28}
                                height={28}
                                fill="white"
                                stroke={colour}
                                strokeWidth={3}
                                vectorEffect="non-scaling-stroke"
                                className="cursor-move"
                                data-handle={`${piece.id}:${point.id}:${part}`}
                                onPointerDown={(event) => startDrag(event, piece, point.id, part)}
                              />
                            </g>
                          )
                        })
                      : null

                    return (
                      <g key={point.id}>
                        {handles}
                        <circle
                          cx={px}
                          cy={py}
                          r={onHole ? (isSelected ? 14 : 9) : isSelected ? 22 : 16}
                          fill={isSelected ? colour : 'white'}
                          stroke={colour}
                          strokeWidth={3}
                          vectorEffect="non-scaling-stroke"
                          tabIndex={0}
                          role="button"
                          aria-label={onHole ? `${piece.label}, cut-out ${holeIndex + 1}, point ${point.id}` : `${piece.label}, point ${point.id}`}
                          aria-pressed={isSelected}
                          className="cursor-move outline-none focus-visible:stroke-flv-ink"
                          data-point={`${piece.id}:${point.id}`}
                          onPointerDown={(event) => startDrag(event, piece, point.id, 'point')}
                          onFocus={() => selectPoint(piece.id, point.id)}
                          onKeyDown={(event) => onPointKey(event, piece, point.id)}
                        />
                      </g>
                    )
                  })}
                  {TRIMS ? (
                    <TrimMarks pattern={pattern} piece={piece} colour={colour} selected={trim} onStart={startTrimDrag} onFocusTrim={selectTrim} onKey={onTrimKey} />
                  ) : null}
                </g>
              )
            })}
          </svg>
        </div>

        <div className={expanded ? 'flex flex-col gap-3 lg:w-[24rem] lg:shrink-0 lg:overflow-y-auto lg:pr-1' : 'contents'} data-testid="pattern-tools">
          {/* The 3D cloth lights what's selected here; this says what it lit. */}
          <LinkSync link={drawnEdge && edgePiece ? edgeLink(edgePiece.id, drawnEdge) : toolPieceId ? { kind: 'piece', pieceId: toolPieceId } : null} />
          <PieceSync pieceId={toolPieceId ?? null} />
          <span
            hidden
            data-testid="pattern-3d-link"
            data-link={linkKey(lit?.link ?? null)}
            data-pieces={lit?.pieces.join(',') ?? ''}
            data-triangles={lit?.triangles ?? 0}
          />

          {STRAIN_MAP ? <StrainMapControls /> : null}

          {toolEdge && storedPiece && !sewing ? (
            <EdgeTools
              key={`${storedPiece.id}:${toolEdge.seam?.id ?? toolEdge.index}`}
              pattern={stored}
              piece={storedPiece}
              edge={toolEdge}
              onAddPoint={() => addPointOn(storedPiece.id, toolEdge.index)}
              onPreview={setPreview}
              onCommit={commit}
              onRefuse={refuse}
            />
          ) : null}

          {selected && selectedPoint ? (
            <div className={cn('flex flex-wrap items-center gap-2', chromeTextClass())} data-testid="pattern-point-tools">
              <span className={chromeMutedClass()}>
                {selectedPoint.label}, point {selected.pointId}
              </span>
              <button
                type="button"
                onClick={() => removePointOf(selected.pieceId, selected.pointId)}
                className={cn('min-h-11 border border-flv-line px-3 text-flv-ink hover:text-flv-accent', chromeTextClass())}
              >
                Remove point
              </button>
            </div>
          ) : null}

          {toolHole && holePiece ? (
            <div className={cn('flex flex-wrap items-center gap-2', chromeTextClass())} data-testid="pattern-hole-tools" role="group" aria-label="Selected cut-out">
              <span className={chromeMutedClass()}>{describeHole({ piece: holePiece, hole: toolHole.hole })}</span>
              <button
                type="button"
                onClick={() => removeCutoutOf(toolHole.pieceId, toolHole.hole)}
                className={cn('min-h-11 border border-flv-line px-3 text-flv-ink hover:text-flv-accent', chromeTextClass())}
              >
                Remove cut-out
              </button>
            </div>
          ) : null}

          {TRIMS && expanded && trim ? <SelectedTrimTools key={trim} pattern={stored} id={trim} onCommit={commit} onRemove={() => removeTrimOf(trim)} /> : null}

          {toolPiece ? (
            <CutoutTools key={toolPiece.id} piece={toolPiece} onAdd={(shape, wMm, hMm) => addCutoutTo(toolPiece.id, shape, wMm, hMm)} />
          ) : null}

          {messages.length > 0 ? (
            <ul role="alert" className={cn('flex flex-col gap-1 border border-flv-accent px-3 py-2 text-flv-accent', chromeTextClass())} data-testid="pattern-issues">
              {messages.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          ) : null}

          {/* In the panel, pockets and buttons have their own group above the pieces. */}
          {TRIMS && expanded ? (
            <TrimTools
              pattern={stored}
              pieceLabel={labelOf(trimPieceId() ?? '')}
              pocketLabel={labelOf(toolPieceId ?? defaultPocketPiece({ pattern: stored }) ?? '')}
              placing={placing}
              onAddPocket={() => addPocketTo(toolPieceId ?? defaultPocketPiece({ pattern: stored! }))}
              onAddButton={(fromKeyboard) => {
                const pieceId = trimPieceId()

                if (!pieceId) {
                  return
                }

                if (fromKeyboard) {
                  placeButton(addButtonSomewhere({ pattern: stored, pieceId }), pieceId)
                } else {
                  setPlacing(!placing)
                }
              }}
              onCommit={commit}
            />
          ) : null}

          {PatternBuild ? (
            <ToolSuspense>
              <PatternBuild pattern={stored} onCommit={commit} onRefuse={refuse} onAnnounce={setAnnounce} />
            </ToolSuspense>
          ) : null}

          <FabricChoice pattern={stored} onPicked={setAnnounce} />

          <QuickEdits pattern={stored} onPreview={setPreview} onCommit={commit} />

          {AiAssist ? (
            <ToolSuspense>
              <AiAssist pattern={stored} onPreview={setPreview} onApply={commit} />
            </ToolSuspense>
          ) : null}

          <Presets pattern={stored} onCommit={commit} />

          <button
            type="button"
            onClick={() => {
              const basis = stored.basis
              const fresh = patternTemplateFor({ templateId: basis.templateId, templateVersion: basis.templateVersion })

              if (fresh) {
                commit(fresh.pattern, 'Pattern reset to the template')
              }
            }}
            className={cn('min-h-11 border border-flv-line px-3 text-flv-muted hover:text-flv-accent', chromeTextClass())}
          >
            Reset pattern
          </button>
        </div>
      </div>
    </aside>
  )

  // Expanded, the editor sits over the whole studio (a portal, so no rail
  // or stage around it can clip or offset it).
  return expanded ? (
    <>
      <p className={chromeMutedClass()}>Editing the pattern in the expanded view.</p>
      {createPortal(editor, document.body)}
    </>
  ) : (
    editor
  )
}

/** "440 mm", "218.5 mm": to a tenth at most. */
function formatEdgeMm(value: number) {
  return `${Math.round(value * 10) / 10} mm`
}

/**
 * Pattern mm per screen pixel. Read from the SVG's own transform, so it holds
 * whatever box the sheet is fitted into (the expanded sheet letterboxes).
 */
function mmPerPxOf(svg: SVGSVGElement, fallbackWidth: number) {
  const scale = svg.getScreenCTM()?.a

  if (scale && scale > 0) {
    return 1 / scale
  }

  const viewWidth = svg.viewBox.baseVal.width || fallbackWidth
  return viewWidth / Math.max(1, svg.getBoundingClientRect().width)
}

/**
 * The cloths offered here: one of each, in rough order from light to stiff
 * (the M6 ones only behind `VITE_MORE_FABRICS`, `FabricGrid`).
 */
const PATTERN_CLOTHS = [
  'organza',
  'chiffon',
  'silk',
  'satin',
  'crepe',
  'jersey',
  'velvet',
  'cotton',
  'linen',
  'wool',
  'tweed',
  'corduroy',
  'denim',
  'canvas',
  'vinyl',
  'leather',
] as const

/**
 * The cloth the pattern is cut from. Picking one sets the garment's
 * fabric and, as the same undo step, every piece's but the hood's and
 * any trim's, so the drape re-runs in it (B3).
 */
function FabricChoice({ pattern, onPicked }: { pattern: CanonicalPattern; onPicked: (message: string) => void }) {
  const main = pattern.pieces.find((piece) => !keepsOwnFabric({ piece, pattern }))
  const cutFrom = main?.fabric ?? 'jersey'

  // The same picker as the Color step's, on the same `base.fabric` (writer W).
  return (
    <fieldset className="flex flex-col gap-2" data-testid="pattern-fabric">
      <legend className={chromeKickerClass()}>Fabric</legend>
      <p className={chromeMutedClass()} data-testid="pattern-cut-from" data-fabric={cutFrom}>
        Drapes as {cutFrom}
      </p>
      <FabricGrid order={PATTERN_CLOTHS} onPicked={({ name }) => onPicked(`Fabric: ${name}`)} />
    </fieldset>
  )
}

/**
 * Other starting patterns the template offers (the trousers' shorts): each
 * replaces the pattern, as "Reset pattern" does, with the template's frames.
 */
function Presets({ pattern, onCommit }: { pattern: CanonicalPattern; onCommit: (next: CanonicalPattern, label: string) => void }) {
  const { templateId, templateVersion } = pattern.basis
  const presets = patternPresetsFor({ templateId, templateVersion })

  if (presets.length === 0) {
    return null
  }

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Start from">
      <span className={chromeMutedClass()}>Start from</span>
      {presets.map((preset) => (
        <button
          key={preset.id}
          type="button"
          onClick={() => {
            const next = patternPresetFor({ templateId, templateVersion, preset: preset.id })

            if (next) {
              onCommit(next.pattern, `Pattern set to ${preset.label.toLowerCase()}`)
            }
          }}
          className={cn('min-h-11 border border-flv-line px-3 text-flv-ink hover:text-flv-accent', chromeTextClass())}
        >
          {preset.label}
        </button>
      ))}
    </div>
  )
}

/** Named, bounded edits: each slider measures from the pattern as it was picked up. */
function QuickEdits({
  pattern,
  onPreview,
  onCommit,
}: {
  pattern: CanonicalPattern
  onPreview: (pattern: CanonicalPattern | null) => void
  onCommit: (pattern: CanonicalPattern, what: string) => void
}) {
  const [active, setActive] = useState<{ id: string; mm: number; base: CanonicalPattern } | null>(null)

  return (
    <fieldset className="flex flex-col gap-2" data-testid="pattern-quick-edits">
      <legend className={chromeKickerClass()}>Quick edits</legend>
      {quickEditsFor({ pattern }).map((edit) => {
        const value = active?.id === edit.id ? active.mm : 0

        const finish = (mm: number) => {
          const base = active?.base ?? pattern
          setActive(null)
          const result = quickEdit({ pattern: base, id: edit.id, mm })

          // A refused edit is still handed over, so the editor can say why.
          onCommit(result.ok ? result.pattern : result.attempted, `${edit.label} ${mm > 0 ? '+' : ''}${mm} mm`)
        }

        return (
          <label key={edit.id} className="flex flex-col gap-1">
            <span className="flex items-baseline justify-between gap-2">
              <span className={chromeMutedClass()}>{edit.label}</span>
              <span className={chromeMutedClass()} data-quick-value={edit.id}>
                {value < 0 ? `−${-value} mm` : `+${value} mm`}
              </span>
            </span>
            <input
              type="range"
              name={edit.id}
              aria-label={`${edit.label}, change in millimetres`}
              min={edit.limits.min}
              max={edit.limits.max}
              step={5}
              value={value}
              onChange={(event) => {
                const mm = Number.parseInt(event.target.value, 10)
                const base = active?.base ?? pattern
                setActive({ id: edit.id, mm, base })
                const result = quickEdit({ pattern: base, id: edit.id, mm })
                onPreview(result.ok ? result.pattern : null)
              }}
              onPointerUp={(event) => finish(Number.parseInt((event.target as HTMLInputElement).value, 10))}
              onKeyUp={(event) => {
                if (event.key.startsWith('Arrow') || event.key === 'Home' || event.key === 'End' || event.key.startsWith('Page')) {
                  finish(Number.parseInt((event.target as HTMLInputElement).value, 10))
                }
              }}
              className="w-full accent-flv-accent"
            />
          </label>
        )
      })}
    </fieldset>
  )
}

const CUTOUT_LABELS: Record<CutoutShape, string> = { circle: 'Circle', oval: 'Oval', teardrop: 'Teardrop', keyhole: 'Keyhole' }

/** "Add cut-out" for the selected piece: a shape and a size, placed in its middle. */
function CutoutTools({ piece, onAdd }: { piece: SheetPiece; onAdd: (shape: CutoutShape, wMm: number, hMm: number) => void }) {
  const [shape, setShape] = useState<CutoutShape>('circle')
  const [wMm, setWMm] = useState(80)
  const [hMm, setHMm] = useState(100)
  const full = piece.holes.length >= PATTERN_LIMITS.holesPerPiece
  const fieldClass = cn('min-h-11 border border-flv-line bg-flv-paper px-2 text-flv-ink', chromeTextClass())
  const size = (value: string) => Math.min(CUTOUT_SIZE_LIMITS.max, Math.max(CUTOUT_SIZE_LIMITS.min, Number.parseInt(value, 10) || CUTOUT_SIZE_LIMITS.min))

  return (
    <fieldset className="flex flex-col gap-2 border border-flv-line px-3 py-2" data-testid="pattern-cutout-tools">
      <legend className={chromeKickerClass()}>Cut-out on {piece.label}</legend>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          <span className={chromeMutedClass()}>Shape</span>
          <select name="cutout-shape" value={shape} onChange={(event) => setShape(event.target.value as CutoutShape)} className={fieldClass}>
            {CUTOUT_SHAPES.map((entry) => (
              <option key={entry} value={entry}>
                {CUTOUT_LABELS[entry]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className={chromeMutedClass()}>{shape === 'circle' ? 'Across, mm' : 'Width, mm'}</span>
          <input
            type="number"
            name="cutout-width"
            min={CUTOUT_SIZE_LIMITS.min}
            max={CUTOUT_SIZE_LIMITS.max}
            step={5}
            value={wMm}
            onChange={(event) => setWMm(size(event.target.value))}
            className={cn(fieldClass, 'w-24')}
          />
        </label>
        {shape === 'circle' ? null : (
          <label className="flex flex-col gap-1">
            <span className={chromeMutedClass()}>Height, mm</span>
            <input
              type="number"
              name="cutout-height"
              min={CUTOUT_SIZE_LIMITS.min}
              max={CUTOUT_SIZE_LIMITS.max}
              step={5}
              value={hMm}
              onChange={(event) => setHMm(size(event.target.value))}
              className={cn(fieldClass, 'w-24')}
            />
          </label>
        )}
        <button
          type="button"
          disabled={full}
          onClick={() => onAdd(shape, wMm, shape === 'circle' ? wMm : hMm)}
          className={cn('min-h-11 border border-flv-line px-3 text-flv-ink hover:text-flv-accent disabled:opacity-50', chromeTextClass())}
        >
          Add cut-out
        </button>
      </div>
      {full ? <p className={chromeMutedClass()}>{piece.label} has {PATTERN_LIMITS.holesPerPiece} cut-outs, the most a piece can take.</p> : null}
    </fieldset>
  )
}

/** The edge a selection names: its index, or, if a seam has moved, the first edge that seam sews. */
function resolveEdge(edges: SheetEdge[], selection: NonNullable<EdgeSelection>) {
  const at = edges[selection.index]

  if (selection.seamId && at?.seam?.id !== selection.seamId) {
    return edges.find((entry) => entry.seam?.id === selection.seamId) ?? null
  }

  return at ?? null
}

/** What the selected edge offers: a point halfway along, and a slit when a seam sews it. */
function EdgeTools({
  pattern,
  piece,
  edge,
  onAddPoint,
  onPreview,
  onCommit,
  onRefuse,
}: {
  pattern: CanonicalPattern
  piece: SheetPiece
  edge: SheetEdge
  onAddPoint: () => void
  onPreview: (pattern: CanonicalPattern | null) => void
  onCommit: (pattern: CanonicalPattern, what: string) => boolean
  onRefuse: (message: string) => void
}) {
  const choice = slitChoice({ pattern, pieceId: piece.id, index: edge.index })
  const [mm, setMm] = useState(() => (choice ? choice.current || Math.min(150, choice.max) : 0))
  const measured = edgeLength({ pattern, pieceId: piece.id, index: edge.index })
  const [lengthDraft, setLengthDraft] = useState(() => (measured === null ? '' : String(Math.round(measured))))
  const buttonClass = cn('min-h-11 border border-flv-line px-3 text-flv-ink hover:text-flv-accent', chromeTextClass())

  // A typed length moves the edge's end point along it, then checks and re-sews like a drag.
  function applyLength() {
    const result = setEdgeLength({ pattern, pieceId: piece.id, index: edge.index, mm: Number.parseFloat(lengthDraft) })

    if (!result.ok) {
      onRefuse(result.message)
      return
    }

    if (onCommit(result.pattern, `Edge ${edge.from} to ${edge.to} on ${piece.label} set to ${Math.round(result.lengthMm)} mm`)) {
      setLengthDraft(String(Math.round(result.lengthMm)))
    }
  }

  function preview(next: number) {
    if (!choice) {
      return
    }

    const result = slitEdit({ pattern, pieceId: piece.id, seamId: choice.seamId, mm: next })
    onPreview(result.ok ? result.pattern : null)
  }

  return (
    <div className="flex flex-col gap-2 border border-flv-line px-3 py-2" data-testid="pattern-edge-tools" role="group" aria-label="Selected edge">
      <p className={chromeMutedClass()}>{describeEdge({ piece, edge })}</p>
      {measured === null ? null : (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className={chromeMutedClass()}>Length, mm</span>
            <input
              type="number"
              name="edge-length"
              inputMode="decimal"
              min={EDGE_LENGTH_LIMITS.min}
              max={EDGE_LENGTH_LIMITS.max}
              step={1}
              value={lengthDraft}
              onChange={(event) => setLengthDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  applyLength()
                }
              }}
              aria-describedby={`edge-length-now-${piece.id}-${edge.index}`}
              className={cn('min-h-11 w-24 border border-flv-line bg-flv-paper px-2 text-flv-ink', chromeTextClass())}
            />
          </label>
          <button type="button" onClick={applyLength} className={buttonClass}>
            Set length
          </button>
          <span id={`edge-length-now-${piece.id}-${edge.index}`} className={cn('self-center', chromeMutedClass())} data-edge-length={Math.round(measured * 10) / 10}>
            Now {formatEdgeMm(measured)}; its end point moves along the edge
          </span>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onAddPoint} className={buttonClass}>
          Add point
        </button>
        {choice && choice.current > 0 ? (
          <button
            type="button"
            onClick={() => onCommit(closeSlit({ pattern, seamId: choice.seamId }), `Closed the slit in seam ${choice.seamId}`)}
            className={buttonClass}
          >
            Close slit
          </button>
        ) : null}
      </div>
      {choice ? (
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1">
            <span className="flex items-baseline justify-between gap-2">
              <span className={chromeMutedClass()}>Slit length</span>
              <span className={chromeMutedClass()} data-slit-value>
                {(mm / 10).toFixed(1)} cm
              </span>
            </span>
            <input
              type="range"
              name="slit-length"
              aria-label="Slit length, millimetres up from the hem"
              min={PATTERN_OP_LIMITS.slit.min}
              max={choice.max}
              step={5}
              value={mm}
              onChange={(event) => {
                const next = Number.parseInt(event.target.value, 10)
                setMm(next)
                preview(next)
              }}
              onBlur={() => onPreview(null)}
              className="w-full accent-flv-accent"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              const result = slitEdit({ pattern, pieceId: piece.id, seamId: choice.seamId, mm })
              // A refused slit is still handed over, so the editor can say why.
              onCommit(result.ok ? result.pattern : result.attempted, `Slit of ${(mm / 10).toFixed(1)} cm in seam ${choice.seamId}`)
            }}
            className={buttonClass}
          >
            {choice.current > 0 ? 'Update slit' : 'Add slit here'}
          </button>
        </div>
      ) : edge.seam ? (
        <p className={chromeMutedClass()}>This seam is too short for a slit.</p>
      ) : null}
    </div>
  )
}

/**
 * A piece's pockets and buttons on the sheet: each pocket filled lightly,
 * its topstitch dashed just inside its sewn edges, and (selected) a corner
 * to resize it by; each button a ringed dot. Both drag to move, and take
 * the arrow keys and Delete when focused, like a cut-out. A pocket's flap
 * is drawn over it (outlined, its seam dashed); it moves with its pocket.
 */
function TrimMarks({
  pattern,
  piece,
  colour,
  selected,
  onStart,
  onFocusTrim,
  onKey,
}: {
  pattern: CanonicalPattern
  piece: SheetPiece
  colour: string
  selected: string | null
  onStart: (event: PointerEvent<SVGElement>, id: string, part: 'move' | 'resize') => void
  onFocusTrim: (id: string) => void
  onKey: (event: KeyboardEvent<SVGElement>, id: string) => void
}) {
  const pockets = pattern.trims?.pockets?.filter((entry) => entry.piece === piece.id) ?? []
  const buttons = pattern.trims?.buttons?.filter((entry) => entry.piece === piece.id) ?? []
  const path = (ring: readonly Point2[], closed: boolean) =>
    ring.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${toSheet(piece, x, y).join(' ')}`).join(' ') + (closed ? ' Z' : '')

  if (pockets.length === 0 && buttons.length === 0) {
    return null
  }

  /** The flap over a pocket, drawn but not grabbed: dragging the pocket moves both. */
  const flapMark = (pocket: PatternPocket) => {
    const flap = flapShape(pocket)

    if (!flap) {
      return null
    }

    const button = flapButtonAt(pocket)
    const at = button ? toSheet(piece, button[0], button[1]) : null

    return (
      <g pointerEvents="none" data-trim-flap={pocket.id}>
        <path d={path(pocketOutline(flap), true)} fill={colour} fillOpacity={0.14} stroke={colour} strokeWidth={2} vectorEffect="non-scaling-stroke" />
        {pocketStitchRuns(flap, 5).map((run, index) => (
          <path key={index} d={path(run, false)} fill="none" stroke={colour} strokeWidth={2} strokeDasharray="6 5" vectorEffect="non-scaling-stroke" />
        ))}
        {at ? <circle cx={at[0]} cy={at[1]} r={10} fill="white" stroke={colour} strokeWidth={2} vectorEffect="non-scaling-stroke" /> : null}
      </g>
    )
  }

  return (
    <g data-trims={piece.id}>
      {pockets.map((pocket) => {
        const isSelected = selected === pocket.id
        const [cx, cy] = toSheet(piece, pocket.x + pocket.w / 2, pocket.y - pocket.h / 2)

        return (
          <g key={pocket.id}>
            <path
              d={path(pocketOutline(pocket), true)}
              fill={colour}
              fillOpacity={isSelected ? 0.32 : 0.2}
              stroke={colour}
              strokeWidth={isSelected ? 6 : 3}
              vectorEffect="non-scaling-stroke"
              tabIndex={0}
              role="button"
              aria-label={`${describeTrim({ pattern, id: pocket.id })}. Arrow keys move it; Delete removes it.`}
              aria-pressed={isSelected}
              className="cursor-move outline-none focus-visible:stroke-flv-ink"
              data-trim={pocket.id}
              onPointerDown={(event) => onStart(event, pocket.id, 'move')}
              onFocus={() => onFocusTrim(pocket.id)}
              onKeyDown={(event) => onKey(event, pocket.id)}
            />
            {/* The topstitch, dashed, as it's sewn. */}
            {pocketStitchRuns(pocket, 5).map((run, index) => (
              <path key={index} d={path(run, false)} fill="none" stroke={colour} strokeWidth={2} strokeDasharray="6 5" vectorEffect="non-scaling-stroke" pointerEvents="none" data-trim-stitch={pocket.id} />
            ))}
            {flapMark(pocket)}
            {isSelected ? (
              <rect
                x={cx - 14}
                y={cy - 14}
                width={28}
                height={28}
                fill="white"
                stroke={colour}
                strokeWidth={3}
                vectorEffect="non-scaling-stroke"
                className="cursor-nwse-resize"
                data-trim-resize={pocket.id}
                onPointerDown={(event) => onStart(event, pocket.id, 'resize')}
              />
            ) : null}
          </g>
        )
      })}
      {buttons.map((button) => {
        const isSelected = selected === button.id
        const [bx, by] = toSheet(piece, button.x, button.y)
        // Drawn at least as big as a point, so it can be grabbed on a small sheet.
        const r = Math.max(button.size / 2, 14)

        return (
          <g key={button.id}>
            <circle
              cx={bx}
              cy={by}
              r={r}
              fill={isSelected ? colour : 'white'}
              stroke={colour}
              strokeWidth={3}
              vectorEffect="non-scaling-stroke"
              tabIndex={0}
              role="button"
              aria-label={`${describeTrim({ pattern, id: button.id })}. Arrow keys move it; Delete removes it.`}
              aria-pressed={isSelected}
              className="cursor-move outline-none focus-visible:stroke-flv-ink"
              data-trim={button.id}
              onPointerDown={(event) => onStart(event, button.id, 'move')}
              onFocus={() => onFocusTrim(button.id)}
              onKeyDown={(event) => onKey(event, button.id)}
            />
            <circle cx={bx} cy={by} r={r * 0.3} fill={isSelected ? 'white' : colour} pointerEvents="none" />
          </g>
        )
      })}
    </g>
  )
}

/** An edge's link to the cloth: its seam (both sides), or the edge alone when it's open. */
function edgeLink(pieceId: string, edge: SheetEdge): PatternLink {
  return edge.seam ? { kind: 'seam', seamId: edge.seam.id } : { kind: 'edge', pieceId, index: edge.index }
}

/** Tells the pockets and buttons panel which piece is picked, so new ones go on it. */
function PieceSync({ pieceId }: { pieceId: string | null }) {
  useEffect(() => usePatternTrimTools.setState({ pieceId }), [pieceId])
  return null
}

/** Hands the editor's selection to the 3D cloth, and lets it go when the editor closes. */
function LinkSync({ link }: { link: PatternLink | null }) {
  const key = linkKey(link)

  useEffect(() => {
    usePatternLink.getState().setSelected(link)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(
    () => () => {
      usePatternLink.getState().setSelected(null)
      usePatternLink.getState().setHover(null)
    },
    [],
  )

  return null
}
