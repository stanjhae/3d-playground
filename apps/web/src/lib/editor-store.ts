import type { GradientDirection } from './base-gradient.ts'
import type { PublicationLicence, RemixLink } from './flp-api/contract'
import type { MotifId } from './base-motifs'
import { isLibraryAssetId } from './library-assets'
import { isReadyPrintLayer, readyPrint, storedPrintTile } from './ready-prints'
import { patternAvailable, patternFit } from './pattern-fit'
import type { CanonicalPattern, PatternFabric } from './pattern/pattern-document'
import type { CanonicalCustomFabric } from './fabric-import/custom-fabric'
import type { ImportedCustomFabric } from './fabric-import/import-fabric'
import { drapeFabricFor, withDrapeFabric } from './pattern/fabric-drape'
import type { CanonicalCommand } from './canonical-commands'
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'

import { avatarMeasurementsFor, DEFAULT_AVATAR_MEASUREMENTS } from './avatars'
import type { AvatarMeasurements } from './avatar-geometry'
import { registerEditorStore } from './editor-store-handle'
import { garmentPanels } from './garments'
import {
  applyCommand,
  canRedo,
  canUndo,
  createCommandStack,
  editsLockedLayer,
  redoCommand,
  undoCommand,
  type CommandStack,
  type DesignCommand,
  type LayerPatch,
} from './design-commands'
import { type CreateStepId, forcesClothView, isCreateStepId } from './create-steps'
import {
  cloneDocument,
  createEmptyDocument,
  createObjectId,
  documentFromDesign,
  isLockedLayer,
  oppositePanel,
  type DesignDocument,
  type DesignLayer,
  type GraphicLayer,
  type NeckId,
  type PanelId,
  type PatternId,
  type StructuralParams,
  type Stroke,
  type StrokePoint,
  type StrokeTool,
  type TextFace,
  type TextLayer,
} from './design-document'
import {
  READABLE_WORD_SCALE,
  fittedTextScale,
  layerBox,
  panelTrueAspect,
  placeablePoseMatches,
  type LayerEdit,
  placementScale,
  twoLines,
} from './layer-hit'
import { isCanonicalGarment } from './concept-flags'
import { panelSurface, resolveTemplate, templateForGarment } from './template-manifest'
import type {
  Design,
  DesignMethod,
  GarmentId,
  MaterialOverride,
} from './design-schema'
import { resolveGarmentId } from './design-schema'
import { DEFAULT_BACKGROUND, isBackgroundId, type BackgroundId } from './backgrounds'
import {
  listSnapshots,
  rememberSnapshot,
  type DesignSnapshot,
} from './design-snapshots'
import type { SurfaceChoice } from './fabric-detail'
import { baseFabricFor, getFabricById } from './fabrics'
import { isSafeLayerSrc } from './look-thumbnail'
import { INK_COLORS, INK_WIDTHS, TYPE_SIZES } from './paint-colors'
import {
  type TeeEngine,
  basePatternCommand,
  baseStyleCommand,
  blendPointsCommand,
  createTeeEngine,
  limitMessage,
  loadTeeEngine,
  documentNotice,
  redoTee,
  runTeeCommand,
  runTranslated,
  strokeLayerId,
  strokeRefusal,
  teeColourwayDocument,
  teeRenderDocument,
  undoTee,
} from './editor-canonical'
import { newColourwayCloth } from './colourway-cloth'
import { cleanColourwayName, nextColourwayName } from './colourways'
import { type ImportNote, toColor, wrapAngle } from './legacy-import'
import {
  type CanonicalBlendPoint,
  type CanonicalColourway,
  type Color,
  type CanonicalDocument,
  type CanonicalFabricId,
  type CanonicalFillLayer,
  COLOURWAY_LIMITS,
  type CanonicalPanelId,
  type GarmentBase,
  type FillPattern,
  CANONICAL_LIMITS,
  panelIdsOf,
  withClothColor,
} from './canonical-document'
import {
  type CanonicalFillPatch,
  findLayer,
  replaceDocument,
  replaceDocumentUndoable,
} from './canonical-commands'
import { upgradeToCurrentTemplate } from './template-upgrade'
import { canonicalPanel, renderPanel, renderPanelSurface, rendersMirrored } from './render-projection'
import { editTrims, mapTrimPanels, placedTrims, type TrimEdit, type TrimEditResult } from './trims/garment-trims'
import { acrossFace, faceMiddle, fitDocumentToPrintFaces, fitPanelToPrintFace, fitToPrintFace, freeSlotShift, printFace, printSpot } from './print-face'
import { NUDGE_MERGE_MS } from './studio-keys'
import { clampShape, type GarmentShape, type ShapeSpec } from './garment-shape-params'
import { writableShapeSpec } from './shape-beta'
import { clampLayerScale } from './layer-scale'
import { roundPlacement } from './transform-fields'
import type { LayerMove } from './multi-select'
import { STARTER_DESIGNS } from './starter-designs'
import { layerNameMessage } from './glyph-coverage'
import { textInkFor } from './cloth-color'
import {
  type TextStyleFlags,
  type TextStylePatch,
  applyTextStylePatch,
  textLines,
  textStyleOf,
  textStylePatchChanges,
  tidyTextContent,
} from './text-style'
import { letterHeightCm, panelPrintSize } from './print-resolution'
import { normalizeRecolor } from './svg-recolor'
import { type TextRepeatResult, repeatSpots } from './text-repeat'
import type { DrawView } from './studio-camera'
import type { DesignTool } from './studio-entries'

export type EditorMode = 'design' | 'atelier'

export type CloudContext = {
  designId: string
  headSeq: number
  title: string
  description?: string
  /** When the server stored the head that is open. ISO time. */
  savedAt?: string
  /**
   * Set on a remix: the original while it is still public, else null, and
   * the freest licence it may be published under (its source's; left out
   * by a server from before licences).
   */
  remix?: { from: RemixLink | null; licenceCap?: PublicationLicence }
  /**
   * The store revision the server holds as this head, when it is older than
   * the open document: a design made from a draft on its first change
   * (`attachCloud`) while later edits were still coming in. Autosave saves
   * from there; left out, the open document is what the head holds.
   */
  savedRevision?: number
}
export type StudioView = 'draw' | 'cloth'
export type EditorPaintTool = StrokeTool
export type CreateStep = CreateStepId
/**
 * The Design step's tools. Each shows its own panel; none changes the design.
 * Kept with the step bar's entries (`studio-entries.ts`): `trims` is the
 * "Sewing pattern & pockets" entry's tool, `sketch` and `patterns` their own.
 */
export { DESIGN_TOOLS, type DesignTool } from './studio-entries'
export type CameraPreset = 'front' | 'threeQuarter' | 'back' | 'left' | 'right' | 'orbit'
export type AngleCameraPreset = Exclude<CameraPreset, 'orbit'>
export type BasePatternId = 'solid' | 'stripe' | 'check' | 'gradient' | 'blend' | MotifId

export type { AvatarMeasurements } from './avatar-geometry'

export const BASE_FINISH_PRESETS = [
  { id: 'matte', label: 'Matte', fabricId: 'cotton' },
  { id: 'silk', label: 'Silk', fabricId: 'silk' },
  { id: 'wool', label: 'Wool', fabricId: 'wool' },
  { id: 'denim', label: 'Denim', fabricId: 'denim' },
  { id: 'leather', label: 'Leather', fabricId: 'leather' },
  { id: 'linen', label: 'Linen', fabricId: 'linen' },
  { id: 'satin', label: 'Satin', fabricId: 'satin' },
  { id: 'jersey', label: 'Jersey', fabricId: 'jersey' },
  { id: 'chiffon', label: 'Chiffon', fabricId: 'chiffon' },
  { id: 'canvas', label: 'Canvas', fabricId: 'canvas' },
] as const

export type BaseFinishId = (typeof BASE_FINISH_PRESETS)[number]['id'] | string

/**
 * A fill's settings as the studio shows them (writer W): in render space,
 * like every layer the store hands out, so a mirrored back turns the way it
 * looks. `colors` is for a stripe or check fill only.
 */
export type FillPatch = {
  tile?: number
  rotation?: number
  offsetX?: number
  offsetY?: number
  colors?: [string, string]
}

/** A new fill's repeat: about five across the panel. */
export const DEFAULT_FILL_TILE = 0.2

type EditorState = {
  mode: EditorMode
  selectedMeshName: string | null
  fabricId: string | null
  colorId: string | null
  garmentId: GarmentId
  overrides: MaterialOverride[]
  document: DesignDocument
  /** Canonical content revision; 2D, 3D and saving key on it (E01 #152). */
  revision: number
  /** What the last load changed or left out (legacy import, #141). */
  importNotes: ImportNote[]
  /** A refused command or an over-limit document, in words (#162). */
  limitNotice: string | null
  /**
   * The shape a slider shows while it is dragged, before `setShape` commits
   * it as one undo step; null when nothing is being dragged.
   */
  shapePreview: GarmentShape | null
  /** The owned cloud design open in the studio, if any (A05 #149). */
  cloud: CloudContext | null
  /** Bumped by every `loadCanonical`, so autosave restarts on a reload. */
  cloudLoad: number
  /**
   * The cloud design being opened (`beginCloudOpen`) until `loadCanonical`
   * lands it: its fresh start on Draw was already made, so a tool picked
   * while it opened is kept.
   */
  openingDesignId: string | null
  title: string
  author: string
  lastPublished: Omit<Design, 'id' | 'votes'> | null
  lookSerial: number
  paintPanel: PanelId
  paintTool: EditorPaintTool
  paintColor: string
  paintWidth: number
  paintOpacity: number
  paintHardness: number
  studioView: StudioView
  activeStroke: Stroke | null
  selectedLayerId: string | null
  /**
   * The pocket or button picked in the Trims tool (`garment-trims.ts`), or
   * 'collar'. Picking a layer lets it go, and leaving the tool does too.
   */
  selectedTrimId: string | null
  /**
   * Items picked together with the selected one (multi-select, 1 Dec). It
   * counts only while it holds `selectedLayerId`, so any other way of
   * selecting ends it: read it through `selectionIds`.
   */
  multiSelection: string[]
  activeLayerEdit: LayerEdit | null
  textFace: TextFace
  textScale: number
  /** Bold, italic, underline and alignment the next word takes, as Font and Size do. */
  textStyle: TextStyleFlags
  /**
   * The ink new words take. Null follows the cloth: dark on light, light on
   * dark (`textInkFor`). Words no longer take the brush colour.
   */
  textColor: string | null
  typeDraft: string
  snapshots: DesignSnapshot[]
  undoCount: number
  redoCount: number
  createStep: CreateStep
  designTool: DesignTool
  // Draw tool held for turning the garment instead of inking it.
  rotateView: boolean
  /** A side picked from its tab, lit on the 3D garment for a moment. */
  panelFlash: PanelId | null
  publishTags: string[]
  publishMethod: DesignMethod | null
  challengeId: string | null
  avatarId: string | null
  /** True while publishing photographs the garment without its figure. */
  avatarHidden: boolean
  avatarMeasurements: AvatarMeasurements
  cameraPreset: CameraPreset
  capturingAngles: boolean
  /** The stage's background (`backgrounds.ts`), saved with a canonical design. */
  background: BackgroundId
  basePatternId: BasePatternId
  baseFinishId: BaseFinishId
  /**
   * The garment's saved cloth on a canonical garment (`base.fabric`, writer
   * W), read from the document so undo and reloads keep the picker true.
   * Null when none is chosen, and on the legacy stack.
   */
  baseFabricId: CanonicalFabricId | null
  /**
   * The imported fabric the garment is made of (`base.customFabric`), read
   * from the document like `baseFabricId`; null when none.
   */
  baseCustomFabric: CanonicalCustomFabric | null
  /**
   * The fabric last imported on this design, kept while another cloth is
   * picked so its swatch can be picked again. Cleared by removing it.
   */
  recentImport: ImportedCustomFabric | null
  /**
   * The canonical garment's base (kind, colours, size, turn), read from the
   * document so the pattern controls follow undo and reloads. Null on the
   * legacy stack.
   */
  garmentBase: GarmentBase | null
  /**
   * The design's colourways (2 Dec), read from the document; null when it
   * offers none, and on the legacy stack.
   */
  colourways: CanonicalColourway[] | null
  /**
   * The colourway the 3D and flat views show: an id after the first, or
   * null for the design as drawn. A view setting, not saved: edits still
   * change the design itself, and publishing shows the first.
   */
  colourwayShown: string | null
  /** Surface relief shown on chosen fabrics; a view setting, not saved. */
  surface: SurfaceChoice
  /**
   * The 2D sides show only the garment's outline and what was drawn, not its
   * colour or pattern, so a busy print doesn't hide the shape (tester, 22 Nov).
   * A view setting, not saved.
   */
  outlineOnly: boolean
  setMode: ({ mode }: { mode: EditorMode }) => void
  selectMesh: ({ selectedMeshName }: { selectedMeshName: string | null }) => void
  setGarmentId: ({ garmentId }: { garmentId: GarmentId }) => void
  applyFabric: ({
    fabricId,
    colorId,
  }: {
    fabricId: string
    colorId: string
  }) => void
  applyBaseColor: ({ color }: { color: string }) => void
  /**
   * Choose the garment's cloth (writer W) as one undo step, keeping its
   * colour; in Pattern mode the pieces are cut from it too. Null clears it.
   * Canonical garments only.
   */
  setBaseFabric: ({ fabricId }: { fabricId: CanonicalFabricId | null }) => void
  /**
   * Make the garment of an imported fabric (fabric import), as one undo
   * step: its maps' drawable `sources` are registered, the garment colour
   * becomes the fabric's own (so its colour map shows as scanned), and in
   * Pattern mode the pieces are cut from its closest drape. False when
   * refused (off a canonical garment, or by the validator).
   */
  applyCustomFabric: ({ imported, sources }: { imported: ImportedCustomFabric; sources?: Record<string, string> }) => boolean
  /** Take the imported fabric off the garment, keeping its closest preset, and forget it. */
  removeCustomFabric: () => void
  /**
   * Colourways (2 Dec), each change one undo step. Adding the first one
   * also names the design as drawn ("Original"); the new one is shown.
   * Returns its id, or null at the limit or off a canonical garment.
   */
  addColourway: () => string | null
  /** Rename or recolour one; a null print draws it in the design's own print colour. */
  updateColourway: ({ colourwayId, name, cloth, print }: { colourwayId: string; name?: string; cloth?: string; print?: string | null }) => void
  /** Removing the first makes the next one the design as drawn. */
  removeColourway: ({ colourwayId }: { colourwayId: string }) => void
  /** Moving one to the front redraws the design in its colours (`makeColourwayFirst`). */
  moveColourway: ({ colourwayId, toIndex }: { colourwayId: string; toIndex: number }) => void
  showColourway: ({ colourwayId }: { colourwayId: string | null }) => void
  /**
   * Cover a whole side with a repeat (writer W): one `fill` layer on the
   * panel being worked on, or one on every panel, as one undo step. An
   * image fill repeats `replaceLayerId`'s image, which it replaces, or
   * `image`; a pattern fill repeats stripes or a check in two colours.
   * Canonical garments only; returns the new layer ids.
   */
  addSectionFill: ({
    source,
    sides,
  }: {
    source:
      | { kind: 'image'; replaceLayerId: string }
      | { kind: 'pattern'; pattern: FillPattern; colors: [string, string] }
    sides: 'this' | 'all'
  }) => string[]
  /**
   * The Patterns step's ready-made prints (`ready-prints.ts`): an ordinary
   * image `fill` layer on one side or every side, as one undo step. A
   * ready-made print already there is swapped, keeping its place, size and
   * turn; nothing else on the side is touched, and a locked one stays.
   * Returns the new layer ids.
   */
  applyReadyPrint: ({ printId, side }: { printId: string; side: PanelId | 'all' }) => string[]
  /** Take the ready-made prints off one side or every side, as one undo step; returns how many went. */
  clearReadyPrints: ({ side }: { side: PanelId | 'all' }) => number
  /** Their repeat, as one undo step: a share of the front's width, the same length of cloth on every side. */
  sizeReadyPrints: ({ side, tile }: { side: PanelId | 'all'; tile: number }) => void
  /** Change a fill's repeat, turn, phase or colours as one undo step (writer W). */
  updateFill: ({ layerId, patch }: { layerId: string; patch: FillPatch }) => void
  undoLast: () => void
  redoLast: () => void
  canUndo: () => boolean
  canRedo: () => boolean
  loadDesign: ({ design }: { design: Design }) => void
  publishLook: ({
    design,
  }: {
    design: Omit<Design, 'id' | 'votes'>
  }) => void
  reset: () => void
  setPaintPanel: ({ paintPanel }: { paintPanel: PanelId }) => void
  /**
   * Picking a side in the 2D editor: it becomes the side being drawn on and
   * the 3D view turns to it (founder review, 16 Nov). Only a change of side
   * turns it. A hand turn or zoom calls `releaseHeldView`, so the turned view
   * stays while drawing on the same side.
   */
  showPanel: ({ panel }: { panel: PanelId }) => void
  setPaintTool: ({ paintTool }: { paintTool: EditorPaintTool }) => void
  setPaintColor: ({ paintColor }: { paintColor: string }) => void
  setPaintWidth: ({ paintWidth }: { paintWidth: number }) => void
  setPaintOpacity: ({ paintOpacity }: { paintOpacity: number }) => void
  setPaintHardness: ({ paintHardness }: { paintHardness: number }) => void
  setStudioView: ({ studioView }: { studioView: StudioView }) => void
  setCreateStep: ({ createStep }: { createStep: CreateStep }) => void
  setDesignTool: ({ designTool }: { designTool: DesignTool }) => void
  setRotateView: ({ rotateView }: { rotateView: boolean }) => void
  flashPanel: ({ panel }: { panel: PanelId }) => void
  setPublishTags: ({ tags }: { tags: string[] }) => void
  setPublishMethod: ({
    method,
  }: {
    method: DesignMethod | null
  }) => void
  setChallengeId: ({ challengeId }: { challengeId: string | null }) => void
  setAvatarId: ({ avatarId }: { avatarId: string | null }) => void
  /** Takes the figure off the stage for a moment (publishing photographs the garment alone); not an edit. */
  setAvatarHidden: ({ hidden }: { hidden: boolean }) => void
  setAvatarMeasurements: ({
    measurements,
  }: {
    measurements: Partial<AvatarMeasurements>
  }) => void
  resetAvatarMeasurements: () => void
  setCameraPreset: ({ cameraPreset }: { cameraPreset: CameraPreset }) => void
  /**
   * A turn or zoom by hand lets go of a held side (Back, a sleeve): the camera
   * becomes `orbit`, so it stays where the hand left it. Picking a side again
   * turns it back. No-op while stills are being captured.
   */
  releaseHeldView: () => void
  setCapturingAngles: ({
    capturingAngles,
  }: {
    capturingAngles: boolean
  }) => void
  setBackground: ({ background }: { background: BackgroundId }) => void
  /** `ink` is the second colour a plain garment's first pattern takes; the brush's colour if left out. */
  setBasePattern: ({ patternId, ink }: { patternId: BasePatternId; ink?: string }) => void
  /**
   * A patterned base's two colours, size (repeat as a share of the side) or
   * turn in radians, on a canonical garment (2 Dec); a gradient's direction
   * and midpoint (21 Dec). One undo step each.
   */
  setBaseStyle: ({
    colors,
    period,
    angle,
    direction,
    midpoint,
  }: {
    colors?: [string, string]
    period?: number
    angle?: number
    direction?: GradientDirection
    midpoint?: number
  }) => void
  /**
   * Colour blend areas (21 Dec): the blend's points after one change (a
   * point added, moved, recoloured or removed). One undo step; false when
   * refused or nothing changed.
   */
  setBlendPoints: ({ points }: { points: CanonicalBlendPoint[] }) => boolean
  setBaseFinish: ({ finishId }: { finishId: BaseFinishId }) => void
  setSurface: ({ surface }: { surface: SurfaceChoice }) => void
  setOutlineOnly: ({ outlineOnly }: { outlineOnly: boolean }) => void
  copyLayerToOpposite: ({ layerId }: { layerId: string }) => void
  duplicateLayer: ({ layerId }: { layerId: string }) => void
  /** Remembers the selected mark or word for `pasteLayer`, this session only. */
  copyLayer: ({ layerId }: { layerId: string }) => void
  /** Remembers several items at once; whole groups stay groups when pasted. */
  copyLayers: ({ layerIds }: { layerIds: readonly string[] }) => void
  /** Adds what was copied to the panel being worked on, selected. */
  pasteLayer: () => void
  /** Drops the stroke being drawn, whatever drew it (Esc). */
  discardStroke: () => void
  startStroke: ({
    panel,
    point,
    pressure,
  }: {
    panel: PanelId
    point: StrokePoint
    pressure?: number
  }) => void
  appendStroke: ({
    point,
    pressure,
  }: {
    point: StrokePoint
    pressure?: number
  }) => void
  endStroke: () => void
  /** A touch that was cancelled is dropped; a pen or mouse keeps its drawing. */
  cancelStroke: ({ pointerType }: { pointerType: string }) => void
  /** Clears the ink on one panel (default: the panel being drawn on). */
  clearInk: (options?: { panel?: PanelId }) => void
  addGraphic: ({
    src,
    panel,
    x,
    y,
    aspect,
  }: {
    src: string
    /** A guest's uploaded image: its width / height, so it isn't drawn square. */
    aspect?: number
    panel?: PanelId
    /** Where it was dropped; a tapped tile lands mid-panel. */
    x?: number
    y?: number
  }) => void
  addText: ({
    content,
    panel,
    x,
    y,
    face,
    scale,
  }: {
    content: string
    panel?: PanelId
    x?: number
    y?: number
    face?: TextFace
    scale?: number
  }) => void
  selectLayer: ({
    selectedLayerId,
  }: {
    selectedLayerId: string | null
  }) => void
  /** Picks a trim (null lets go); any picked layer is let go. */
  selectTrim: ({ trimId }: { trimId: string | null }) => void
  /**
   * One edit of the trims anywhere (`editTrims`, render panels), as one undo
   * step. A trim it adds or copies is picked. Returns why it was refused.
   */
  editGarmentTrims: ({ edit }: { edit: TrimEdit }) => TrimEditResult
  /** Shift-click: adds an item on the same side to the selection, or takes it out. */
  toggleInSelection: ({ layerId }: { layerId: string }) => void
  /** Selects these items together (a drag-box, Select all); the last is the one the inspector shows. */
  selectLayers: ({ layerIds }: { layerIds: string[] }) => void
  /**
   * Puts each item at its x and y as one undo step. A drag passes one
   * `session` for all its moves, and they merge into a single step.
   */
  placeLayers: ({ moves, session }: { moves: LayerMove[]; session?: string }) => void
  /** The same change to several items, as one undo step; locked ones are left as they are. */
  updateLayers: ({ layerIds, patch }: { layerIds: string[]; patch: LayerPatch }) => void
  removeLayers: ({ layerIds }: { layerIds: string[] }) => void
  /** Copies them, a step aside, and selects the copies. */
  duplicateLayers: ({ layerIds }: { layerIds: string[] }) => void
  /**
   * Adds a starter layout's words and marks (`starter-designs.ts`) as one
   * undo step, grouped as it says, and selects what it added.
   */
  applyStarter: ({ starterId }: { starterId: string }) => void
  /** Makes them one group, picked and moved together (images and words on one side). */
  groupLayers: ({ layerIds }: { layerIds: string[] }) => void
  /** Takes them out of their groups; they stay selected. */
  ungroupLayers: ({ layerIds }: { layerIds: string[] }) => void
  startLayerEdit: ({ edit }: { edit: LayerEdit }) => void
  moveLayerEdit: ({ edit }: { edit: LayerEdit }) => void
  endLayerEdit: () => void
  /**
   * Moves an image, word or print to another panel, at `x`/`y` there
   * (render space; absent: where it was), as one undo step.
   */
  moveLayerToPanel: ({ layerId, panel, x, y }: { layerId: string; panel: PanelId; x?: number; y?: number }) => void
  updateLayer: ({
    layerId,
    patch,
  }: {
    layerId: string
    patch: LayerPatch
  }) => void
  // Text and Graphics (19 Dec): `typeText` and `repeatText`, kept together.
  /**
   * A word as it is typed: put on the middle of the chest of `panel` at the
   * first letter, on top of everything there, then kept to what the box
   * says. All of one `session` is one undo step, unless something else
   * changed the design in between. Emptying the box takes the word off.
   * Returns the word's id; null when it is gone, locked or refused.
   */
  typeText: ({ layerId, content, session, panel, scale }: { layerId: string | null; content: string; session: string; panel?: PanelId; scale?: number }) => string | null
  /**
   * Repeats a word over its side, or every side, as one undo step: ordinary
   * words, a group on each side, at the size the word prints. `spacing` is
   * the gap in heights of the word; `angle` turns the words and their rows.
   * A side holds so many layers: `placed` under `wanted` says it was cut short.
   */
  repeatText: ({ layerId, sides, spacing, angle }: { layerId: string; sides: 'this' | 'all'; spacing: number; angle: number }) => TextRepeatResult | null
  /** Show or hide several layers in one undo step; locked ones too. */
  setLayersVisible: ({ layerIds, visible }: { layerIds: string[]; visible: boolean }) => void
  setTextFace: ({ textFace }: { textFace: TextFace }) => void
  setTextScale: ({ textScale }: { textScale: number }) => void
  setTextStyle: ({ patch }: { patch: TextStylePatch }) => void
  setTextColor: ({ textColor }: { textColor: string | null }) => void
  setTypeDraft: ({ typeDraft }: { typeDraft: string }) => void
  removeLayer: ({ layerId }: { layerId: string }) => void
  /**
   * Arrow-key nudge of a placeable layer (#163). Nudges of one layer in
   * quick succession merge into one undo step.
   */
  nudgeLayer: ({
    layerId,
    dx,
    dy,
    now,
  }: {
    layerId: string
    dx: number
    dy: number
    now?: number
  }) => void
  /**
   * Keyboard resize of a placeable layer (⌘/Ctrl + arrow): `delta` is added
   * to its size, a share of the panel, within `LAYER_SCALE_RANGE`. Resizes
   * of one layer in quick succession merge into one undo step, as nudges do.
   */
  resizeLayer: ({ layerId, delta, now }: { layerId: string; delta: number; now?: number }) => void
  /**
   * Move a layer one place up (towards the top) or down its panel (#157), or
   * all the way to the front (top) or back (A5).
   */
  moveLayer: ({
    layerId,
    direction,
  }: {
    layerId: string
    direction: 'up' | 'down' | 'front' | 'back'
  }) => void
  /** Put a layer at `toIndex` in its panel's stack (0 is the bottom), as one undo step (A5). */
  moveLayerTo: ({ layerId, toIndex }: { layerId: string; toIndex: number }) => void
  setNeck: ({ neck }: { neck: NeckId }) => void
  setStructural: ({ structural }: { structural: StructuralParams }) => void
  /** Preview a shape on the 3D garment without touching the document. */
  previewShape: ({ shape }: { shape: GarmentShape | null }) => void
  /** Commit shape fields (clamped to their safe ranges) as one undo step. */
  setShape: ({ shape }: { shape: Partial<GarmentShape> }) => void
  /**
   * Pattern mode (beta): start it from the template's pattern, the shape
   * folded in, as one undo step. False when the template has none.
   */
  enablePattern: () => Promise<boolean>
  /** Commit a pattern edit (already checked to sew) as one undo step. */
  setPattern: ({ pattern }: { pattern: CanonicalPattern }) => boolean
  /** Leave Pattern mode: the garment goes back to its model, unshaped. */
  disablePattern: () => void
  addPattern: ({
    patternId,
    panel,
    x,
    y,
  }: {
    patternId: PatternId
    panel?: PanelId
    x?: number
    y?: number
  }) => void
  hydrateDocument: ({
    document,
    garmentId,
  }: {
    document: DesignDocument
    garmentId?: GarmentId
  }) => void
  /**
   * Open a canonical v2 document that is not in the cloud (the guest draft,
   * the landing's sketch) on the garment and template it names, with undo
   * reset and no import notes: it is the visitor's own work, not an import.
   * `assetSources` draws its inline images. False when this build can't
   * open its template (nothing changes then).
   */
  hydrateCanonical: ({
    document,
    assetSources,
  }: {
    document: CanonicalDocument
    assetSources?: Record<string, string>
  }) => boolean
  /**
   * Open a canonical v2 document from the cloud; resets undo, unless
   * `undoable` (a restore from history), when it is one undo step instead.
   */
  loadCanonical: ({
    document,
    cloud,
    undoable,
  }: {
    document: CanonicalDocument
    cloud: CloudContext
    undoable?: boolean
  }) => void
  /**
   * A cloud design starts opening. Another design than the one open starts
   * on Draw here, as the open begins, not when it lands: the tools can be
   * pressed during "Opening your design…", and a pick made then must stay
   * (CI, 14 Dec: Pockets & buttons pressed while opening came back as Draw).
   */
  beginCloudOpen: ({ designId }: { designId: string }) => void
  /**
   * The open draft has just been made a cloud design (`design-start.ts`):
   * the studio carries on with the same document, undo history and tool,
   * now saved to `cloud`. Autosave starts afresh for it.
   */
  attachCloud: ({ cloud }: { cloud: CloudContext }) => void
  /** Record a cloud acknowledgement (autosave, S04 #173). */
  setCloudHead: ({ headSeq }: { headSeq: number }) => void
  /** The server time of the head, after a load or an acknowledgement. */
  setCloudSavedAt: ({ savedAt }: { savedAt: string }) => void
  /** Show a rename of the open cloud design (A06 #150); not an edit. */
  setCloudTitle: ({ title }: { title: string }) => void
  setCloudDescription: ({ description }: { description: string }) => void
  /** Put recovered local work over the open cloud design as a new revision (S05 #174). */
  recoverCanonical: ({ document }: { document: CanonicalDocument }) => void
  /** Moves the open design onto its garment's newest template, as one undo step. */
  upgradeTemplate: () => boolean
  /** Place an uploaded, ready asset (S01 #170); `src` is what the renderer draws. */
  addUploadedImage: ({
    assetId,
    aspect,
    src,
    panel,
  }: {
    assetId: string
    aspect: number
    src: string
    panel?: PanelId
    /** Where it was dropped (the mood board); otherwise mid-panel. */
    x?: number
    y?: number
  }) => void
  /**
   * Point an uploaded image at another ready asset (its background removed),
   * as one undo step: Undo brings the original back. False when refused.
   */
  replaceUploadedImage: ({ layerId, assetId, src }: { layerId: string; assetId: string; src: string }) => boolean
  /** Teach the renderer how to draw asset ids (uploads resolved after load). */
  registerAssetSources: ({ sources }: { sources: Record<string, string> }) => void
  rememberMorning: ({ title }: { title: string }) => void
  rememberEnteredLook: ({
    title,
    document,
    still,
    lookId,
  }: {
    title: string
    document: DesignDocument
    still?: string
    lookId?: string
  }) => void
  restoreMorning: ({ snapshot }: { snapshot: DesignSnapshot }) => void
}

function emptyDocument({ garmentId }: { garmentId: GarmentId }) {
  return createEmptyDocument({ garmentId })
}

function stackFromDocument({ document }: { document: DesignDocument }) {
  return createCommandStack({ document })
}

let commandStack: CommandStack = stackFromDocument({
  document: emptyDocument({ garmentId: 'tee' }),
})

const garmentShelves = new Map<GarmentId, CommandStack>()

/**
 * Garments with a template (the tee, template-built forms) run on the
 * canonical v2 engine; concept garments keep the legacy v1 stack above.
 * `activeGarment` says which one is live; `tee` is the live canonical
 * engine, and `canonicalShelves` keeps the others while one is away.
 */
let tee: TeeEngine = createTeeEngine()
/** The colourway the views show (`EditorState.colourwayShown`); kept beside the engine. */
let colourwayShown: string | null = null
let activeGarment: GarmentId = 'tee'
const canonicalShelves = new Map<GarmentId, TeeEngine>()

function teeActive() {
  return isCanonicalGarment({ garmentId: activeGarment })
}

/**
 * A mark placed for you (no point given): on a wrapped side it starts in the
 * middle of what a picture shows of it, on the body's centre line, and is
 * kept to it (`print-face.ts`), as a word placed for you is. Up the side it
 * goes to the chest, the upper back or a sleeve's middle (`printSpot`), or
 * the next free slot there when something already sits on it.
 */
function placedForYou<T extends GraphicLayer | TextLayer>({ layer, document }: { layer: T; document?: DesignDocument }): T {
  return piecePlacedForYou({ layers: [layer], document })[0]!
}

/**
 * A phrase placed for you on two lines, one under the other at one size, as
 * a group (`twoLines`); null for a single word. The first line keeps the
 * layer's id.
 */
function wrappedForYou({
  layer,
  surface,
  document,
}: {
  layer: TextLayer
  surface?: TextLayer['surface']
  document: DesignDocument
}): TextLayer[] | null {
  // Lines the designer broke themselves are kept as they are.
  const split = layer.content.includes('\n') ? null : twoLines({ content: layer.content })

  if (!split) {
    return null
  }

  const group = createObjectId({ prefix: 'group' })
  const lines = split.map((content, index): TextLayer => ({ ...layer, id: index === 0 ? layer.id : createObjectId({ prefix: 'word' }), content, group }))
  // One above the other, a line's height apart at `scale`.
  const stacked = ({ scale }: { scale: number }) => {
    const height = layerBox({ layer: { ...lines[0]!, scale, surface } }).height
    return lines.map((line, index) => ({ ...line, scale, y: layer.y + (index === 0 ? height / 2 : -height / 2) }))
  }
  // Kept to the face it may shrink, and a line's height has a least, so stack again at the size it fits.
  const [fitted] = piecePlacedForYou({ layers: stacked({ scale: Math.min(...lines.map((line) => fittedTextScale({ layer: { ...line, surface } }))) }), document })
  return piecePlacedForYou({ layers: stacked({ scale: fitted!.scale }), document })
}

/** Layers placed for you as one piece (a word wrapped onto two lines), all on one panel. */
function piecePlacedForYou<T extends GraphicLayer | TextLayer>({
  layers,
  document = useEditorStore.getState().document,
}: {
  layers: readonly T[]
  /** The design as it stands, for what already sits on the panel. */
  document?: DesignDocument
}): T[] {
  const panel = layers[0]?.panel

  if (!panel || !teeActive()) {
    return [...layers]
  }

  const template = tee.stack.document.template
  const face = printFace({ template, panel })
  const spot = printSpot({ template, panel })
  const surface = renderPanelSurface({ panel, template })
  const centred = layers.map((layer) => ({ ...layer, ...(face ? { x: faceMiddle({ face }) } : {}), surface }))
  const fitted = fitToPrintFace({ layers: centred, face, measure: true })
  const ids = new Set(layers.map((layer) => layer.id))
  const others = document.layers.filter(
    (other): other is GraphicLayer | TextLayer =>
      (other.kind === 'graphic' || other.kind === 'text') && other.panel === panel && other.visible && !ids.has(other.id),
  )
  const lift = spot ? freeSlotShift({ piece: fitted, others, spot, measure: true }) : 0

  return layers.map((layer, index) => {
    const placed = fitted[index]!
    return { ...layer, x: placed.x, y: placed.y + lift, scale: placed.scale }
  })
}

/**
 * A starter layout's words and marks on each wrapped side (`print-face.ts`):
 * its shares across the front are taken across what a picture shows of it,
 * so its centre is the body's, and each group is kept to that as one piece.
 * The Statement starter's word ran round the tee's sides and under the arms.
 */
function onPrintFace({ commands, template }: { commands: DesignCommand[]; template: { id: string; version: number } }) {
  const placed = commands.flatMap((command) => (command.type === 'addText' || command.type === 'addGraphic' ? [command.layer] : []))
  const fitted = new Map<string, DesignLayer>()

  for (const panel of new Set(placed.map((layer) => layer.panel))) {
    const surface = renderPanelSurface({ panel, template })
    const face = printFace({ template, panel })
    const layers = placed.filter((layer) => layer.panel === panel).map((layer) => ({ ...layer, x: acrossFace({ x: layer.x, face }), surface }))

    for (const layer of fitPanelToPrintFace({ layers, face })) {
      fitted.set(layer.id, layer)
    }
  }

  return commands.map((command): DesignCommand => {
    if (command.type !== 'addText' && command.type !== 'addGraphic') {
      return command
    }

    const layer = fitted.get(command.layer.id) as TextLayer | GraphicLayer | undefined

    if (!layer || (layer.x === command.layer.x && layer.y === command.layer.y && layer.scale === command.layer.scale)) {
      return command
    }

    return { ...command, layer: { ...command.layer, x: layer.x, y: layer.y, scale: layer.scale } } as DesignCommand
  })
}

/** The engine a canonical garment resumes with: its shelf, else a fresh one. */
function canonicalEngineFor({ garmentId }: { garmentId: GarmentId }) {
  return (
    canonicalShelves.get(garmentId) ??
    createTeeEngine({
      revision: tee.stack.revision + 1,
      templateId: templateForGarment({ garmentId })?.id,
    })
  )
}

/** Point the live engine at a document; returns import notes for the tee. */
function loadEngine({
  document,
  garmentId,
}: {
  document: DesignDocument
  garmentId: GarmentId
}): { importNotes: ImportNote[]; limitNotice: string | null } {
  activeGarment = garmentId

  // Only tee v1 documents convert in full. A look on another template (a
  // board remix) keeps its cloth colour; its marks and art don't carry over.
  if (isCanonicalGarment({ garmentId }) && garmentId !== 'tee') {
    const fresh = createTeeEngine({
      revision: tee.stack.revision + 1,
      templateId: templateForGarment({ garmentId })?.id,
    })
    const color = document.overrides.find((override) => override.meshName === 'body')?.color
    const dropped = document.layers.some((layer) => layer.kind !== 'paint' || layer.strokes.length > 0)
    tee = /^#[0-9a-f]{6}$/i.test(color ?? '')
      ? {
          ...fresh,
          stack: replaceDocument({
            stack: fresh.stack,
            document: { ...fresh.stack.document, base: { kind: 'solid', color: color as `#${string}` } },
          }),
        }
      : fresh
    return {
      importNotes: dropped
        ? [{ path: '$', message: 'This look opened with its cloth colour; its marks and art stay on the original.' }]
        : [],
      limitNotice: null,
    }
  }

  if (garmentId === 'tee') {
    const loaded = loadTeeEngine({ engine: tee, document })
    tee = loaded.engine
    return { importNotes: loaded.notes, limitNotice: loaded.limitNotice ?? null }
  }

  commandStack = stackFromDocument({ document })
  shelfCurrent({ garmentId })
  return { importNotes: [], limitNotice: null }
}

function shelfCurrent({ garmentId }: { garmentId: GarmentId }) {
  garmentShelves.set(garmentId, commandStack)
}

function restoreShelf({ garmentId }: { garmentId: GarmentId }) {
  const shelved = garmentShelves.get(garmentId)

  if (!shelved) {
    return null
  }

  commandStack = shelved
  return commandStack
}

/** The picker's pattern for a saved base. */
function teeBasePattern({ base }: { base: CanonicalDocument['base'] }): BasePatternId {
  return base.kind === 'motif' ? base.motif : base.kind === 'stripes' ? 'stripe' : base.kind
}

/**
 * A sleeve view held over from a garment with sleeves goes back to the
 * opening view on one without, whose camera bar has no sleeve to show as chosen.
 */
function sleeveViewLeft({ cameraPreset, garmentId }: { cameraPreset: CameraPreset; garmentId: GarmentId }) {
  const sleeveView = cameraPreset === 'left' || cameraPreset === 'right'
  return sleeveView && !garmentPanels({ garmentId }).some((panel) => panel.id === cameraPreset)
    ? { cameraPreset: 'threeQuarter' as CameraPreset }
    : {}
}

/** The store's figure from a canonical document's `avatar` (none, or one this build doesn't know: no figure). */
function avatarFromDocument({ document }: { document: CanonicalDocument }) {
  const measurements = avatarMeasurementsFor({ avatarId: document.avatar?.id })
  return measurements ? { avatarId: document.avatar!.id, avatarMeasurements: measurements } : { avatarId: null }
}

/** The store's background from a canonical document's `background` (none, or one this build doesn't know: White). */
function backgroundFromDocument({ document }: { document: CanonicalDocument }) {
  const id = document.background?.id
  return { background: isBackgroundId(id) ? id : DEFAULT_BACKGROUND }
}

function syncFromStack({
  extra,
}: {
  extra?: Partial<EditorState>
} = {}) {
  if (teeActive()) {
    const colourways = tee.stack.document.colourways ?? null
    // A colourway that was removed, or became the first, shows the design itself.
    const shownAt = colourways?.findIndex((entry) => entry.id === colourwayShown) ?? -1
    const shown = shownAt > 0 ? colourwayShown : null
    colourwayShown = shown
    const document = teeColourwayDocument({ engine: tee, colourwayId: shown })

    return {
      document,
      overrides: document.overrides,
      garmentId: activeGarment,
      revision: tee.stack.revision,
      undoCount: tee.stack.past.length,
      redoCount: tee.stack.future.length,
      limitNotice: documentNotice({ document: tee.stack.document }),
      // The picker follows the document, so undo and reopening keep it true.
      basePatternId: teeBasePattern({ base: tee.stack.document.base }),
      // So does the fabric (writer W): a reload shows the saved cloth.
      baseFabricId: tee.stack.document.base.fabric ?? null,
      baseCustomFabric: tee.stack.document.base.customFabric ?? null,
      garmentBase: tee.stack.document.base,
      colourways,
      colourwayShown: shown,
      // The figure is saved with the design, so undo and reopening keep it too.
      ...avatarFromDocument({ document: tee.stack.document }),
      ...backgroundFromDocument({ document: tee.stack.document }),
      ...extra,
    }
  }

  const document = commandStack.document

  return {
    document,
    overrides: document.overrides,
    garmentId: document.garmentId,
    undoCount: commandStack.past.length,
    redoCount: commandStack.future.length,
    limitNotice: null,
    baseFabricId: null,
    baseCustomFabric: null,
    garmentBase: null,
    colourways: null,
    colourwayShown: null,
    ...extra,
  }
}

type PlaceableLayer = Extract<DesignLayer, { kind: 'graphic' | 'text' | 'pattern' }>

/**
 * What ⌘C copied: a snapshot, so later edits to the originals don't follow.
 * An item keeps its `group` only when its whole group was copied with it.
 */
let clipboardLayers: PlaceableLayer[] = []

export function hasCopiedLayer() {
  return clipboardLayers.length > 0
}

/** A duplicate or paste lands this share of the panel away, down and right. */
export const COPY_OFFSET = 0.03

/** How long a side picked from its tab stays lit on the 3D garment. */
const PANEL_FLASH_MS = 900
let panelFlashTimer = 0

function placeableLayer({ document, layerId }: { document: DesignDocument; layerId: string }) {
  const layer = document.layers.find((entry) => entry.id === layerId)
  return layer && (layer.kind === 'graphic' || layer.kind === 'text' || layer.kind === 'pattern') ? layer : null
}

/** The sides a ready-made print goes on: canonical panels, each with the render panel it is drawn as. */
function readyPrintSides({ document, side }: { document: CanonicalDocument; side: PanelId | 'all' }) {
  const { template } = document
  const manifest = resolveTemplate(template)
  return panelIdsOf({ document })
    .map((panel) => ({ panel, renderPanel: ((manifest.ok ? manifest.manifest.regions[panel]?.renderPanel : undefined) ?? panel) as PanelId }))
    .filter(({ renderPanel }) => side === 'all' || renderPanel === side)
}

/** Runs the Patterns step's print commands as one undo step, dropping a selection they removed. False when refused or nothing changed. */
function runReadyPrints({ commands }: { commands: CanonicalCommand[] }) {
  if (commands.length === 0) {
    return false
  }

  const step = runTeeCommand({ engine: tee, command: { type: 'batch', commands } })

  if (step.refusal || !step.changed) {
    useEditorStore.setState(syncFromStack({ extra: step.refusal ? { limitNotice: step.refusal } : {} }))
    return false
  }

  tee = step.engine
  const { selectedLayerId } = useEditorStore.getState()
  const gone = commands.some((command) => command.type === 'removeLayer' && command.layerId === selectedLayerId)
  useEditorStore.setState(syncFromStack({ extra: gone ? { selectedLayerId: null, activeLayerEdit: null } : {} }))
  return true
}

/**
 * Where a new section fill goes in a panel's stack (bottom 0): just above
 * the highest fill there, else at the bottom, so it sits under every
 * graphic, word and ink layer on the side.
 */
export function sectionFillIndex({ layers }: { layers: readonly { kind: string }[] }) {
  return layers.findLastIndex((layer) => layer.kind === 'fill') + 1
}

/** Steps a copy aside so it doesn't hide its original, away from an edge. */
function offsetCopy({ layer }: { layer: PlaceableLayer }): PlaceableLayer {
  const step = ({ value, by }: { value: number; by: number }) =>
    value + by > 1 - COPY_OFFSET || value + by < COPY_OFFSET ? value - by : value + by

  // Panel y runs bottom-up, so down is a smaller y.
  return { ...layer, x: step({ value: layer.x, by: COPY_OFFSET }), y: step({ value: layer.y, by: -COPY_OFFSET }) }
}

/** A copy is a new item to place, so it starts unlocked (W3). */
function unlocked<T extends PlaceableLayer>({ layer }: { layer: T }): T {
  if (layer.kind === 'pattern' || !layer.locked) {
    return layer
  }

  const { locked: _locked, ...rest } = layer
  return rest as T
}

/** A new item that is a copy of `layer`, with its own id, and the command that adds it. */
function copyCommand({ layer, group }: { layer: PlaceableLayer; group?: string }): { id: string; command: DesignCommand } {
  const id = createObjectId({
    prefix: layer.kind === 'text' ? 'word' : layer.kind === 'pattern' ? 'print' : 'mark',
  })
  // A copy never joins the original's group; copies of a whole group share a new one.
  const { group: _group, ...ungrouped } = unlocked({ layer }) as PlaceableLayer & { group?: string }
  const copy = { ...ungrouped, ...(group ? { group } : {}), id } as PlaceableLayer
  const command: DesignCommand =
    copy.kind === 'graphic'
      ? { type: 'addGraphic', layer: copy }
      : copy.kind === 'text'
        ? { type: 'addText', layer: copy }
        : { type: 'addPattern', layer: copy }

  return { id, command }
}

function addCopy({ layer }: { layer: PlaceableLayer }) {
  const { id, command } = copyCommand({ layer })
  return runCommand({ command, extra: { selectedLayerId: id, multiSelection: [] } })
}

/**
 * In Pattern mode, a fabric is also the cloth the pattern is cut from
 * (B3): every piece but the hood and any trim or band takes it, so the
 * drape re-runs. Nothing outside Pattern mode, or for a finish with no
 * cloth behind it.
 */
function patternFabricCommand({ fabricId, mapId }: { fabricId: string; mapId?: string }): CanonicalCommand | undefined {
  const pattern = teeActive() ? tee.stack.document.pattern : undefined
  const fabric = pattern ? drapeFabricFor({ fabricId, mapId }) : null

  if (!pattern || !fabric) {
    return undefined
  }

  const next = withDrapeFabric({ pattern, fabric })
  return next === pattern ? undefined : { type: 'setPattern', pattern: next }
}

/** The same, for an imported fabric's drape: its closest pattern cloth. */
function patternDrapeCommand({ fabric }: { fabric: PatternFabric }): CanonicalCommand | undefined {
  const pattern = teeActive() ? tee.stack.document.pattern : undefined

  if (!pattern) {
    return undefined
  }

  const next = withDrapeFabric({ pattern, fabric })
  return next === pattern ? undefined : { type: 'setPattern', pattern: next }
}

function runCommand({
  command,
  extra,
  also,
}: {
  command: DesignCommand
  extra?: Partial<EditorState>
  /** A canonical change made in the same undo step (the tee engine only). */
  also?: CanonicalCommand
}) {
  // A locked item takes no change but being unlocked (W3); the canonical
  // and v1 command layers refuse too, so no path gets round this.
  if (editsLockedLayer({ document: teeActive() ? teeRenderDocument({ engine: tee }) : commandStack.document, command })) {
    return syncFromStack()
  }

  if (teeActive()) {
    const step = runTranslated({ engine: tee, command, also })
    tee = step.engine
    // A refused command changes nothing else the caller meant to set.
    return syncFromStack({ extra: step.refusal ? { limitNotice: step.refusal } : extra })
  }

  commandStack = applyCommand({ stack: commandStack, command })
  return syncFromStack({ extra })
}

function finishPreset({ finishId }: { finishId: BaseFinishId }) {
  const entry = BASE_FINISH_PRESETS.find((finish) => finish.id === finishId)
  return getFabricById({ id: entry?.fabricId ?? finishId })
}

function layerPatchChanges({
  layer,
  patch,
}: {
  layer: DesignDocument['layers'][number]
  patch: LayerPatch
}) {
  // A new name is a change on every kind (Rename in the Layers panel).
  if (patch.label !== undefined && patch.label.trim() !== (layer.label ?? '')) {
    return true
  }

  if (layer.kind === 'paint') {
    return (
      (patch.visible !== undefined && patch.visible !== layer.visible) ||
      (patch.locked !== undefined && patch.locked !== Boolean(layer.locked))
    )
  }

  // A fill (reader R2) is hidden, faded or locked from the layer list only.
  if (layer.kind === 'fill') {
    return (
      (patch.visible !== undefined && patch.visible !== layer.visible) ||
      (patch.opacity !== undefined && patch.opacity !== layer.opacity) ||
      (patch.locked !== undefined && patch.locked !== Boolean(layer.locked))
    )
  }

  if (layer.kind !== 'graphic' && layer.kind !== 'text' && layer.kind !== 'pattern') {
    return false
  }

  if (patch.x !== undefined && patch.x !== layer.x) {
    return true
  }

  if (patch.y !== undefined && patch.y !== layer.y) {
    return true
  }

  if (patch.scale !== undefined && patch.scale !== layer.scale) {
    return true
  }

  if (patch.scaleY !== undefined && layer.kind !== 'pattern' && patch.scaleY !== (patch.scale ?? layer.scale) && patch.scaleY !== layer.scaleY) {
    return true
  }

  // Back to uniform: a stretched layer given its width as its height.
  if (patch.scaleY !== undefined && layer.kind !== 'pattern' && layer.scaleY !== undefined && patch.scaleY === (patch.scale ?? layer.scale)) {
    return true
  }

  // Into a group, or out of one (null).
  if (patch.group !== undefined && (layer.kind === 'graphic' || layer.kind === 'text') && (patch.group ?? undefined) !== layer.group) {
    return true
  }

  // A word's bold, italic, underline and line alignment.
  if (layer.kind === 'text' && textStylePatchChanges({ layer, patch })) {
    return true
  }

  // A word's spacing (absent means even) and outline (absent means none).
  if (patch.tracking !== undefined && layer.kind === 'text' && patch.tracking !== (layer.tracking ?? 0)) {
    return true
  }

  if (
    patch.outline !== undefined &&
    layer.kind === 'text' &&
    (patch.outline === null
      ? layer.outline !== undefined
      : patch.outline.color.toLowerCase() !== layer.outline?.color.toLowerCase() || patch.outline.width !== layer.outline?.width)
  ) {
    return true
  }

  // A graphic's colour swaps; absent means its own colours.
  if (
    patch.recolor !== undefined &&
    layer.kind === 'graphic' &&
    JSON.stringify(normalizeRecolor({ recolor: patch.recolor })) !== JSON.stringify(normalizeRecolor({ recolor: layer.recolor }))
  ) {
    return true
  }

  // A word's arc; absent means straight (0).
  if (patch.curve !== undefined && layer.kind === 'text' && patch.curve !== (layer.curve ?? 0)) {
    return true
  }

  // An image's colour strength; absent means as uploaded (1).
  if (patch.saturation !== undefined && layer.kind === 'graphic' && patch.saturation !== (layer.saturation ?? 1)) {
    return true
  }

  if (patch.rotation !== undefined && patch.rotation !== layer.rotation) {
    return true
  }

  if (patch.opacity !== undefined && patch.opacity !== layer.opacity) {
    return true
  }

  if (patch.visible !== undefined && patch.visible !== layer.visible) {
    return true
  }

  if (layer.kind === 'graphic') {
    if (patch.color !== undefined && patch.color !== layer.color) {
      return true
    }
  }

  if (layer.kind === 'text' || layer.kind === 'pattern') {
    if (patch.color !== undefined && patch.color !== layer.color) {
      return true
    }
  }

  if (layer.kind === 'graphic' || layer.kind === 'text') {
    for (const flag of ['flipX', 'flipY', 'locked'] as const) {
      if (patch[flag] !== undefined && patch[flag] !== Boolean(layer[flag])) {
        return true
      }
    }
  }

  if (layer.kind === 'text') {
    if (patch.content !== undefined && patch.content !== layer.content) {
      return true
    }

    if (patch.face !== undefined && patch.face !== layer.face) {
      return true
    }
  }

  return false
}

const INITIAL_EDITOR_STATE = {
  mode: 'design' as const,
  selectedMeshName: 'body' as string | null,
  fabricId: null as string | null,
  colorId: null as string | null,
  garmentId: 'tee' as GarmentId,
  overrides: [] as MaterialOverride[],
  document: teeRenderDocument({ engine: tee }),
  revision: 0,
  importNotes: [] as ImportNote[],
  limitNotice: null as string | null,
  shapePreview: null as GarmentShape | null,
  cloud: null as CloudContext | null,
  cloudLoad: 0,
  openingDesignId: null as string | null,
  title: '',
  author: 'Guest',
  lastPublished: null as Omit<Design, 'id' | 'votes'> | null,
  lookSerial: 1,
  paintPanel: 'front' as PanelId,
  paintTool: 'brush' as StrokeTool,
  paintColor: INK_COLORS[0]?.value ?? '#1a1c22',
  paintWidth: INK_WIDTHS[1],
  paintOpacity: 1,
  paintHardness: 0.7,
  studioView: 'cloth' as StudioView,
  activeStroke: null as Stroke | null,
  selectedLayerId: null as string | null,
  selectedTrimId: null as string | null,
  multiSelection: [] as string[],
  activeLayerEdit: null as LayerEdit | null,
  // A bold sans reads at any size; the thin Serif made a long phrase a grey hairline (audit, 10 Dec).
  textFace: 'condensed' as TextFace,
  textScale: TYPE_SIZES[1]?.scale ?? 0.12,
  textStyle: {},
  textColor: null as string | null,
  typeDraft: '',
  snapshots: listSnapshots(),
  undoCount: 0,
  redoCount: 0,
  createStep: 'select' as CreateStep,
  designTool: 'draw' as DesignTool,
  rotateView: false,
  panelFlash: null as PanelId | null,
  publishTags: [] as string[],
  publishMethod: null as DesignMethod | null,
  challengeId: null as string | null,
  avatarId: null as string | null,
  avatarHidden: false,
  avatarMeasurements: {
    height: DEFAULT_AVATAR_MEASUREMENTS.height,
    chest: DEFAULT_AVATAR_MEASUREMENTS.chest,
    waist: DEFAULT_AVATAR_MEASUREMENTS.waist,
  },
  cameraPreset: 'threeQuarter' as CameraPreset,
  capturingAngles: false,
  background: DEFAULT_BACKGROUND as BackgroundId,
  basePatternId: 'solid' as BasePatternId,
  baseFinishId: 'matte' as BaseFinishId,
  baseFabricId: null as CanonicalFabricId | null,
  baseCustomFabric: null as CanonicalCustomFabric | null,
  recentImport: null as ImportedCustomFabric | null,
  garmentBase: null as GarmentBase | null,
  colourways: null as CanonicalColourway[] | null,
  colourwayShown: null as string | null,
  surface: 'preset' as SurfaceChoice,
  outlineOnly: false,
}

/**
 * The body's centre line across a side, in panel x: the middle of its print
 * face on a wrapped side (`print-face.ts`), where a word or graphic is
 * placed for you, else the side's middle. Drag snapping pulls to it.
 */
export function bodyCentreX({ panel }: { panel: PanelId }): number {
  const face = teeActive() ? printFace({ template: tee.stack.document.template, panel }) : undefined
  return face ? faceMiddle({ face }) : 0.5
}

/** The tee's canonical v2 document, for cloud saving (S04 #173). */
export function getCanonicalDocument(): CanonicalDocument {
  return tee.stack.document
}

/** The shape sliders the open garment's template takes in this build, or null (`shape-beta.ts`). */
export function editableShapeSpec(): ShapeSpec | null {
  return teeActive() ? writableShapeSpec({ template: tee.stack.document.template }) : null
}

/** Whether the open garment's template takes shape sliders (shape v1). */
export function canEditShape() {
  return editableShapeSpec() !== null
}

/** `canEditShape`, kept current: it re-reads on every content revision. */
export function useCanEditShape() {
  return useEditorStore((state) => state.revision >= 0 && state.garmentId !== null && canEditShape())
}

/** `editableShapeSpec`, kept current. Specs are module constants, so the selector is stable. */
export function useShapeSpec() {
  return useEditorStore((state) => (state.revision >= 0 && state.garmentId !== null ? editableShapeSpec() : null))
}

/**
 * Whether the open garment has a
 * pattern template whose pieces resemble it (or is already in Pattern mode).
 */
export function usePatternAvailable() {
  return useEditorStore(
    (state) =>
      state.revision >= 0 &&
      teeActive() &&
      patternAvailable({ template: tee.stack.document.template, inPattern: Boolean(tee.stack.document.pattern) }),
  )
}

/** How the open garment's pattern pieces compare with its model, for the switch's warning. */
export function usePatternFit() {
  return useEditorStore((state) => (state.revision >= 0 && teeActive() ? patternFit({ template: tee.stack.document.template }) : null))
}

/**
 * Where a layer sits in its panel's stack: index 0 is the bottom. Only the
 * tee's canonical layers can be reordered; null for anything else.
 */
export function layerPlacement({
  layerId,
}: {
  layerId: string
}): { panel: PanelId; index: number; count: number } | null {
  if (!teeActive()) {
    return null
  }

  const found = findLayer({ document: tee.stack.document, layerId })

  if (!found) {
    return null
  }

  return {
    panel: renderPanel({ panel: found.panel, template: tee.stack.document.template }),
    index: found.index,
    count: tee.stack.document.panels[found.panel].layers.length,
  }
}

/** The last nudge or keyboard resize, so the next of the same kind and layer can merge into it. */
let lastNudge: { layerId: string; kind: 'nudge' | 'resize'; at: number; marker: unknown } | null = null

function historyMarker() {
  return teeActive() ? tee.stack : commandStack
}


/**
 * One arrow-key step on a placeable layer (a nudge, #163, or a resize):
 * the same `updateLayer` command a drag ends with, so it saves and undoes
 * the same way. Steps of one kind on one layer in quick succession merge
 * into one undo step. Locked items stay put (W3).
 */
function keyStep({
  state,
  layerId,
  kind,
  now,
  patchFor,
}: {
  state: EditorState
  layerId: string
  kind: 'nudge' | 'resize'
  now: number
  patchFor: (layer: PlaceableLayer) => { x?: number; y?: number; scale?: number; scaleY?: number }
}): Partial<EditorState> | EditorState {
  const layer = state.document.layers.find((entry) => entry.id === layerId)

  if (!layer || (layer.kind !== 'graphic' && layer.kind !== 'text' && layer.kind !== 'pattern') || isLockedLayer({ layer })) {
    return state
  }

  const patch = patchFor(layer)

  if (!layerPatchChanges({ layer, patch })) {
    return state
  }

  const before = historyMarker()
  const merge =
    lastNudge !== null &&
    lastNudge.layerId === layerId &&
    lastNudge.kind === kind &&
    lastNudge.marker === before &&
    now - lastNudge.at < NUDGE_MERGE_MS
  const next = runCommand({
    command: { type: 'updateLayer', layerId, patch },
    extra: { selectedLayerId: layerId, activeLayerEdit: null },
  })

  if (historyMarker() === before) {
    // Refused (a limit notice) or unchanged: no step to merge.
    return next
  }

  if (merge) {
    // Drop the step this one pushed; the earlier step now undoes both.
    if (teeActive()) {
      tee = { ...tee, stack: { ...tee.stack, past: tee.stack.past.slice(0, -1) } }
    } else {
      commandStack = { ...commandStack, past: commandStack.past.slice(0, -1) }
    }
  }

  lastNudge = { layerId, kind, at: now, marker: historyMarker() }
  return merge ? syncFromStack({ extra: { selectedLayerId: layerId, activeLayerEdit: null } }) : next
}

/** The last move of a multi-selection drag, so the next can merge into its step. */
let lastPlace: { session: string; marker: unknown } | null = null

/** Forgets the newest undo step's "before", so the step before it undoes both. */
function dropNewestStep() {
  if (teeActive()) {
    tee = { ...tee, stack: { ...tee.stack, past: tee.stack.past.slice(0, -1) } }
  } else {
    commandStack = { ...commandStack, past: commandStack.past.slice(0, -1) }
  }
}

/** The word being typed (`typeText`), so the next letter can merge into its step. */
let lastTyped: {
  session: string
  marker: unknown
  layer: TextLayer
  /** The size asked for, and the size that fitted the side. */
  wanted: number
  fitted: number
  /** Started by typing, not a word that was there before. */
  created: boolean
  /** Whether it has an undo step: none while a new word's box is empty again. */
  stepped: boolean
} | null = null

/**
 * A word at the size and place its letters fit: no wider than its side, nor
 * than the part of it that faces you (`print-face.ts`), as reopening the
 * design would fit it. One put out on a side stays there.
 */
function fittedWord({ layer }: { layer: TextLayer }): { x: number; scale: number } {
  const sized = { ...layer, scaleY: undefined, scale: fittedTextScale({ layer }) }
  const face = teeActive() ? printFace({ template: tee.stack.document.template, panel: layer.panel }) : undefined
  const [fitted] = fitToPrintFace({ layers: [sized], face, measure: true })
  return { x: fitted!.x, scale: fitted!.scale }
}

/** A new word at the chest of its side, clear of the other words there but over everything else. */
function typedWord({ state, content, panel, scale }: { state: EditorState; content: string; panel: PanelId; scale: number }) {
  const surface = teeActive() ? renderPanelSurface({ panel, template: tee.stack.document.template }) : undefined
  const layer: TextLayer = {
    id: createObjectId({ prefix: 'word' }),
    kind: 'text',
    panel,
    content,
    face: state.textFace,
    ...textStyleOf(state.textStyle),
    color: textInkFor({ textColor: state.textColor, document: state.document }),
    x: 0.5,
    y: 0.38,
    scale,
    rotation: 0,
    opacity: 1,
    visible: true,
  }
  const words = { ...state.document, layers: state.document.layers.filter((other) => other.kind === 'text') }
  return placedForYou({ layer: { ...layer, surface, scale: fittedTextScale({ layer: { ...layer, surface } }) }, document: words })
}

/**
 * The items picked with `layerId`: its group on its side, or itself alone.
 * In the document's order, so a group keeps its stacking.
 */
export function groupMemberIds({ document, layerId }: { document: DesignDocument; layerId: string }) {
  const layer = placeableLayer({ document, layerId })
  const group = layer && layer.kind !== 'pattern' ? layer.group : undefined

  if (!layer || !group) {
    return [layerId]
  }

  return document.layers.flatMap((entry) =>
    (entry.kind === 'graphic' || entry.kind === 'text') && entry.group === group && entry.panel === layer.panel ? [entry.id] : [],
  )
}

/**
 * The items selected now, the inspector's one last: the multi-selection
 * while it still holds the selected item and they share its side, else the
 * selected item alone. Anything removed since is left out.
 */
export function selectionIds(state: Pick<EditorState, 'selectedLayerId' | 'multiSelection' | 'document'>): string[] {
  const primaryId = state.selectedLayerId

  if (!primaryId) {
    return []
  }

  const primary = placeableLayer({ document: state.document, layerId: primaryId })

  if (!primary || state.multiSelection.length < 2 || !state.multiSelection.includes(primaryId)) {
    return [primaryId]
  }

  const ids = state.multiSelection.filter((id) => {
    const layer = placeableLayer({ document: state.document, layerId: id })
    return layer !== null && layer.panel === primary.panel
  })
  // The selected one is last: the inspector and the toolbar's name follow it.
  return [...ids.filter((id) => id !== primaryId), primaryId]
}

/** Asset id → drawable source for the tee engine (uploads, S01 #170). */
/**
 * Where the live stroke will land: a paint layer id on the tee (null when
 * it cannot be added), undefined for concept garments, which draw it on top.
 */
export function liveStrokeLayerId({ stroke }: { stroke: Stroke | null }): string | null | undefined {
  if (!stroke || !teeActive()) {
    return undefined
  }

  return strokeLayerId({ engine: tee, stroke })
}

export function getAssetSources(): Readonly<Record<string, string>> {
  return tee.assetSources
}

/**
 * The uploaded asset a layer draws, or null for anything else (a library
 * graphic, a word, a concept garment): only uploads have pixels to check
 * for print and a background to remove.
 */
export function uploadedAssetOf({ layerId }: { layerId: string }): string | null {
  if (!teeActive()) {
    return null
  }

  const found = findLayer({ document: tee.stack.document, layerId })
  return found?.layer.kind === 'image' && !isLibraryAssetId({ assetId: found.layer.assetId }) ? found.layer.assetId : null
}

/** The open canonical design's template, for its panels' real print sizes. */
export function activeTemplate(): { id: string; version: number } | null {
  return teeActive() ? tee.stack.document.template : null
}

/**
 * The fixed view nearest where the studio's free camera was last turned by
 * hand, noted by the stage (`StudioStage`, with `nearestPreset`) and used
 * when Draw is picked on Orbit (client clip 2, 11 Dec). Kept here rather
 * than read from `studio-camera`, so the store, which every page loads,
 * doesn't pull the camera maths into the first load (`/vote`, 12 Dec).
 */
let nearestDrawView: DrawView = 'threeQuarter'

export function noteNearestDrawView({ view }: { view: DrawView }) {
  nearestDrawView = view
}

export const useEditorStore = create<EditorState>()((set, get) => ({
  ...INITIAL_EDITOR_STATE,
  setMode: ({ mode }) => {
    set({ mode })
  },
  selectMesh: ({ selectedMeshName }) => {
    set({ selectedMeshName })
  },
  setGarmentId: ({ garmentId }) => {
    const resolved = resolveGarmentId({ garmentId })

    set((state) => {
      // A cloud design is pinned to its template; it never switches garment.
      if (state.garmentId === resolved || state.cloud) {
        return state
      }

      if (teeActive()) {
        canonicalShelves.set(activeGarment, tee)
      } else {
        shelfCurrent({ garmentId: state.garmentId })
      }

      activeGarment = resolved

      if (isCanonicalGarment({ garmentId: resolved })) {
        tee = canonicalEngineFor({ garmentId: resolved })
      }

      const restored = isCanonicalGarment({ garmentId: resolved }) ? tee : restoreShelf({ garmentId: resolved })

      if (restored) {
        return syncFromStack({
          extra: {
            selectedMeshName: 'body',
            fabricId: null,
            colorId: null,
            activeStroke: null,
            activeLayerEdit: null,
            selectedLayerId: null,
            studioView: 'cloth',
            ...sleeveViewLeft({ cameraPreset: state.cameraPreset, garmentId: resolved }),
          },
        })
      }

      const document = emptyDocument({ garmentId: resolved })
      commandStack = stackFromDocument({ document })
      shelfCurrent({ garmentId: resolved })

      return {
        ...sleeveViewLeft({ cameraPreset: state.cameraPreset, garmentId: resolved }),
        garmentId: resolved,
        selectedMeshName: 'body',
        fabricId: null,
        colorId: null,
        overrides: [],
        document,
        activeStroke: null,
        activeLayerEdit: null,
        selectedLayerId: null,
        studioView: 'cloth',
        undoCount: 0,
        redoCount: 0,
      }
    })
  },
  applyFabric: ({ fabricId, colorId }) => {
    // A canonical garment stores the cloth, not its colour (writer W).
    if (teeActive()) {
      const base = baseFabricFor({ fabricId }) ?? baseFabricFor({ fabricId: colorId })

      if (base) {
        get().setBaseFabric({ fabricId: base })
      }

      return
    }

    set((state) => {
      if (!state.selectedMeshName) {
        return state
      }

      const preset = getFabricById({ id: fabricId }) ?? getFabricById({ id: colorId })

      if (!preset) {
        return state
      }

      const override: MaterialOverride = {
        meshName: state.selectedMeshName,
        color: preset.color,
        roughness: preset.roughness,
        metalness: preset.metalness,
        mapId: preset.mapId,
      }

      return runCommand({
        command: { type: 'applyFabric', override },
        extra: {
          fabricId: preset.id,
          colorId: preset.id,
        },
        also: patternFabricCommand({ fabricId: preset.id, mapId: preset.mapId }),
      })
    })
  },
  applyBaseColor: ({ color }) => {
    set((state) => {
      const meshName = state.selectedMeshName ?? 'body'
      const finish = finishPreset({ finishId: state.baseFinishId })
      const override: MaterialOverride = {
        meshName,
        color,
        roughness: finish?.roughness ?? 0.86,
        metalness: finish?.metalness ?? 0,
        ...(finish?.mapId ? { mapId: finish.mapId } : {}),
      }

      return runCommand({
        command: { type: 'applyFabric', override },
        extra: {
          fabricId: finish?.id ?? state.fabricId,
          colorId: finish?.id ?? color,
        },
      })
    })
  },
  addColourway: () => {
    const colourways = tee.stack.document.colourways ?? []

    if (!teeActive() || colourways.length >= COLOURWAY_LIMITS.max) {
      return null
    }

    const id = createObjectId({ prefix: 'cw' })
    const first: CanonicalColourway[] = colourways.length ? [] : [{ id: createObjectId({ prefix: 'cw' }), name: 'Original' }]
    const cloth = newColourwayCloth({
      document: tee.stack.document,
      choices: INK_COLORS.map((ink) => ink.value as Color),
    })
    const added = { id, name: nextColourwayName({ taken: colourways.map((entry) => entry.name) }), cloth }
    const step = runTeeCommand({ engine: tee, command: { type: 'setColourways', colourways: [...first, ...colourways, added] } })

    if (!step.changed) {
      return null
    }

    tee = step.engine
    colourwayShown = id
    set(syncFromStack())
    return id
  },
  updateColourway: ({ colourwayId, name, cloth, print }) => {
    const colourways = tee.stack.document.colourways ?? []
    const index = colourways.findIndex((entry) => entry.id === colourwayId)

    if (!teeActive() || index < 0) {
      return
    }

    const next: CanonicalColourway = { ...colourways[index]! }
    const cleaned = name === undefined ? '' : cleanColourwayName({ value: name })

    if (cleaned) {
      next.name = cleaned
    }

    // The first colourway is the design as drawn: its colours are the design's.
    if (index > 0) {
      const clothColor = cloth === undefined ? null : toColor({ value: cloth })
      const printColor = print ? toColor({ value: print }) : null

      if (clothColor) {
        next.cloth = clothColor
      }

      if (print === null) {
        delete next.print
      } else if (printColor) {
        next.print = printColor
      }
    }

    const step = runTeeCommand({
      engine: tee,
      command: { type: 'setColourways', colourways: colourways.map((entry, at) => (at === index ? next : entry)) },
    })
    tee = step.engine
    set(syncFromStack())
  },
  removeColourway: ({ colourwayId }) => {
    const colourways = tee.stack.document.colourways ?? []
    const index = colourways.findIndex((entry) => entry.id === colourwayId)

    if (!teeActive() || index < 0) {
      return
    }

    const commands: CanonicalCommand[] = []

    // The next one becomes the design as drawn before the first goes.
    if (index === 0) {
      commands.push({ type: 'makeColourwayFirst', colourwayId: colourways[1]!.id })
    }

    const after = index === 0 ? [colourways[1]!, ...colourways.slice(2)].map((entry, at) => (at === 0 ? { id: entry.id, name: entry.name } : entry)) : colourways.filter((entry) => entry.id !== colourwayId)
    commands.push({ type: 'setColourways', colourways: after.length >= COLOURWAY_LIMITS.min ? after : null })
    const step = runTeeCommand({ engine: tee, command: { type: 'batch', commands } })
    tee = step.engine
    set(syncFromStack())
  },
  moveColourway: ({ colourwayId, toIndex }) => {
    const colourways = tee.stack.document.colourways ?? []
    const from = colourways.findIndex((entry) => entry.id === colourwayId)
    const to = Math.max(0, Math.min(colourways.length - 1, Math.round(toIndex)))

    if (!teeActive() || from < 0 || from === to) {
      return
    }

    const order = colourways.map((entry) => entry.id)
    order.splice(to, 0, ...order.splice(from, 1))
    const commands: CanonicalCommand[] = []

    // A new first colourway redraws the design in its colours; the old first keeps its own.
    if (order[0] !== colourways[0]!.id) {
      commands.push({ type: 'makeColourwayFirst', colourwayId: order[0]! })
    }

    commands.push({ type: 'reorderColourways', order })
    const step = runTeeCommand({ engine: tee, command: { type: 'batch', commands } })
    tee = step.engine
    set(syncFromStack())
  },
  showColourway: ({ colourwayId }) => {
    if (!teeActive()) {
      return
    }

    colourwayShown = colourwayId
    set(syncFromStack())
  },
  setBaseFabric: ({ fabricId }) => {
    if (!teeActive()) {
      return
    }

    set(() => {
      const preset = fabricId ? getFabricById({ id: fabricId }) : undefined
      const drape = preset ? patternFabricCommand({ fabricId: preset.id, mapId: preset.mapId }) : undefined
      const command: CanonicalCommand = { type: 'setFabric', fabric: fabricId }
      const step = runTeeCommand({ engine: tee, command: drape ? { type: 'batch', commands: [command, drape] } : command })

      if (step.refusal) {
        return syncFromStack({ extra: { limitNotice: step.refusal } })
      }

      tee = step.engine
      return syncFromStack()
    })
  },
  applyCustomFabric: ({ imported, sources = {} }) => {
    if (!teeActive()) {
      return false
    }

    const { customFabric, fabric } = imported
    const base = tee.stack.document.base
    // The garment colour becomes the cloth's own, so the scan shows as it is;
    // a patterned base keeps its second colour.
    const tone = customFabric.tone
    const recolour: CanonicalCommand | undefined = !tone
      ? undefined
      : base.kind === 'solid'
        ? { type: 'setBase', base: { kind: 'solid', color: tone } }
        : { type: 'setBase', base: withClothColor({ base, color: tone }) }
    const drape = patternDrapeCommand({ fabric: customFabric.drape })
    const commands: CanonicalCommand[] = [
      ...(recolour ? [recolour] : []),
      { type: 'setCustomFabric', customFabric, fabric },
      ...(drape ? [drape] : []),
    ]
    const step = runTeeCommand({
      engine: { ...tee, assetSources: { ...tee.assetSources, ...sources } },
      command: { type: 'batch', commands },
    })

    if (step.refusal || step.issues) {
      set(syncFromStack({ extra: step.refusal ? { limitNotice: step.refusal } : {} }))
      return false
    }

    tee = step.engine
    set(syncFromStack({ extra: { recentImport: imported } }))
    return true
  },
  removeCustomFabric: () => {
    if (!teeActive() || !tee.stack.document.base.customFabric) {
      set({ recentImport: null })
      return
    }

    // The closest preset stays, and the pattern is cut from that cloth.
    const fallback = tee.stack.document.base.fabric
    const preset = fallback ? getFabricById({ id: fallback }) : undefined
    const drape = preset ? patternFabricCommand({ fabricId: preset.id, mapId: preset.mapId }) : undefined
    const command: CanonicalCommand = { type: 'setCustomFabric', customFabric: null }
    const step = runTeeCommand({ engine: tee, command: drape ? { type: 'batch', commands: [command, drape] } : command })

    if (step.refusal) {
      set(syncFromStack({ extra: { limitNotice: step.refusal } }))
      return
    }

    tee = step.engine
    set(syncFromStack({ extra: { recentImport: null } }))
  },
  addSectionFill: ({ source, sides }) => {
    if (!teeActive()) {
      return []
    }

    const state = get()
    const document = tee.stack.document
    const template = document.template
    let fillSource: CanonicalFillLayer['source']
    let replace: string | null = null
    let here: CanonicalPanelId = canonicalPanel({ renderPanel: state.paintPanel, template })

    if (source.kind === 'image') {
      const found = findLayer({ document, layerId: source.replaceLayerId })

      if (!found || found.layer.kind !== 'image' || found.layer.locked) {
        return []
      }

      fillSource = { assetId: found.layer.assetId, aspect: found.layer.aspect }
      replace = found.layer.id
      here = found.panel
    } else {
      const ground = toColor({ value: source.colors[0] })
      const ink = toColor({ value: source.colors[1] })

      if (!ground || !ink) {
        return []
      }

      fillSource = { pattern: source.pattern, colors: [ground, ink] }
    }

    const panels = sides === 'all' ? panelIdsOf({ document }) : [here]
    const ids = panels.map(() => createObjectId({ prefix: 'fill' }))
    const commands: CanonicalCommand[] = [
      ...(replace ? [{ type: 'removeLayer' as const, layerId: replace }] : []),
      ...panels.flatMap((panel, index): CanonicalCommand[] => {
        const id = ids[index]!
        // A fill is a ground (tester pass 3): it goes under the graphics,
        // words and ink already on the side, just above any fill there, so
        // nothing is covered and a new fill still shows over an old one.
        const kept = document.panels[panel].layers.filter((layer) => layer.id !== replace)
        const toIndex = sectionFillIndex({ layers: kept })

        return [
          {
            type: 'addLayer' as const,
            panel,
            // Defaults are written as they are: a fill always carries its tile
            // and turn, and leaves out a zero phase.
            layer: {
              id,
              kind: 'fill' as const,
              visible: true,
              opacity: 1,
              source: structuredClone(fillSource),
              tile: DEFAULT_FILL_TILE,
              rotation: 0,
            },
          },
          ...(toIndex < kept.length ? [{ type: 'moveLayer' as const, layerId: id, toIndex }] : []),
        ]
      }),
    ]
    const step = runTeeCommand({ engine: tee, command: { type: 'batch', commands } })

    if (step.refusal || !step.changed) {
      set(syncFromStack({ extra: step.refusal ? { limitNotice: step.refusal } : {} }))
      return []
    }

    tee = step.engine
    // The fill on the side being worked on is the one selected.
    const selected = ids[panels.indexOf(here)] ?? ids[0]!
    set(syncFromStack({ extra: { selectedLayerId: selected, activeLayerEdit: null } }))
    return ids
  },
  applyReadyPrint: ({ printId, side }) => {
    const print = readyPrint({ id: printId })

    if (!teeActive() || !print) {
      return []
    }

    const document = tee.stack.document
    const sides = readyPrintSides({ document, side })
    const commands: CanonicalCommand[] = []
    const ids: string[] = []

    for (const { panel, renderPanel } of sides) {
      const layers = document.panels[panel]?.layers ?? []
      const old = layers.filter((layer) => isReadyPrintLayer({ layer }) && !layer.locked) as CanonicalFillLayer[]

      // The same print again changes nothing.
      if (old.length === 1 && 'assetId' in old[0]!.source && old[0]!.source.assetId === print.assetId && old[0]!.visible) {
        continue
      }

      const kept = layers.filter((layer) => !old.some((entry) => entry.id === layer.id))
      const last = old.at(-1)
      const toIndex = last ? layers.slice(0, layers.indexOf(last)).filter((layer) => kept.includes(layer)).length : sectionFillIndex({ layers: kept })
      const id = createObjectId({ prefix: 'fill' })
      ids.push(id)
      commands.push(
        ...old.map((layer) => ({ type: 'removeLayer' as const, layerId: layer.id })),
        {
          type: 'addLayer',
          panel,
          layer: {
            id,
            kind: 'fill',
            visible: true,
            opacity: last?.opacity ?? 1,
            source: { assetId: print.assetId, aspect: 1 },
            tile: last?.tile ?? storedPrintTile({ document: get().document, panel: renderPanel, tile: print.tile }),
            rotation: last?.rotation ?? 0,
          },
        },
        ...(toIndex < kept.length ? [{ type: 'moveLayer' as const, layerId: id, toIndex }] : []),
      )
    }

    return runReadyPrints({ commands }) ? ids : []
  },
  clearReadyPrints: ({ side }) => {
    if (!teeActive()) {
      return 0
    }

    const document = tee.stack.document
    const commands = readyPrintSides({ document, side }).flatMap(({ panel }) =>
      (document.panels[panel]?.layers ?? [])
        .filter((layer) => isReadyPrintLayer({ layer }) && !layer.locked)
        .map((layer): CanonicalCommand => ({ type: 'removeLayer', layerId: layer.id })),
    )

    return runReadyPrints({ commands }) ? commands.length : 0
  },
  sizeReadyPrints: ({ side, tile }) => {
    if (!teeActive()) {
      return
    }

    const document = tee.stack.document
    const commands = readyPrintSides({ document, side }).flatMap(({ panel, renderPanel }) =>
      (document.panels[panel]?.layers ?? [])
        .filter((layer) => isReadyPrintLayer({ layer }) && !layer.locked)
        .map(
          (layer): CanonicalCommand => ({
            type: 'updateFill',
            layerId: layer.id,
            patch: { tile: storedPrintTile({ document: get().document, panel: renderPanel, tile }) },
          }),
        ),
    )
    runReadyPrints({ commands })
  },
  updateFill: ({ layerId, patch }) => {
    if (!teeActive()) {
      return
    }

    set((state) => {
      const found = findLayer({ document: tee.stack.document, layerId })

      if (!found || found.layer.kind !== 'fill') {
        return state
      }

      // The studio shows a mirrored panel (the @2 back) as seen from behind:
      // its turn and sideways phase run the other way in the document.
      const mirrored = rendersMirrored({ template: tee.stack.document.template, panel: found.panel })
      const next: CanonicalFillPatch = {}

      if (patch.tile !== undefined) {
        next.tile = Math.min(CANONICAL_LIMITS.maxFillTile, Math.max(CANONICAL_LIMITS.minFillTile, patch.tile))
      }

      if (patch.rotation !== undefined) {
        next.rotation = wrapAngle({ value: mirrored ? -patch.rotation : patch.rotation })
      }

      const phase = (value: number) => {
        const wrapped = ((value % 1) + 1) % 1
        // Six decimals are kept, so a phase that rounds to a whole repeat is none.
        return Math.round(wrapped * 1e6) >= 1e6 ? 0 : wrapped
      }

      if (patch.offsetX !== undefined) {
        const value = phase(patch.offsetX)
        next.offsetX = mirrored && value !== 0 ? phase(1 - value) : value
      }

      if (patch.offsetY !== undefined) {
        next.offsetY = phase(patch.offsetY)
      }

      if (patch.colors) {
        const ground = toColor({ value: patch.colors[0] })
        const ink = toColor({ value: patch.colors[1] })

        if (!ground || !ink) {
          return state
        }

        next.colors = [ground, ink]
      }

      const step = runTeeCommand({ engine: tee, command: { type: 'updateFill', layerId, patch: next } })

      if (!step.changed) {
        return step.refusal ? { limitNotice: step.refusal } : state
      }

      tee = step.engine
      return syncFromStack({ extra: { selectedLayerId: layerId } })
    })
  },
  undoLast: () => {
    set(() => {
      if (teeActive()) {
        tee = undoTee({ engine: tee })
      } else {
        commandStack = undoCommand({ stack: commandStack })
      }
      return syncFromStack({
        extra: { activeLayerEdit: null, activeStroke: null },
      })
    })
  },
  redoLast: () => {
    set(() => {
      if (teeActive()) {
        tee = redoTee({ engine: tee })
      } else {
        commandStack = redoCommand({ stack: commandStack })
      }
      return syncFromStack({
        extra: { activeLayerEdit: null, activeStroke: null },
      })
    })
  },
  canUndo: () =>
    teeActive() ? tee.stack.past.length > 0 : canUndo({ stack: commandStack }),
  canRedo: () =>
    teeActive() ? tee.stack.future.length > 0 : canRedo({ stack: commandStack }),
  loadDesign: ({ design }) => {
    const document = documentFromDesign({ design })
    const garmentId = resolveGarmentId({ garmentId: design.garmentId })
    const loaded = loadEngine({ document, garmentId })
    const { snapshots } = rememberSnapshot({
      title: design.title,
      document,
      kind: 'entered',
      still: design.thumbnailDataUrl,
      lookId: design.id,
      existing: get().snapshots,
    })

    set({
      ...syncFromStack(),
      ...loaded,
      cloud: null,
      title: design.title,
      author: design.author,
      fabricId: null,
      colorId: null,
      selectedMeshName: 'body',
      activeStroke: null,
      activeLayerEdit: null,
      selectedLayerId: null,
      undoCount: 0,
      redoCount: 0,
      snapshots,
      publishTags: design.tags ? [...design.tags] : [],
      publishMethod: design.method ?? null,
      challengeId: design.challengeId ?? null,
      avatarId: design.avatarId ?? null,
    })
  },
  publishLook: ({ design }) => {
    const { snapshots } = rememberSnapshot({
      title: design.title,
      document: get().document,
      kind: 'entered',
      still: design.thumbnailDataUrl,
      existing: get().snapshots,
    })

    set({
      title: design.title,
      author: design.author,
      lookSerial: get().lookSerial + 1,
      lastPublished: {
        title: design.title,
        author: design.author,
        thumbnailDataUrl: design.thumbnailDataUrl,
        overrides: [...design.overrides],
        garmentId: resolveGarmentId({ garmentId: design.garmentId }),
        ...(design.artMap ? { artMap: design.artMap } : {}),
        ...(design.structural ? { structural: design.structural } : {}),
        ...(design.document ? { document: design.document } : {}),
        ...(design.tags && design.tags.length > 0
          ? { tags: [...design.tags] }
          : {}),
        ...(design.method ? { method: design.method } : {}),
        ...(design.challengeId ? { challengeId: design.challengeId } : {}),
        ...(design.createdAt ? { createdAt: design.createdAt } : {}),
        ...(design.avatarId ? { avatarId: design.avatarId } : {}),
        ...(design.angleStills && design.angleStills.length > 0
          ? { angleStills: [...design.angleStills] }
          : {}),
      },
      snapshots,
    })
  },
  reset: () => {
    garmentShelves.clear()
    canonicalShelves.clear()
    tee = createTeeEngine({ revision: tee.stack.revision + 1 })
    activeGarment = 'tee'
    commandStack = stackFromDocument({ document: emptyDocument({ garmentId: 'tee' }) })
    set({
      ...INITIAL_EDITOR_STATE,
      ...syncFromStack(),
      lastPublished: null,
      selectedMeshName: 'body',
      garmentId: 'tee',
      activeStroke: null,
      activeLayerEdit: null,
      selectedLayerId: null,
      snapshots: listSnapshots(),
      avatarMeasurements: {
        height: DEFAULT_AVATAR_MEASUREMENTS.height,
        chest: DEFAULT_AVATAR_MEASUREMENTS.chest,
        waist: DEFAULT_AVATAR_MEASUREMENTS.waist,
      },
    })
  },
  setPaintPanel: ({ paintPanel }) => {
    set({ paintPanel })
  },
  showPanel: ({ panel }) => {
    set((state) =>
      state.paintPanel === panel && state.cameraPreset === panel
        ? state
        : // Camera presets are named by render panel, as `paintPanel` is.
          { paintPanel: panel, ...(state.paintPanel !== panel && !state.capturingAngles ? { cameraPreset: panel as CameraPreset } : {}) },
    )
  },
  setPaintTool: ({ paintTool }) => {
    set({ paintTool })
  },
  setPaintColor: ({ paintColor }) => {
    set({ paintColor })
  },
  setPaintWidth: ({ paintWidth }) => {
    set({ paintWidth: Math.min(1, Math.max(0.004, paintWidth)) })
  },
  setPaintOpacity: ({ paintOpacity }) => {
    set({ paintOpacity: Math.min(1, Math.max(0, paintOpacity)) })
  },
  setPaintHardness: ({ paintHardness }) => {
    set({ paintHardness: Math.min(1, Math.max(0, paintHardness)) })
  },
  setStudioView: ({ studioView }) => {
    set({ studioView })
  },
  setCreateStep: ({ createStep: requested }) => {
    // A step id from an old link or a bad value never reaches the screens.
    const createStep = isCreateStepId(requested) ? requested : 'select'
    set(() => {
      return {
        createStep,
        rotateView: false,
        ...(forcesClothView({ step: createStep }) ? { studioView: 'cloth' as const } : {}),
      }
    })
  },
  setDesignTool: ({ designTool }) => {
    // Which panel shows, and what a press on the cloth does: any switch
    // lets go of the Rotate-view hold.
    set((state) => ({
      designTool,
      rotateView: false,
      // Draw on the Orbit view would only turn the garment: picking it turns
      // to the nearest fixed view, so the first stroke draws (client clip 2).
      ...(designTool === 'draw' && state.cameraPreset === 'orbit' && !state.capturingAngles
        ? { cameraPreset: nearestDrawView as CameraPreset }
        : {}),
      // Picking Draw is picking up the brush: what was picked is let go, so
      // the first stroke draws rather than only letting go of it.
      ...(designTool === 'draw' && state.designTool !== 'draw' ? { selectedLayerId: null, multiSelection: [], activeLayerEdit: null } : {}),
      // Trims are picked only in their own tool; layers aren't there.
      ...(designTool === 'trims' && state.designTool !== 'trims' ? { selectedLayerId: null, multiSelection: [], activeLayerEdit: null } : {}),
      ...(designTool !== 'trims' ? { selectedTrimId: null } : {}),
    }))
  },
  setRotateView: ({ rotateView }) => {
    set({ rotateView })
  },
  flashPanel: ({ panel }) => {
    set({ panelFlash: panel })
    window.clearTimeout(panelFlashTimer)
    panelFlashTimer = window.setTimeout(() => {
      set((state) => (state.panelFlash === panel ? { panelFlash: null } : state))
    }, PANEL_FLASH_MS)
  },
  setPublishTags: ({ tags }) => {
    set({
      publishTags: tags
        .map((tag) => tag.trim())
        .filter(Boolean)
        .slice(0, 8),
    })
  },
  setPublishMethod: ({ method }) => {
    set({ publishMethod: method })
  },
  setChallengeId: ({ challengeId }) => {
    set({ challengeId })
  },
  setAvatarId: ({ avatarId }) => {
    const measurements = avatarMeasurementsFor({ avatarId })

    // On a canonical garment the figure is part of the design: saved, published, one undo step.
    if (teeActive()) {
      const step = runTeeCommand({ engine: tee, command: { type: 'setAvatar', avatar: avatarId && measurements ? { id: avatarId } : null } })
      tee = step.engine
      set(syncFromStack())
      return
    }

    set(measurements ? { avatarId, avatarMeasurements: measurements } : { avatarId })
  },
  setAvatarHidden: ({ hidden }) => {
    set({ avatarHidden: hidden })
  },
  setAvatarMeasurements: ({ measurements }) => {
    set((state) => ({
      avatarMeasurements: {
        height: measurements.height ?? state.avatarMeasurements.height,
        chest: measurements.chest ?? state.avatarMeasurements.chest,
        waist: measurements.waist ?? state.avatarMeasurements.waist,
        hip: measurements.hip ?? state.avatarMeasurements.hip,
        build: measurements.build ?? state.avatarMeasurements.build,
      },
    }))
  },
  resetAvatarMeasurements: () => {
    set({
      avatarMeasurements: {
        height: DEFAULT_AVATAR_MEASUREMENTS.height,
        chest: DEFAULT_AVATAR_MEASUREMENTS.chest,
        waist: DEFAULT_AVATAR_MEASUREMENTS.waist,
      },
    })
  },
  setCameraPreset: ({ cameraPreset }) => {
    set({ cameraPreset })
  },
  releaseHeldView: () => {
    set((state) => (state.cameraPreset === 'orbit' || state.capturingAngles ? state : { cameraPreset: 'orbit' }))
  },
  setCapturingAngles: ({ capturingAngles }) => {
    set({ capturingAngles })
  },
  setBackground: ({ background }) => {
    // On a canonical garment the background is part of the design: saved, shared, one undo step.
    if (teeActive()) {
      const step = runTeeCommand({
        engine: tee,
        command: { type: 'setBackground', background: background === DEFAULT_BACKGROUND ? null : { id: background } },
      })
      tee = step.engine
      set(syncFromStack())
      return
    }

    set({ background })
  },
  setSurface: ({ surface }) => {
    set({ surface })
  },
  setOutlineOnly: ({ outlineOnly }) => {
    set({ outlineOnly })
  },
  setBasePattern: ({ patternId, ink }) => {
    set((state) => {
      if (teeActive()) {
        const command = basePatternCommand({
          engine: tee,
          patternId,
          fillColor: ink ?? state.paintColor,
        })

        if (!command) {
          return state
        }

        const step = runTeeCommand({ engine: tee, command })

        if (step.refusal) {
          return syncFromStack({ extra: { limitNotice: step.refusal } })
        }

        tee = step.engine
        return syncFromStack({
          extra: {
            basePatternId: patternId,
            selectedLayerId: state.selectedLayerId?.startsWith('base-fill')
              ? null
              : state.selectedLayerId,
          },
        })
      }

      const before = cloneDocument({ document: state.document })
      const next = cloneDocument({ document: state.document })
      next.layers = next.layers.filter(
        (layer) =>
          layer.id !== 'base-fill' && !layer.id.startsWith('base-fill-'),
      )

      let selectedLayerId: string | null = state.selectedLayerId
      const panels = garmentPanels({ garmentId: state.garmentId })
      const panelIds =
        panels.length > 0
          ? panels.map((panel) => panel.id)
          : ([state.paintPanel] as PanelId[])

      if (patternId !== 'solid') {
        for (const panel of panelIds) {
          const layerId = `base-fill-${panel}`
          next.layers.push({
            id: layerId,
            kind: 'pattern',
            // A garment without a template has no colour points: a fade stands in.
            patternId: patternId === 'blend' ? 'gradient' : patternId,
            panel,
            color: state.paintColor,
            x: 0.5,
            y: 0.5,
            scale: 1.05,
            rotation: 0,
            opacity: patternId === 'gradient' || patternId === 'blend' ? 0.85 : 1,
            visible: true,
          })
        }
        selectedLayerId = `base-fill-${state.paintPanel}`
      } else if (
        selectedLayerId === 'base-fill' ||
        selectedLayerId?.startsWith('base-fill-')
      ) {
        selectedLayerId = null
      }

      commandStack = {
        document: next,
        past: [...commandStack.past, before],
        future: [],
      }

      return {
        ...syncFromStack({
          extra: {
            basePatternId: patternId,
            selectedLayerId,
          },
        }),
      }
    })
  },
  setBaseStyle: ({ colors, period, angle, direction, midpoint }) => {
    if (!teeActive()) {
      return
    }

    set(() => {
      const command = baseStyleCommand({ base: tee.stack.document.base, colors, period, angle, direction, midpoint })

      if (!command) {
        return {}
      }

      const step = runTeeCommand({ engine: tee, command })

      if (step.refusal) {
        return syncFromStack({ extra: { limitNotice: step.refusal } })
      }

      tee = step.engine
      return syncFromStack()
    })
  },
  setBlendPoints: ({ points }) => {
    if (!teeActive()) {
      return false
    }

    const command = blendPointsCommand({ document: tee.stack.document, points })

    if (!command) {
      return false
    }

    const step = runTeeCommand({ engine: tee, command })

    if (step.refusal) {
      set(syncFromStack({ extra: { limitNotice: step.refusal } }))
      return false
    }

    tee = step.engine
    set(syncFromStack())
    return true
  },
  setBaseFinish: ({ finishId }) => {
    set((state) => {
      const finish = finishPreset({ finishId })
      const meshName = state.selectedMeshName ?? 'body'

      if (!finish) {
        return { baseFinishId: finishId }
      }

      const currentColor =
        state.overrides.find((entry) => entry.meshName === meshName)?.color ??
        finish.color

      const override: MaterialOverride = {
        meshName,
        color: currentColor,
        roughness: finish.roughness,
        metalness: finish.metalness,
        ...(finish.mapId ? { mapId: finish.mapId } : {}),
      }

      return runCommand({
        command: { type: 'applyFabric', override },
        extra: {
          fabricId: finish.id,
          colorId: finish.id,
          baseFinishId: finishId,
        },
      })
    })
  },
  copyLayerToOpposite: ({ layerId }) => {
    set((state) => {
      const layer = state.document.layers.find((entry) => entry.id === layerId)

      if (
        !layer ||
        (layer.kind !== 'graphic' &&
          layer.kind !== 'text' &&
          layer.kind !== 'pattern')
      ) {
        return state
      }

      const panel = oppositePanel({ panel: layer.panel })
      const nextId = createObjectId({
        prefix:
          layer.kind === 'text'
            ? 'word'
            : layer.kind === 'pattern'
              ? 'print'
              : 'mark',
      })

      if (layer.kind === 'graphic') {
        return runCommand({
          command: {
            type: 'addGraphic',
            layer: { ...unlocked({ layer }), id: nextId, panel },
          },
          extra: { selectedLayerId: nextId },
        })
      }

      if (layer.kind === 'text') {
        return runCommand({
          command: {
            type: 'addText',
            layer: { ...unlocked({ layer }), id: nextId, panel },
          },
          extra: { selectedLayerId: nextId },
        })
      }

      return runCommand({
        command: {
          type: 'addPattern',
          layer: { ...layer, id: nextId, panel },
        },
        extra: { selectedLayerId: nextId },
      })
    })
  },
  duplicateLayer: ({ layerId }) => {
    set((state) => {
      const layer = placeableLayer({ document: state.document, layerId })
      return layer ? addCopy({ layer: offsetCopy({ layer }) }) : state
    })
  },
  copyLayer: ({ layerId }) => {
    get().copyLayers({ layerIds: [layerId] })
  },
  copyLayers: ({ layerIds }) => {
    const document = get().document
    const layers = layerIds.flatMap((layerId) => {
      const layer = placeableLayer({ document, layerId })

      if (!layer) {
        return []
      }

      const group = layer.kind === 'pattern' ? undefined : layer.group
      const whole = group !== undefined && groupMemberIds({ document, layerId }).every((id) => layerIds.includes(id))

      if (group === undefined || whole) {
        return [layer]
      }

      const { group: _group, ...rest } = layer as PlaceableLayer & { group?: string }
      return [rest as PlaceableLayer]
    })

    if (layers.length > 0) {
      clipboardLayers = layers
    }
  },
  pasteLayer: () => {
    set((state) => {
      if (clipboardLayers.length === 0) {
        return state
      }

      // On its own panel a paste steps aside, as a duplicate does, and the
      // next paste steps from there. On another panel it keeps its place.
      // Copied as one, the items all step together, so their layout holds.
      const stepAside = clipboardLayers.some((layer) => layer.panel === state.paintPanel)
      const placed = clipboardLayers.map((layer) =>
        stepAside ? offsetCopy({ layer: { ...layer, panel: state.paintPanel } }) : { ...layer, panel: state.paintPanel },
      )
      // Each copied group becomes a new group of its own.
      const newGroups = new Map<string, string>()
      const copies = placed.map((layer) => {
        const from = layer.kind === 'pattern' ? undefined : layer.group
        let group: string | undefined

        if (from) {
          group = newGroups.get(from) ?? createObjectId({ prefix: 'group' })
          newGroups.set(from, group)
        }

        return copyCommand({ layer, group })
      })
      const ids = copies.map((copy) => copy.id)
      const next = runCommand({
        command: copies.length === 1 ? copies[0]!.command : { type: 'batch', commands: copies.map((copy) => copy.command) },
        extra: { selectedLayerId: ids.at(-1)!, multiSelection: ids.length > 1 ? ids : [], activeLayerEdit: null },
      })

      if (next.selectedLayerId !== state.selectedLayerId) {
        clipboardLayers = placed
      }

      return next
    })
  },
  discardStroke: () => {
    set({ activeStroke: null })
  },
  startStroke: ({ panel, point, pressure }) => {
    set((state) => {
      const tool: StrokeTool =
        state.paintTool === 'fill'
          ? 'fill'
          : state.paintTool === 'eraser'
            ? 'eraser'
            : 'brush'
      const base = state.paintColor.replace('#', '').slice(0, 6)
      const alpha = Math.round(state.paintOpacity * 255)
        .toString(16)
        .padStart(2, '0')
      const hardnessPressure =
        pressure !== undefined
          ? pressure * (0.35 + state.paintHardness * 0.65)
          : 0.35 + state.paintHardness * 0.65
      const color =
        state.paintOpacity >= 0.999 ? `#${base}` : `#${base}${alpha}`
      const stroke: Stroke = {
        id: createObjectId({ prefix: 'ink' }),
        panel,
        points: [{ ...point, p: hardnessPressure }],
        color,
        width: state.paintWidth,
        tool,
      }
      // Refused as the pen goes down, so ink never appears and then vanishes.
      const refused = teeActive() ? strokeRefusal({ engine: tee, stroke }) : null

      if (refused) {
        return { activeStroke: null, limitNotice: refused }
      }

      return { activeStroke: stroke }
    })
  },
  appendStroke: ({ point, pressure }) => {
    set((state) => {
      if (!state.activeStroke) {
        return state
      }

      // A v2 stroke holds at most `pointsPerStroke` points; past that the
      // pen stops inking until it lifts, instead of losing the stroke (#162).
      const max = CANONICAL_LIMITS.pointsPerStroke

      if (teeActive() && state.activeStroke.points.length >= max) {
        return state.limitNotice
          ? state
          : {
              limitNotice: limitMessage({
                counter: {
                  kind: 'points',
                  panel: canonicalPanel({ renderPanel: state.activeStroke.panel, template: tee.stack.document.template }),
                  used: state.activeStroke.points.length,
                  max,
                },
              }),
            }
      }

      const hardnessPressure =
        pressure !== undefined
          ? pressure * (0.35 + state.paintHardness * 0.65)
          : 0.35 + state.paintHardness * 0.65

      return {
        activeStroke: {
          ...state.activeStroke,
          points: [
            ...state.activeStroke.points,
            {
              ...point,
              p: hardnessPressure,
            },
          ],
        },
      }
    })
  },
  endStroke: () => {
    set((state) => {
      if (!state.activeStroke || state.activeStroke.points.length === 0) {
        return { activeStroke: null }
      }

      const next = runCommand({
        command: { type: 'addStroke', stroke: state.activeStroke },
      })

      return {
        ...next,
        activeStroke: null,
      }
    })
  },
  cancelStroke: ({ pointerType }) => {
    if (pointerType === 'touch') {
      get().discardStroke()
      return
    }

    get().endStroke()
  },
  clearInk: ({ panel } = {}) => {
    set((state) =>
      runCommand({
        command: { type: 'clearPaint', panel: panel ?? state.paintPanel },
        extra: { activeStroke: null },
      }),
    )
  },
  addGraphic: ({ src, panel, x, y, aspect }) => {
    if (!isSafeLayerSrc({ src })) {
      return
    }

    const shape = aspect !== undefined && Number.isFinite(aspect) && aspect > 0 && Math.abs(aspect - 1) > 0.01 ? aspect : undefined

    set((state) => {
      const layerId = createObjectId({ prefix: 'mark' })
      const layer: GraphicLayer = {
        id: layerId,
        kind: 'graphic',
        panel: panel ?? state.paintPanel,
        src,
        ...(shape === undefined ? {} : { aspect: shape }),
        x: x ?? 0.5,
        y: y ?? 0.48,
        scale: placementScale({
          panel: panel ?? state.paintPanel,
          scale: 0.28,
          aspect: shape ?? 1,
          surface: panelSurface({ template: tee.stack.document.template, panel: panel ?? state.paintPanel }),
        }),
        rotation: 0,
        opacity: 1,
        visible: true,
      }

      return runCommand({
        command: { type: 'addGraphic', layer: x === undefined ? placedForYou({ layer, document: state.document }) : layer },
        extra: { selectedLayerId: layerId },
      })
    })
  },
  addText: ({ content, panel, x, y, face, scale }) => {
    // Lines broken with Shift + Enter stay; one line is trimmed as it always was.
    const trimmed = tidyTextContent(content)

    if (!trimmed) {
      return
    }

    set((state) => {
      const layerId = createObjectId({ prefix: 'word' })
      const target = panel ?? state.paintPanel
      const layer: TextLayer = {
        id: layerId,
        kind: 'text',
        panel: target,
        content: textLines(trimmed).join('\n'),
        face: face ?? state.textFace,
        ...textStyleOf(state.textStyle),
        color: textInkFor({ textColor: state.textColor, document: state.document }),
        x: x ?? 0.5,
        y: y ?? 0.38,
        scale: scale ?? state.textScale,
        rotation: 0,
        opacity: 1,
        visible: true,
      }
      // Measured on the panel's true shape, so a long word fits a narrow front.
      const surface = teeActive()
        ? renderPanelSurface({ panel: target, template: tee.stack.document.template })
        : undefined
      const sized = { ...layer, scale: fittedTextScale({ layer: { ...layer, surface } }) }

      // Placed for you, a phrase that would only fit as a hairline goes on two lines, as one group.
      if (x === undefined) {
        const [placed] = piecePlacedForYou({ layers: [sized], document: state.document })
        const wrapped = placed!.scale < READABLE_WORD_SCALE ? wrappedForYou({ layer, surface, document: state.document }) : null

        if (wrapped && wrapped[0]!.scale > placed!.scale * 1.15) {
          return runCommand({
            command: { type: 'batch', commands: wrapped.map((line) => ({ type: 'addText', layer: line }) as DesignCommand) },
            extra: { selectedLayerId: wrapped[1]!.id, multiSelection: wrapped.map((line) => line.id), typeDraft: '' },
          })
        }

        return runCommand({
          command: { type: 'addText', layer: placed! },
          extra: { selectedLayerId: layerId, typeDraft: '' },
        })
      }

      // Placed at a point, it stays where it was put.
      const placed = sized

      return runCommand({
        command: {
          type: 'addText',
          layer: placed,
        },
        extra: { selectedLayerId: layerId, typeDraft: '' },
      })
    })
  },
  selectLayer: ({ selectedLayerId }) => {
    set((state) => {
      // The panel follows its layer, so a typed word lands beside it.
      const layer = state.document.layers.find((entry) => entry.id === selectedLayerId)
      const panel = layer && 'panel' in layer ? layer.panel : state.paintPanel
      return { selectedLayerId, multiSelection: [], activeLayerEdit: null, paintPanel: panel, ...(selectedLayerId ? { selectedTrimId: null } : {}) }
    })
  },
  selectTrim: ({ trimId }) => {
    set((state) => {
      const trims = state.document.trims
      const placed = placedTrims(trims).find((entry) => entry.id === trimId)
      return {
        selectedTrimId: trimId,
        ...(trimId ? { selectedLayerId: null, multiSelection: [], activeLayerEdit: null } : {}),
        ...(placed ? { paintPanel: placed.panel } : {}),
      }
    })
  },
  editGarmentTrims: ({ edit }) => {
    if (!teeActive()) {
      return { ok: false, reason: 'Trims go on this garment once it has loaded.' }
    }

    const result = editTrims({ trims: get().document.trims, edit })

    if (!result.ok) {
      return result
    }

    // The studio speaks render panels; the document stores its own.
    const template = tee.stack.document.template
    const trims = result.trims
      ? mapTrimPanels({
          trims: result.trims,
          panelOf: (panel) => canonicalPanel({ renderPanel: panel, template }),
          mirrored: (panel) => rendersMirrored({ template, panel: canonicalPanel({ renderPanel: panel, template }) }),
        })
      : null
    const step = runTeeCommand({ engine: tee, command: { type: 'setTrims', trims } })

    if (step.refusal || step.issues) {
      set(syncFromStack())
      return { ok: false, reason: step.refusal ?? 'That trim doesn’t fit there.' }
    }

    tee = step.engine
    const picked = result.id ?? (edit.type === 'remove' ? null : get().selectedTrimId)
    set(syncFromStack({ extra: { selectedTrimId: picked, ...(picked ? { selectedLayerId: null, multiSelection: [], activeLayerEdit: null } : {}) } }))
    return result
  },
  toggleInSelection: ({ layerId }) => {
    set((state) => {
      const layer = placeableLayer({ document: state.document, layerId })
      const current = selectionIds(state)
      const primary = current.length > 0 ? placeableLayer({ document: state.document, layerId: current.at(-1)! }) : null

      // Nothing yet, or another side: it starts a new selection.
      if (!layer || !primary || primary.panel !== layer.panel) {
        const panel = layer?.panel ?? state.paintPanel
        return { selectedLayerId: layer ? layerId : state.selectedLayerId, multiSelection: [], activeLayerEdit: null, paintPanel: panel }
      }

      // A grouped item comes or goes with its whole group.
      const members = groupMemberIds({ document: state.document, layerId })
      const next = members.every((id) => current.includes(id))
        ? current.filter((id) => !members.includes(id))
        : [...current.filter((id) => !members.includes(id)), ...members.filter((id) => id !== layerId), layerId]
      return {
        selectedLayerId: next.at(-1) ?? null,
        multiSelection: next.length > 1 ? next : [],
        activeLayerEdit: null,
      }
    })
  },
  selectLayers: ({ layerIds }) => {
    set((state) => {
      const ids = layerIds.filter((id) => placeableLayer({ document: state.document, layerId: id }))
      const last = ids.at(-1)
      const layer = last ? placeableLayer({ document: state.document, layerId: last }) : null
      return {
        selectedLayerId: last ?? null,
        multiSelection: ids.length > 1 ? ids : [],
        activeLayerEdit: null,
        paintPanel: layer?.panel ?? state.paintPanel,
      }
    })
  },
  placeLayers: ({ moves, session }) => {
    set((state) => {
      const commands = moves.flatMap((move): DesignCommand[] => {
        const layer = placeableLayer({ document: state.document, layerId: move.layerId })
        return layer && !isLockedLayer({ layer }) && (layer.x !== move.x || layer.y !== move.y)
          ? [{ type: 'updateLayer', layerId: move.layerId, patch: { x: move.x, y: move.y } }]
          : []
      })

      if (commands.length === 0) {
        return state
      }

      const before = historyMarker()
      const merge = session !== undefined && lastPlace !== null && lastPlace.session === session && lastPlace.marker === before
      const next = runCommand({ command: { type: 'batch', commands }, extra: { activeLayerEdit: null } })

      if (historyMarker() === before) {
        return next
      }

      if (merge) {
        dropNewestStep()
      }

      lastPlace = session === undefined ? null : { session, marker: historyMarker() }
      return merge ? syncFromStack({ extra: { activeLayerEdit: null } }) : next
    })
  },
  updateLayers: ({ layerIds, patch }) => {
    set((state) => {
      const commands = layerIds.flatMap((layerId): DesignCommand[] => {
        const layer = state.document.layers.find((entry) => entry.id === layerId)
        return layer && layerPatchChanges({ layer, patch }) && !editsLockedLayer({ document: state.document, command: { type: 'updateLayer', layerId, patch } })
          ? [{ type: 'updateLayer', layerId, patch }]
          : []
      })

      return commands.length === 0 ? state : runCommand({ command: { type: 'batch', commands } })
    })
  },
  removeLayers: ({ layerIds }) => {
    set((state) => {
      const commands = layerIds.flatMap((layerId): DesignCommand[] =>
        state.document.layers.some((entry) => entry.id === layerId && !isLockedLayer({ layer: entry }))
          ? [{ type: 'removeLayer', layerId }]
          : [],
      )

      if (commands.length === 0) {
        return state
      }

      const left = selectionIds(state).filter((id) => !commands.some((command) => command.type === 'removeLayer' && command.layerId === id))
      return runCommand({
        command: { type: 'batch', commands },
        extra: { selectedLayerId: left.at(-1) ?? null, multiSelection: left.length > 1 ? left : [], activeLayerEdit: null },
      })
    })
  },
  duplicateLayers: ({ layerIds }) => {
    set((state) => {
      // Each group copied whole gets its own new group.
      const newGroups = new Map<string, string>()
      const copies = layerIds.flatMap((layerId) => {
        const layer = placeableLayer({ document: state.document, layerId })

        if (!layer) {
          return []
        }

        const from = layer.kind === 'pattern' ? undefined : layer.group
        const whole = from !== undefined && groupMemberIds({ document: state.document, layerId }).every((id) => layerIds.includes(id))
        let group: string | undefined

        if (from && whole) {
          group = newGroups.get(from) ?? createObjectId({ prefix: 'group' })
          newGroups.set(from, group)
        }

        return [copyCommand({ layer: offsetCopy({ layer }), group })]
      })

      if (copies.length === 0) {
        return state
      }

      const ids = copies.map((copy) => copy.id)
      return runCommand({
        command: { type: 'batch', commands: copies.map((copy) => copy.command) },
        extra: { selectedLayerId: ids.at(-1)!, multiSelection: ids.length > 1 ? ids : [], activeLayerEdit: null },
      })
    })
  },
  applyStarter: ({ starterId }) => {
    set((state) => {
      const starter = STARTER_DESIGNS.find((entry) => entry.id === starterId)
      const panels = garmentPanels({ garmentId: state.garmentId }).map((panel) => panel.id)

      if (!starter || !starter.items.every((item) => panels.includes(item.panel))) {
        return state
      }

      const groups = new Map<number, string>()
      const groupOf = (number: number | undefined) => {
        if (number === undefined) {
          return {}
        }

        const id = groups.get(number) ?? createObjectId({ prefix: 'group' })
        groups.set(number, id)
        return { group: id }
      }
      const ink = textInkFor({ textColor: state.textColor, document: state.document })
      const added: { id: string; panel: string; command: DesignCommand }[] = starter.items.map((item) => {
        if (item.kind === 'text') {
          const id = createObjectId({ prefix: 'word' })
          return {
            id,
            panel: item.panel,
            command: {
              type: 'addText',
              layer: {
                id,
                kind: 'text',
                panel: item.panel,
                content: item.content,
                face: item.face,
                color: ink,
                x: item.x,
                y: item.y,
                scale: item.scale,
                rotation: 0,
                opacity: 1,
                visible: true,
                ...(item.curve ? { curve: item.curve } : {}),
                ...groupOf(item.group),
              },
            },
          }
        }

        const id = createObjectId({ prefix: 'mark' })
        return {
          id,
          panel: item.panel,
          command: {
            type: 'addGraphic',
            layer: {
              id,
              kind: 'graphic',
              panel: item.panel,
              src: `/graphics/${item.graphic}.svg`,
              x: item.x,
              y: item.y,
              scale: placementScale({
                panel: item.panel,
                scale: item.scale,
                aspect: 1,
                surface: panelSurface({ template: tee.stack.document.template, panel: item.panel }),
              }),
              rotation: 0,
              opacity: 1,
              visible: true,
              ...groupOf(item.group),
            },
          },
        }
      })
      const commands = teeActive()
        ? onPrintFace({ commands: added.map((entry) => entry.command), template: tee.stack.document.template })
        : added.map((entry) => entry.command)
      // What lands on the first side it uses is selected there.
      const firstPanel = added[0]!.panel
      const shown = added.filter((entry) => entry.panel === firstPanel).map((entry) => entry.id)

      return runCommand({
        command: { type: 'batch', commands },
        extra: {
          selectedLayerId: shown.at(-1) ?? null,
          multiSelection: shown.length > 1 ? shown : [],
          paintPanel: firstPanel,
          activeLayerEdit: null,
          // A layout is words and marks: the rail shows the text tools, not
          // the brush, and a press on bare cloth never inks (beta pass, 2 Dec).
          ...(state.designTool === 'draw' ? { designTool: 'text' as DesignTool, rotateView: false } : {}),
        },
      })
    })
  },
  groupLayers: ({ layerIds }) => {
    const state = get()
    const layers = layerIds.flatMap((id) => {
      const layer = placeableLayer({ document: state.document, layerId: id })
      return layer && layer.kind !== 'pattern' ? [layer] : []
    })

    // One side, two or more.
    if (layers.length < 2 || layers.some((layer) => layer.panel !== layers[0]!.panel)) {
      return
    }

    get().updateLayers({ layerIds: layers.map((layer) => layer.id), patch: { group: createObjectId({ prefix: 'group' }) } })
  },
  ungroupLayers: ({ layerIds }) => {
    get().updateLayers({ layerIds, patch: { group: null } })
  },
  startLayerEdit: ({ edit }) => {
    set((state) =>
      // A locked item has no handles to drag (W3).
      isLockedLayer({ layer: state.document.layers.find((entry) => entry.id === edit.layerId) })
        ? state
        : { selectedLayerId: edit.layerId, activeLayerEdit: edit },
    )
  },
  moveLayerEdit: ({ edit }) => {
    set((state) => {
      const layer = placeableLayer({ document: state.document, layerId: edit.layerId })

      // Only the edit in hand moves: an undo or redo mid-drag ended it, and
      // a locked item takes no drag (W3).
      if (!layer || state.activeLayerEdit?.layerId !== edit.layerId || isLockedLayer({ layer })) {
        return state
      }

      const panel = edit.panel && edit.panel !== layer.panel ? edit.panel : undefined
      return {
        activeLayerEdit: panel
          ? { ...edit, panel, surface: teeActive() ? renderPanelSurface({ panel, template: tee.stack.document.template }) : undefined }
          : {
              layerId: edit.layerId,
              x: edit.x,
              y: edit.y,
              scale: edit.scale,
              rotation: edit.rotation,
              // A stretch in hand (edge handle, or a free corner) stays with the edit.
              ...(edit.scaleY !== undefined ? { scaleY: edit.scaleY } : {}),
            },
      }
    })
  },
  moveLayerToPanel: ({ layerId, panel, x, y }) => {
    set((state) => {
      const layer = placeableLayer({ document: state.document, layerId })

      if (!layer) {
        return state
      }

      const next = runCommand({
        command: { type: 'moveLayerToPanel', layerId, panel, patch: { x: x ?? layer.x, y: y ?? layer.y } },
        extra: { paintPanel: panel },
      })
      // Refused (a full panel, a locked item), it stays where it was.
      return { ...next, selectedLayerId: layerId, activeLayerEdit: null }
    })
  },
  endLayerEdit: () => {
    set((state) => {
      if (!state.activeLayerEdit) {
        return state
      }

      const edit = state.activeLayerEdit
      const layer = state.document.layers.find(
        (entry) => entry.id === edit.layerId,
      )

      // Carried onto another panel: moved and placed there as one step.
      if (edit.panel && layer && 'panel' in layer && edit.panel !== layer.panel) {
        const next = runCommand({
          command: {
            type: 'moveLayerToPanel',
            layerId: edit.layerId,
            panel: edit.panel,
            patch: {
              x: edit.x,
              y: edit.y,
              scale: edit.scale,
              rotation: edit.rotation,
              ...(edit.scaleY !== undefined ? { scaleY: edit.scaleY } : {}),
            },
          },
        })

        return {
          ...next,
          selectedLayerId: edit.layerId,
          activeLayerEdit: null,
          paintPanel: next.document.layers.some((entry) => entry.id === edit.layerId && 'panel' in entry && entry.panel === edit.panel)
            ? edit.panel
            : state.paintPanel,
        }
      }

      if (
        layer &&
        (layer.kind === 'graphic' ||
          layer.kind === 'text' ||
          layer.kind === 'pattern') &&
        placeablePoseMatches({ layer, edit })
      ) {
        return {
          ...state,
          selectedLayerId: edit.layerId,
          activeLayerEdit: null,
        }
      }

      const next = runCommand({
        command: {
          type: 'updateLayer',
          layerId: edit.layerId,
          patch: {
            x: edit.x,
            y: edit.y,
            scale: edit.scale,
            rotation: edit.rotation,
            // A stretch (edge handle, or a free corner) in the same one step.
            ...(edit.scaleY !== undefined ? { scaleY: edit.scaleY } : {}),
          },
        },
      })

      return {
        ...next,
        selectedLayerId: edit.layerId,
        activeLayerEdit: null,
      }
    })
  },
  updateLayer: ({ layerId, patch }) => {
    set((state) => {
      const layer = state.document.layers.find((entry) => entry.id === layerId)

      if (!layer || !layerPatchChanges({ layer, patch })) {
        return state
      }

      // A name takes no emoji on any garment, as a word takes none (tester pass 3).
      const badName = patch.label === undefined ? null : layerNameMessage({ name: patch.label })

      if (badName) {
        return { limitNotice: badName }
      }

      return runCommand({
        command: { type: 'updateLayer', layerId, patch },
        extra: { selectedLayerId: layerId },
      })
    })
  },
  typeText: ({ layerId, content, session, panel, scale }) => {
    const state = get()
    const words = textLines(tidyTextContent(content)).join('\n')
    const before = historyMarker()
    const typing = lastTyped?.session === session && lastTyped.marker === before ? lastTyped : null
    const found = state.document.layers.find((entry): entry is TextLayer => entry.id === layerId && entry.kind === 'text')

    if (!words) {
      if (!found || isLockedLayer({ layer: found })) {
        return null
      }
    } else if (found && found.content === words) {
      // A letter refused before was taken out again.
      if (state.limitNotice) {
        set(syncFromStack())
      }

      return found.id
    }

    // Emptied and typed again: the same word, where it was.
    const base = found ?? (typing && typing.layer)
    let next: TextLayer
    let wanted: number

    if (base) {
      wanted = typing && base.scale === typing.fitted ? typing.wanted : base.scale
      const fitted = fittedWord({ layer: { ...base, content: words || base.content, scale: wanted } })
      // One already wider than that was made so by hand, and stays.
      const byHand = wanted === base.scale && fittedWord({ layer: base }).scale < base.scale * 0.999
      const size = words && !byHand ? fitted.scale : base.scale
      next = {
        ...base,
        content: words || base.content,
        x: words && !byHand ? fitted.x : base.x,
        scale: size,
        ...(base.scaleY === undefined ? {} : { scaleY: (base.scaleY * size) / base.scale }),
      }
    } else {
      wanted = scale ?? state.textScale
      next = typedWord({ state, content: words, panel: panel ?? state.paintPanel, scale: wanted })
    }

    const command: DesignCommand = !words
      ? { type: 'removeLayer', layerId: next.id }
      : found
        ? {
            type: 'updateLayer',
            layerId: next.id,
            patch: { content: next.content, ...(next.x === found.x ? {} : { x: next.x }), ...(next.scale === found.scale ? {} : { scale: next.scale, ...(next.scaleY === undefined ? {} : { scaleY: next.scaleY }) }) },
          }
        : { type: 'addText', layer: next }
    const extra = { selectedLayerId: words ? next.id : null, multiSelection: [], activeLayerEdit: null }
    const result = runCommand({ command, extra })

    // Refused (a letter the face can't draw, a full side): the notice says why.
    if (historyMarker() === before) {
      set(result)
      return null
    }

    if (typing?.stepped) {
      dropNewestStep()
    }

    // A new word taken back letter by letter leaves nothing to undo.
    const created = typing ? typing.created : !base
    const stepped = Boolean(words) || !created

    if (!stepped) {
      dropNewestStep()
    }

    lastTyped = { session, marker: historyMarker(), layer: next, wanted, fitted: next.scale, created, stepped }
    set(typing ? syncFromStack({ extra: { ...extra, paintPanel: next.panel } }) : { ...result, paintPanel: next.panel })
    return words ? next.id : null
  },
  repeatText: ({ layerId, sides, spacing, angle }) => {
    const state = get()
    const word = state.document.layers.find((entry): entry is TextLayer => entry.id === layerId && entry.kind === 'text')

    if (!word || !teeActive() || isLockedLayer({ layer: word })) {
      return null
    }

    const document = tee.stack.document
    const template = document.template
    const tall = ({ panel, scale, surface }: { panel: PanelId; scale: number; surface?: TextLayer['surface'] }) =>
      letterHeightCm({ layer: { ...word, panel, scale, scaleY: undefined, surface }, panelSize: panelPrintSize({ template, panel, panelAspect: surface?.panelAspect }) })
    const rotation = wrapAngle({ value: angle })
    const commands: DesignCommand[] = []
    const own: string[] = [word.id]
    let placed = 0
    let wanted = 0

    for (const canonical of sides === 'all' ? panelIdsOf({ document }) : [canonicalPanel({ renderPanel: word.panel, template })]) {
      const panel = renderPanel({ panel: canonical, template })
      const here = panel === word.panel
      const surface = here ? word.surface : renderPanelSurface({ panel, template })
      const ratio = here ? 1 : tall({ panel: word.panel, scale: 1, surface: word.surface }) / Math.max(0.001, tall({ panel, scale: 1, surface }))
      const resized: TextLayer = {
        ...word,
        panel,
        surface,
        rotation,
        scale: clampLayerScale(word.scale * ratio, { kind: 'text' }),
        ...(word.scaleY === undefined ? {} : { scaleY: clampLayerScale(word.scaleY * ratio, { kind: 'text' }) }),
        ...(here ? {} : { x: 0.5, y: 0.5 }),
      }
      // A narrow side (a sleeve) takes a long word smaller, rather than cut off.
      const fit = here ? 1 : fittedTextScale({ layer: resized }) / resized.scale

      if (fit < 1) {
        resized.scale *= fit

        if (resized.scaleY !== undefined) {
          resized.scaleY *= fit
        }
      }

      const spots = repeatSpots({ box: layerBox({ layer: resized }), aspect: panelTrueAspect({ layer: resized }), anchor: { x: resized.x, y: resized.y }, spacing, angle: rotation })
      // The word itself is one of them: it moves to the nearest place in the pattern.
      const room = Math.max(0, CANONICAL_LIMITS.layersPerPanel - document.panels[canonical].layers.length + (here ? 1 : 0))
      const kept = spots.slice(0, room)
      const group = kept.length > 1 ? createObjectId({ prefix: 'group' }) : null
      wanted += spots.length
      placed += kept.length

      for (const [index, spot] of kept.entries()) {
        if (here && index === 0) {
          commands.push({ type: 'updateLayer', layerId: word.id, patch: { ...spot, rotation, group } })
          continue
        }

        const { command, id } = copyCommand({ layer: { ...resized, ...spot }, ...(group ? { group } : {}) })
        commands.push(command)

        if (here) {
          own.push(id)
        }
      }
    }

    const before = historyMarker()
    const result = runCommand({
      command: { type: 'batch', commands },
      extra: { selectedLayerId: word.id, multiSelection: own.length > 1 ? own : [], activeLayerEdit: null },
    })
    set(result)
    return historyMarker() === before && placed > 1 ? null : { placed, wanted, sides }
  },
  setLayersVisible: ({ layerIds, visible }) => {
    set((state) => {
      const changing = state.document.layers
        .filter((layer) => layerIds.includes(layer.id) && layer.visible !== visible)
        .map((layer) => layer.id)

      return changing.length === 0 ? state : runCommand({ command: { type: 'setVisibility', layerIds: changing, visible } })
    })
  },
  setTextFace: ({ textFace }) => {
    set({ textFace })
  },
  setTextStyle: ({ patch }) => {
    set((state) => {
      const textStyle = { ...state.textStyle }
      applyTextStylePatch({ layer: textStyle, patch })
      return { textStyle }
    })
  },
  setTextScale: ({ textScale }) => {
    set({ textScale })
  },
  setTextColor: ({ textColor }) => {
    set({ textColor })
  },
  setTypeDraft: ({ typeDraft }) => {
    set({ typeDraft })
  },
  removeLayer: ({ layerId }) => {
    set((state) =>
      runCommand({
        command: { type: 'removeLayer', layerId },
        extra: {
          selectedLayerId:
            state.selectedLayerId === layerId ? null : state.selectedLayerId,
          activeLayerEdit: null,
        },
      }),
    )
  },
  nudgeLayer: ({ layerId, dx, dy, now = Date.now() }) => {
    set((state) =>
      keyStep({
        state,
        layerId,
        kind: 'nudge',
        now,
        // Rounded so repeated steps land on the same number a typed value
        // does (#156): 0.38 + 7 × 0.01 is 0.45, not 0.45000000000000007.
        patchFor: (layer) => ({
          x: roundPlacement({ value: Math.min(1, Math.max(0, layer.x + dx)) }),
          y: roundPlacement({ value: Math.min(1, Math.max(0, layer.y + dy)) }),
        }),
      }),
    )
  },
  resizeLayer: ({ layerId, delta, now = Date.now() }) => {
    set((state) =>
      keyStep({
        state,
        layerId,
        kind: 'resize',
        now,
        // Within the same range as every other way of resizing, and a
        // stretched item keeps its proportions as a corner drag does.
        patchFor: (layer) => {
          const scale = roundPlacement({ value: clampLayerScale(layer.scale + delta, { kind: layer.kind }) })
          const scaleY = layer.kind === 'pattern' ? undefined : layer.scaleY

          return scaleY === undefined
            ? { scale }
            : { scale, scaleY: roundPlacement({ value: clampLayerScale((scaleY * scale) / layer.scale, { kind: layer.kind }) }) }
        },
      }),
    )
  },
  moveLayer: ({ layerId, direction }) => {
    const placement = layerPlacement({ layerId })

    if (!placement) {
      return
    }

    const toIndex =
      direction === 'front'
        ? placement.count - 1
        : direction === 'back'
          ? 0
          : placement.index + (direction === 'up' ? 1 : -1)
    get().moveLayerTo({ layerId, toIndex })
  },
  moveLayerTo: ({ layerId, toIndex }) => {
    set((state) => {
      const placement = layerPlacement({ layerId })

      if (
        !placement ||
        toIndex === placement.index ||
        toIndex < 0 ||
        toIndex >= placement.count ||
        isLockedLayer({ layer: state.document.layers.find((entry) => entry.id === layerId) })
      ) {
        return state
      }

      const step = runTeeCommand({
        engine: tee,
        command: { type: 'moveLayer', layerId, toIndex },
      })

      if (!step.changed) {
        return step.refusal ? { limitNotice: step.refusal } : state
      }

      tee = step.engine
      return syncFromStack()
    })
  },
  setNeck: ({ neck }) => {
    set(() =>
      runCommand({
        command: { type: 'setStructural', structural: { neck } },
      }),
    )
  },
  previewShape: ({ shape }) => {
    const spec = editableShapeSpec()
    set({ shapePreview: shape && spec ? clampShape({ shape, spec }) : null })
  },
  setShape: ({ shape }) => {
    set((state) => {
      const spec = editableShapeSpec()

      if (!spec) {
        return { shapePreview: null }
      }

      const clamped = clampShape({ shape: { ...(state.document.shape ?? {}), ...shape }, spec })
      const patch = Object.fromEntries(Object.keys(shape).map((field) => [field, clamped[field as keyof GarmentShape]]))
      const step = runTeeCommand({ engine: tee, command: { type: 'setShape', shape: patch } })
      tee = step.engine
      return syncFromStack({ extra: { shapePreview: null, ...(step.refusal ? { limitNotice: step.refusal } : {}) } })
    })
  },
  enablePattern: async () => {
    // A pattern that would swap the garment for a different one isn't offered.
    if (!teeActive() || tee.stack.document.pattern || patternFit({ template: tee.stack.document.template }) === 'differs') {
      return false
    }

    const { startPattern } = await import('./pattern/start-pattern')
    const pattern = startPattern({ document: tee.stack.document })
    return pattern ? get().setPattern({ pattern }) : false
  },
  setPattern: ({ pattern }) => {
    if (!teeActive()) {
      return false
    }

    const step = runTeeCommand({ engine: tee, command: { type: 'setPattern', pattern } })
    tee = step.engine
    set(syncFromStack({ extra: { shapePreview: null, ...(step.refusal ? { limitNotice: step.refusal } : {}) } }))
    return step.changed && !step.refusal && !step.issues
  },
  disablePattern: () => {
    if (!teeActive() || !tee.stack.document.pattern) {
      return
    }

    const step = runTeeCommand({ engine: tee, command: { type: 'setPattern', pattern: null } })
    tee = step.engine
    set(syncFromStack())
  },
  setStructural: ({ structural }) => {
    set(() =>
      runCommand({
        command: { type: 'setStructural', structural },
      }),
    )
  },
  addPattern: ({ patternId, panel, x, y }) => {
    set((state) => {
      const layerId = createObjectId({ prefix: 'print' })

      return runCommand({
        command: {
          type: 'addPattern',
          layer: {
            id: layerId,
            kind: 'pattern',
            patternId,
            panel: panel ?? state.paintPanel,
            color: state.paintColor,
            x: x ?? 0.5,
            y: y ?? 0.48,
            scale: 0.46,
            rotation: 0,
            opacity: 1,
            visible: true,
          },
        },
        extra: { selectedLayerId: layerId },
      })
    })
  },
  hydrateDocument: ({ document, garmentId }) => {
    const resolved = resolveGarmentId({
      garmentId: garmentId ?? document.garmentId,
    })
    const loaded = loadEngine({ document, garmentId: resolved })
    set({
      ...syncFromStack(),
      ...loaded,
      cloud: null,
      activeStroke: null,
      activeLayerEdit: null,
      selectedLayerId: null,
      undoCount: 0,
      redoCount: 0,
    })
  },
  hydrateCanonical: ({ document: saved, assetSources = {} }) => {
    const resolved = resolveTemplate(saved.template)

    if (!resolved.ok || !isCanonicalGarment({ garmentId: resolved.manifest.garmentId as GarmentId })) {
      return false
    }

    // As a cloud design opens (`loadCanonical`), not through the v1 import:
    // that pinned the tee to its first, code-built template and kept only
    // the cloth colour of any other garment (tech audit, 10 Dec, P0-1/2).
    const document = fitDocumentToPrintFaces({ document: saved })
    canonicalShelves.clear()
    activeGarment = resolved.manifest.garmentId as GarmentId
    tee = { stack: replaceDocument({ stack: tee.stack, document }), assetSources: { ...assetSources } }
    set({
      ...syncFromStack(),
      cloud: null,
      importNotes: [],
      recentImport: null,
      activeStroke: null,
      activeLayerEdit: null,
      selectedLayerId: null,
    })
    return true
  },
  loadCanonical: ({ document: saved, cloud, undoable = false }) => {
    // A wide print saved before print faces opens on the front of the shirt;
    // the first edit saves it so (`print-face.ts`).
    const document = fitDocumentToPrintFaces({ document: saved })
    const resolved = resolveTemplate(document.template)
    const garment = (resolved.ok ? resolved.manifest.garmentId : 'tee') as GarmentId
    // A restore on the same garment is one more undo step: Undo brings back
    // what was there before it, and autosave keeps that as a new version.
    const pushed =
      undoable && teeActive() && garment === activeGarment ? replaceDocumentUndoable({ stack: tee.stack, document }) : null

    // Another design than the one open: it starts with no tool of the last
    // one's (client photo 3, 11 Dec: a new design opened on Text because the
    // previous one was left there). A restore of the same design keeps it.
    // Opened through `beginCloudOpen`, the fresh start was made as it began.
    const another = get().cloud?.designId !== cloud.designId && get().openingDesignId !== cloud.designId
    canonicalShelves.clear()
    activeGarment = garment
    tee = pushed?.ok
      ? { ...tee, stack: pushed.stack }
      : { stack: replaceDocument({ stack: tee.stack, document }), assetSources: {} }
    set({
      ...syncFromStack(),
      cloud,
      cloudLoad: get().cloudLoad + 1,
      openingDesignId: null,
      title: cloud.title,
      ...(another ? { designTool: 'draw' as DesignTool, paintTool: 'brush' as StrokeTool, rotateView: false } : {}),
      importNotes: [],
      // The last import's swatch belongs to the design it was made on.
      recentImport: null,
      activeStroke: null,
      activeLayerEdit: null,
      selectedLayerId: null,
    })
  },
  beginCloudOpen: ({ designId }) => {
    const { cloud, openingDesignId } = get()

    if (cloud?.designId === designId || openingDesignId === designId) {
      return
    }

    set({ openingDesignId: designId, designTool: 'draw', paintTool: 'brush', rotateView: false })
  },
  attachCloud: ({ cloud }) => {
    set((state) => ({ cloud, cloudLoad: state.cloudLoad + 1, openingDesignId: null, title: cloud.title }))
  },
  setCloudHead: ({ headSeq }) => {
    // Once a save lands the head is the saved revision: a draft's `savedRevision` has done its job.
    set((state) => (state.cloud ? { cloud: { ...state.cloud, headSeq, savedRevision: undefined } } : state))
  },
  setCloudSavedAt: ({ savedAt }) => {
    set((state) => (state.cloud ? { cloud: { ...state.cloud, savedAt } } : state))
  },
  setCloudDescription: ({ description }) => {
    set((state) => (state.cloud ? { cloud: { ...state.cloud, description } } : state))
  },

  setCloudTitle: ({ title }) => {
    set((state) => (state.cloud ? { cloud: { ...state.cloud, title } } : state))
  },
  upgradeTemplate: () => {
    if (!teeActive()) {
      return false
    }

    const result = upgradeToCurrentTemplate({ document: tee.stack.document })

    if (!result.ok || !result.changed) {
      return false
    }

    const pushed = replaceDocumentUndoable({ stack: tee.stack, document: result.document })

    if (!pushed.ok) {
      return false
    }

    tee = { ...tee, stack: pushed.stack }
    set({
      ...syncFromStack(),
      activeStroke: null,
      activeLayerEdit: null,
      selectedLayerId: null,
    })
    return true
  },
  recoverCanonical: ({ document }) => {
    if (!get().cloud || !teeActive()) {
      return
    }

    tee = { ...tee, stack: replaceDocument({ stack: tee.stack, document }) }
    set({
      ...syncFromStack(),
      activeStroke: null,
      activeLayerEdit: null,
      selectedLayerId: null,
    })
  },
  addUploadedImage: ({ assetId, aspect, src, panel, x, y }) => {
    if (!teeActive()) {
      return
    }

    const layerId = createObjectId({ prefix: 'mark' })
    const target = panel ?? get().paintPanel
    const template = tee.stack.document.template
    const kept = Math.min(CANONICAL_LIMITS.maxImageAspect, Math.max(1 / CANONICAL_LIMITS.maxImageAspect, aspect))
    const sized = placementScale({ panel: target, scale: 0.28, aspect, surface: panelSurface({ template, panel: target }) })
    // Placed for you, it goes where a word would (`placedForYou`), measured as drawn.
    const placed =
      x === undefined
        ? placedForYou({ layer: { id: layerId, kind: 'graphic', panel: target, src, x: 0.5, y: y ?? 0.48, scale: sized, aspect: kept, rotation: 0, opacity: 1, visible: true } })
        : null
    const mirrored = rendersMirrored({ template, panel: canonicalPanel({ renderPanel: target, template }) })
    const step = runTeeCommand({
      engine: { ...tee, assetSources: { ...tee.assetSources, [assetId]: src } },
      command: {
        type: 'addLayer',
        panel: canonicalPanel({ renderPanel: target, template }),
        layer: {
          id: layerId,
          kind: 'image',
          visible: true,
          opacity: 1,
          // Placed for you, its render x is turned to the canonical side (the back is drawn mirrored).
          x: placed ? (mirrored ? 1 - placed.x : placed.x) : (x ?? 0.5),
          y: placed?.y ?? y ?? 0.48,
          scale: placed?.scale ?? sized,
          rotation: 0,
          assetId,
          aspect: kept,
        },
      },
    })

    if (step.refusal) {
      set({ limitNotice: step.refusal })
      return
    }

    if (!step.changed) {
      return
    }

    tee = step.engine
    set(syncFromStack({ extra: { selectedLayerId: layerId } }))
  },
  replaceUploadedImage: ({ layerId, assetId, src }) => {
    if (!uploadedAssetOf({ layerId })) {
      return false
    }

    const step = runTeeCommand({
      engine: { ...tee, assetSources: { ...tee.assetSources, [assetId]: src } },
      command: { type: 'updateLayer', layerId, patch: { assetId } },
    })

    if (step.refusal) {
      set({ limitNotice: step.refusal })
      return false
    }

    if (!step.changed) {
      return false
    }

    tee = step.engine
    set(syncFromStack({ extra: { selectedLayerId: layerId } }))
    return true
  },
  registerAssetSources: ({ sources }) => {
    tee = { ...tee, assetSources: { ...tee.assetSources, ...sources } }

    if (teeActive()) {
      set(syncFromStack())
    }
  },
  rememberMorning: ({ title }) => {
    const { snapshots } = rememberSnapshot({
      title,
      document: get().document,
      kind: 'morning',
      existing: get().snapshots,
    })
    set({ snapshots })
  },
  rememberEnteredLook: ({ title, document, still, lookId }) => {
    const { snapshots } = rememberSnapshot({
      title,
      document,
      kind: 'entered',
      still,
      lookId,
      existing: get().snapshots,
    })
    set({ snapshots })
  },
  restoreMorning: ({ snapshot }) => {
    const loaded = loadEngine({
      document: snapshot.document,
      garmentId: resolveGarmentId({ garmentId: snapshot.document.garmentId }),
    })
    set(
      syncFromStack({
        extra: {
          ...loaded,
          cloud: null,
          activeStroke: null,
          activeLayerEdit: null,
          selectedLayerId: null,
        },
      }),
    )
  },
}))

// The app shell reaches the store through editor-store-handle.ts, so it
// stays out of every page's first download.
registerEditorStore(useEditorStore)

/** The items selected now (see `selectionIds`), for a component to follow. */
export function useSelectionIds() {
  return useEditorStore(useShallow((state) => selectionIds(state)))
}
