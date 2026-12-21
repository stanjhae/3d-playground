import { GRADIENT_DIRECTION_LABELS } from './base-gradient.ts'
import { MOTIF_LABELS } from './base-motifs'
import {
  panelIdsOf,
  shapeOf,
  type CanonicalDocument,
  type CanonicalLayer,
  type CanonicalPanelId,
  type Color,
  type GarmentBase,
} from './canonical-document.ts'
import { serializeCanonicalValue } from './canonical-hash.ts'
import { getFabricById } from './fabrics.ts'
import { shapeSpecFor, shapeValueLabel, type GarmentShape, type ShapeField } from './garment-shape-params.ts'
import { garmentPanels, getGarment, type StructuralFieldId } from './garments.ts'
import { garmentOfTemplate } from './template-manifest.ts'
import { BAND_KINDS, BAND_NAMES, FITTING_KINDS, collarName } from './trims/garment-trims.ts'
import type { FlpResult } from './flp-api/client.ts'
import {
  type VersionPage,
  type VersionResponse,
  type VersionSummary,
  checkpointLabelIssues,
} from './flp-api/contract.ts'
import type { SaveController } from './save-controller.ts'

/**
 * Cloud history panel logic (S07 #176, S08 #177), kept pure or with
 * injected I/O so pagination, labels and the restore order are testable.
 */

export type HistoryList = {
  versions: VersionSummary[]
  nextBefore: number | null
  headSeq: number | null
  publishedSeq: number | null
}

export const EMPTY_HISTORY: HistoryList = {
  versions: [],
  nextBefore: null,
  headSeq: null,
  publishedSeq: null,
}

/**
 * Adds a page. A first page (`append: false`) replaces the list; an older
 * page appends. Either way the list stays newest-first with one row per
 * seq, so a version saved between pages never shows twice.
 */
export function mergeHistoryPage({
  list,
  page,
  append,
}: {
  list: HistoryList
  page: VersionPage
  append: boolean
}): HistoryList {
  const bySeq = new Map<number, VersionSummary>()

  for (const version of [...(append ? list.versions : []), ...page.versions]) {
    bySeq.set(version.seq, version)
  }

  return {
    versions: [...bySeq.values()].sort((a, b) => b.seq - a.seq),
    nextBefore: page.nextBefore,
    headSeq: page.headSeq,
    publishedSeq: page.publishedSeq,
  }
}

const KIND_LABELS: Record<VersionSummary['kind'], string> = {
  autosave: 'Autosave',
  checkpoint: 'Checkpoint',
  restore: 'Restore',
  import: 'Import',
}

export type VersionRow = {
  seq: number
  /** The version's name; null for an unnamed one, which shows only as vN. */
  title: string | null
  kind: string
  when: string
  badges: string[]
  /** Restoring the current head would only copy it. */
  canRestore: boolean
}

/** How long ago `createdAt` was, coarse enough to stay readable. */
export function formatVersionTime({
  createdAt,
  now = Date.now(),
}: {
  createdAt: string
  now?: number
}) {
  const at = Date.parse(createdAt)

  if (Number.isNaN(at)) {
    return ''
  }

  const minutes = Math.floor((now - at) / 60_000)

  if (minutes < 1) {
    return 'Just now'
  }

  if (minutes < 60) {
    return `${minutes} min ago`
  }

  if (minutes < 24 * 60) {
    return `${Math.floor(minutes / 60)} h ago`
  }

  const days = Math.floor(minutes / (24 * 60))

  if (days < 7) {
    return days === 1 ? 'Yesterday' : `${days} days ago`
  }

  return new Date(at).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: new Date(at).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric',
  })
}

export function versionRow({
  version,
  headSeq,
  publishedSeq,
  now,
}: {
  version: VersionSummary
  headSeq: number | null
  publishedSeq: number | null
  now?: number
}): VersionRow {
  const badges: string[] = []

  if (version.seq === headSeq) {
    badges.push('Current')
  }

  if (version.seq === publishedSeq) {
    badges.push('Published')
  }

  if (version.restoredFromSeq !== null) {
    badges.push(`From v${version.restoredFromSeq}`)
  }

  return {
    seq: version.seq,
    title: version.label ?? null,
    kind: KIND_LABELS[version.kind],
    when: formatVersionTime({ createdAt: version.createdAt, now }),
    badges,
    canRestore: version.seq !== headSeq,
  }
}

/** Trims a checkpoint name and checks it as the server will. */
export function checkCheckpointName({ name }: { name: string }) {
  const label = name.replace(/\s+/g, ' ').trim()
  const issue = checkpointLabelIssues({ value: label })[0]
  return issue ? { ok: false as const, message: issue.message } : { ok: true as const, label }
}

/**
 * A name for a saved version ("Before the big print"): trimmed and checked
 * as the server will. Left empty, it takes the name off (null).
 */
export function checkVersionName({ name }: { name: string }) {
  const label = name.replace(/\s+/g, ' ').trim()

  if (!label) {
    return { ok: true as const, label: null }
  }

  const issue = checkpointLabelIssues({ value: label })[0]
  return issue ? { ok: false as const, message: issue.message } : { ok: true as const, label }
}

/** The history list with one version's name changed, as the server answered. */
export function renameInHistory({ list, seq, label }: { list: HistoryList; seq: number; label: string | null }): HistoryList {
  return { ...list, versions: list.versions.map((version) => (version.seq === seq ? { ...version, label } : version)) }
}

export type VersionPreview = {
  base: { label: string; colors: Color[] }
  panels: Array<{
    panel: CanonicalPanelId
    layers: Array<{ kind: CanonicalLayer['kind']; label: string; hidden: boolean }>
  }>
  layerCount: number
}

/**
 * A read-only description of a version's content. It never reaches the
 * editor store, so previewing cannot change the draft or its revision.
 */
export function previewVersion({ document }: { document: CanonicalDocument }): VersionPreview {
  const base =
    document.base.kind === 'solid'
      ? { label: 'Solid', colors: [document.base.color] }
      : {
          label:
            document.base.kind === 'motif'
              ? MOTIF_LABELS[document.base.motif]
              : document.base.kind === 'gradient'
                ? `Gradient, ${GRADIENT_DIRECTION_LABELS[document.base.direction].toLowerCase()}`
                : document.base.kind === 'blend'
                  ? `Colour blend, ${document.base.points.length} points`
                  : document.base.kind === 'stripes'
                    ? 'Stripes'
                    : 'Check',
          colors: baseColors({ base: document.base }),
        }
  const panels = panelIdsOf({ document: document }).map((panel) => ({
    panel,
    layers: [...document.panels[panel].layers].reverse().map((layer) => ({
      kind: layer.kind,
      hidden: !layer.visible,
      label:
        layer.name ??
        (layer.kind === 'text'
          ? `“${layer.content}”`
          : layer.kind === 'image'
            ? 'Graphic'
            : layer.kind === 'fill'
              ? 'Fill'
              : `Paint · ${layer.strokes.length} stroke${layer.strokes.length === 1 ? '' : 's'}`),
    })),
  }))

  return { base, panels, layerCount: panels.reduce((sum, panel) => sum + panel.layers.length, 0) }
}

/**
 * What a comparison lists, under four headings: the base and its colours,
 * the layers on each side, the garment's shape sliders, and its fabric and
 * structure (garment, neck, hem, sleeves, trims, pattern mode).
 */
export type VersionChangeGroup = 'base' | 'layers' | 'shape' | 'structure'

export type VersionChange = {
  group: VersionChangeGroup
  /** Plain English, ready to list: "Front: added text “Hello”". */
  label: string
  /** Colours on each side, for swatches beside a colour change. */
  colors?: { from: Color[]; to: Color[] }
}

export type VersionComparison = {
  changes: VersionChange[]
  /** Nothing a designer would see differs. */
  same: boolean
}

export const VERSION_CHANGE_GROUP_LABELS: Record<VersionChangeGroup, string> = {
  base: 'Base & colour',
  layers: 'Layers',
  shape: 'Shape',
  structure: 'Fabric & structure',
}

const LAYER_KIND_WORDS: Record<CanonicalLayer['kind'], string> = {
  text: 'text',
  image: 'graphic',
  fill: 'fill',
  paint: 'paint',
}

/** "text “Hello”", "graphic “Crest”", "paint": a layer as a change names it. */
function layerWords({ layer }: { layer: CanonicalLayer }) {
  const name = layer.kind === 'text' ? (layer.name ?? layer.content) : layer.name
  return name ? `${LAYER_KIND_WORDS[layer.kind]} “${name}”` : LAYER_KIND_WORDS[layer.kind]
}

/**
 * A layer's content apart from whether it shows, for "changed" against
 * "hid", in its stored form: a saved version comes back with its keys in
 * the database's order and the draft holds unrounded numbers, and neither
 * is a change.
 */
function layerBody({ layer }: { layer: CanonicalLayer }) {
  return serializeCanonicalValue({ value: { ...layer, visible: true } })
}

function sameJson(a: unknown, b: unknown) {
  return serializeCanonicalValue({ value: a ?? null }) === serializeCanonicalValue({ value: b ?? null })
}

function garmentOf({ document }: { document: CanonicalDocument }) {
  return getGarment({ garmentId: garmentOfTemplate(document.template) })
}

function panelLabelFor({ panel, documents }: { panel: CanonicalPanelId; documents: CanonicalDocument[] }) {
  for (const document of documents) {
    const label = garmentPanels({ garmentId: garmentOf({ document }).id }).find((entry) => entry.id === panel)?.label

    if (label) {
      return label
    }
  }

  return panel.charAt(0).toUpperCase() + panel.slice(1)
}

function baseColors({ base }: { base: GarmentBase }): Color[] {
  return base.kind === 'solid' ? [base.color] : base.kind === 'blend' ? base.points.map((point) => point.color) : [...base.colors]
}

function degrees(radians: number | undefined) {
  return `${Math.round(((radians ?? 0) * 180) / Math.PI)}°`
}

function compareBase({ older, newer }: { older: CanonicalDocument; newer: CanonicalDocument }): VersionChange[] {
  const changes: VersionChange[] = []
  const from = previewVersion({ document: older }).base
  const to = previewVersion({ document: newer }).base

  if (from.label !== to.label) {
    changes.push({ group: 'base', label: `Base: ${from.label} → ${to.label}` })
  }

  const fromColors = baseColors({ base: older.base })
  const toColors = baseColors({ base: newer.base })

  if (!sameJson(fromColors, toColors)) {
    changes.push({
      group: 'base',
      label: `Base colour${toColors.length === 1 && fromColors.length === 1 ? '' : 's'}: ${fromColors.join(', ')} → ${toColors.join(', ')}`,
      colors: { from: fromColors, to: toColors },
    })
  }

  if (older.base.kind === 'gradient' && newer.base.kind === 'gradient') {
    if (older.base.direction !== newer.base.direction) {
      changes.push({ group: 'base', label: `Gradient ${GRADIENT_DIRECTION_LABELS[older.base.direction].toLowerCase()} → ${GRADIENT_DIRECTION_LABELS[newer.base.direction].toLowerCase()}` })
    }

    if (older.base.midpoint !== newer.base.midpoint) {
      changes.push({ group: 'base', label: `Gradient blend ${Math.round(older.base.midpoint * 100)}% → ${Math.round(newer.base.midpoint * 100)}%` })
    }
  } else if (older.base.kind === 'blend' && newer.base.kind === 'blend') {
    const where = (base: typeof older.base) => JSON.stringify(base.kind === 'blend' ? base.points.map(({ panel, x, y }) => [panel, x, y]) : null)

    if (where(older.base) !== where(newer.base)) {
      changes.push({ group: 'base', label: 'Colour blend points moved' })
    }
  } else if (
    (older.base.kind === 'stripes' || older.base.kind === 'check' || older.base.kind === 'motif') &&
    (newer.base.kind === 'stripes' || newer.base.kind === 'check' || newer.base.kind === 'motif') &&
    older.base.kind === newer.base.kind
  ) {
    if (older.base.period !== newer.base.period) {
      changes.push({
        group: 'base',
        label: `Pattern size ${Math.round(older.base.period * 100)}% → ${Math.round(newer.base.period * 100)}%`,
      })
    }

    if ((older.base.angle ?? 0) !== (newer.base.angle ?? 0)) {
      changes.push({ group: 'base', label: `Pattern angle ${degrees(older.base.angle)} → ${degrees(newer.base.angle)}` })
    }
  }

  const fromWays = older.colourways ?? []
  const toWays = newer.colourways ?? []

  if (fromWays.length !== toWays.length) {
    const count = (ways: unknown[]) => (ways.length === 0 ? 'none' : String(ways.length))
    changes.push({ group: 'base', label: `Colourways: ${count(fromWays)} → ${count(toWays)}` })
  } else if (!sameJson(fromWays, toWays)) {
    changes.push({ group: 'base', label: 'Colourways changed' })
  }

  return changes
}

function compareLayers({ older, newer }: { older: CanonicalDocument; newer: CanonicalDocument }): VersionChange[] {
  const changes: VersionChange[] = []
  const panels = [...new Set([...panelIdsOf({ document: newer }), ...panelIdsOf({ document: older })])]

  for (const panel of panels) {
    const label = panelLabelFor({ panel, documents: [newer, older] })
    const before = older.panels[panel]?.layers ?? []
    const after = newer.panels[panel]?.layers ?? []
    const beforeById = new Map(before.map((layer) => [layer.id, layer]))
    const afterIds = new Set(after.map((layer) => layer.id))
    const say = (text: string) => changes.push({ group: 'layers', label: `${label}: ${text}` })

    // Top of the stack first, as the layer list reads.
    for (const layer of [...after].reverse()) {
      const was = beforeById.get(layer.id)

      if (!was) {
        say(`added ${layerWords({ layer })}${layer.visible ? '' : ' (hidden)'}`)
        continue
      }

      if (layerBody({ layer: was }) !== layerBody({ layer })) {
        say(
          was.kind === 'text' && layer.kind === 'text' && was.content !== layer.content && !layer.name
            ? `edited text “${was.content}” → “${layer.content}”`
            : `changed ${layerWords({ layer })}`,
        )
      }

      if (was.visible !== layer.visible) {
        say(`${layer.visible ? 'showed' : 'hid'} ${layerWords({ layer })}`)
      }
    }

    for (const layer of [...before].reverse()) {
      if (!afterIds.has(layer.id)) {
        say(`removed ${layerWords({ layer })}`)
      }
    }

    const kept = (layers: CanonicalLayer[], others: Set<string>) =>
      layers.filter((layer) => others.has(layer.id)).map((layer) => layer.id)
    const beforeIds = new Set(before.map((layer) => layer.id))

    if (!sameJson(kept(before, afterIds), kept(after, beforeIds))) {
      say('reordered layers')
    }
  }

  return changes
}

function shapeLabel({ field, documents }: { field: ShapeField; documents: CanonicalDocument[] }) {
  for (const document of documents) {
    const control = shapeSpecFor({ template: document.template })?.controls.find((entry) => entry.field === field)

    if (control) {
      return control.label
    }
  }

  const words = field.replace(/([A-Z])/g, ' $1').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

function compareShape({ older, newer }: { older: CanonicalDocument; newer: CanonicalDocument }): VersionChange[] {
  // Pattern mode folds the shape into its pieces; its changes are listed as structure.
  const from: GarmentShape = older.pattern ? {} : shapeOf({ document: older })
  const to: GarmentShape = newer.pattern ? {} : shapeOf({ document: newer })
  const fields = [...new Set([...Object.keys(to), ...Object.keys(from)])] as ShapeField[]

  return fields.flatMap((field) => {
    const a = from[field] ?? 0
    const b = to[field] ?? 0

    if (a === b) {
      return []
    }

    return [
      {
        group: 'shape' as const,
        label: `${shapeLabel({ field, documents: [newer, older] })} ${shapeValueLabel({ field, value: a })} → ${shapeValueLabel({ field, value: b })}`,
      },
    ]
  })
}

/**
 * The garment's neck, hem and sleeve as its pinned template names them
 * (`tee-crew-short`: a crew neck and short sleeves), for a garment that has
 * those choices (`garments.ts`). A field the template doesn't name is left out.
 */
function structureOf({ document }: { document: CanonicalDocument }) {
  const garment = garmentOf({ document })
  const words = document.template.id.split('-')
  const chosen = new Map<StructuralFieldId, { label: string; option: string }>()
  const taken = new Set<string>()

  for (const field of garment.structural ?? []) {
    const option = field.options.find((entry) => words.includes(entry.id) && !taken.has(entry.id))

    if (option) {
      // "long" is both a hem and a sleeve: one template word answers one field.
      taken.add(option.id)
      chosen.set(field.id, { label: field.label, option: option.label })
    }
  }

  return chosen
}

function fabricName(id: string | undefined) {
  return id ? (getFabricById({ id })?.name ?? id) : 'Default'
}

function compareTrimList<T extends { id: string; panel: string }>({
  before,
  after,
  noun,
  documents,
}: {
  before: T[] | undefined
  after: T[] | undefined
  noun: string
  documents: CanonicalDocument[]
}): VersionChange[] {
  const changes: VersionChange[] = []
  const was = new Map((before ?? []).map((entry) => [entry.id, entry]))
  const now = new Set((after ?? []).map((entry) => entry.id))
  const where = (entry: T) => panelLabelFor({ panel: entry.panel, documents })

  for (const entry of after ?? []) {
    const old = was.get(entry.id)

    if (!old) {
      changes.push({ group: 'structure', label: `Added ${noun} on ${where(entry)}` })
    } else if (!sameJson(old, entry)) {
      changes.push({ group: 'structure', label: `Changed ${noun} on ${where(entry)}` })
    }
  }

  for (const entry of before ?? []) {
    if (!now.has(entry.id)) {
      changes.push({ group: 'structure', label: `Removed ${noun} from ${where(entry)}` })
    }
  }

  return changes
}

function compareStructure({ older, newer }: { older: CanonicalDocument; newer: CanonicalDocument }): VersionChange[] {
  const changes: VersionChange[] = []
  const documents = [newer, older]
  const fromGarment = garmentOf({ document: older })
  const toGarment = garmentOf({ document: newer })

  if (fromGarment.id !== toGarment.id) {
    changes.push({ group: 'structure', label: `Garment: ${fromGarment.label} → ${toGarment.label}` })
  } else {
    const from = structureOf({ document: older })
    const to = structureOf({ document: newer })

    for (const [field, after] of to) {
      const before = from.get(field)

      if (before && before.option !== after.option) {
        changes.push({ group: 'structure', label: `${after.label}: ${before.option} → ${after.option}` })
      }
    }
  }

  if (older.base.fabric !== newer.base.fabric) {
    changes.push({
      group: 'structure',
      label: `Fabric: ${fabricName(older.base.fabric)} → ${fabricName(newer.base.fabric)}`,
    })
  }

  if (!older.pattern !== !newer.pattern) {
    changes.push({ group: 'structure', label: newer.pattern ? 'Pattern mode turned on' : 'Pattern mode turned off' })
  } else if (older.pattern && newer.pattern && !sameJson(older.pattern, newer.pattern)) {
    changes.push({ group: 'structure', label: 'Pattern pieces changed' })
  }

  const fromCollar = older.trims?.collar
  const toCollar = newer.trims?.collar

  if (!fromCollar && toCollar) {
    changes.push({ group: 'structure', label: `Added ${collarName(toCollar.style).toLowerCase()}` })
  } else if (fromCollar && !toCollar) {
    changes.push({ group: 'structure', label: `Removed ${collarName(fromCollar.style).toLowerCase()}` })
  } else if (fromCollar && toCollar && fromCollar.style !== toCollar.style) {
    changes.push({ group: 'structure', label: `Collar: ${collarName(fromCollar.style)} → ${collarName(toCollar.style)}` })
  } else if (fromCollar && toCollar && !sameJson(fromCollar, toCollar)) {
    changes.push({ group: 'structure', label: `Changed ${collarName(toCollar.style).toLowerCase()}` })
  }

  for (const kind of BAND_KINDS) {
    const before = older.trims?.[kind]
    const after = newer.trims?.[kind]
    const name = BAND_NAMES[kind].toLowerCase()

    if (!before && after) changes.push({ group: 'structure', label: `Added ${name}` })
    else if (before && !after) changes.push({ group: 'structure', label: `Removed ${name}` })
    else if (before && after && !sameJson(before, after)) changes.push({ group: 'structure', label: `Changed ${name}` })
  }

  // Patches, rivets and snaps are counted apart from pockets and buttons, as they're named.
  const pocketsOf = (trims: CanonicalDocument['trims'], style: 'patch' | undefined) => trims?.pockets?.filter((entry) => (entry.style === 'patch') === (style === 'patch'))
  const buttonsOf = (trims: CanonicalDocument['trims'], style: 'rivet' | 'snap' | undefined) => trims?.buttons?.filter((entry) => entry.style === style)

  changes.push(
    ...compareTrimList({ before: pocketsOf(older.trims, undefined), after: pocketsOf(newer.trims, undefined), noun: 'pocket', documents }),
    ...compareTrimList({ before: pocketsOf(older.trims, 'patch'), after: pocketsOf(newer.trims, 'patch'), noun: 'patch', documents }),
    ...compareTrimList({ before: buttonsOf(older.trims, undefined), after: buttonsOf(newer.trims, undefined), noun: 'button', documents }),
    ...compareTrimList({ before: buttonsOf(older.trims, 'rivet'), after: buttonsOf(newer.trims, 'rivet'), noun: 'rivet', documents }),
    ...compareTrimList({ before: buttonsOf(older.trims, 'snap'), after: buttonsOf(newer.trims, 'snap'), noun: 'snap', documents }),
    ...FITTING_KINDS.flatMap((kind) =>
      compareTrimList({
        before: older.trims?.fittings?.filter((entry) => entry.kind === kind),
        after: newer.trims?.fittings?.filter((entry) => entry.kind === kind),
        noun: kind === 'belt-loops' ? 'belt loops' : kind,
        documents,
      }),
    ),
  )

  return changes
}

/**
 * What changed from `older` to `newer`, in words, for side-by-side version
 * comparison (FLV2-05). Pure, like `previewVersion`: it reads two stored
 * documents and never reaches the editor store or the draft's revision.
 */
export function compareVersions({
  older,
  newer,
}: {
  older: CanonicalDocument
  newer: CanonicalDocument
}): VersionComparison {
  const changes = [
    ...compareBase({ older, newer }),
    ...compareLayers({ older, newer }),
    ...compareShape({ older, newer }),
    ...compareStructure({ older, newer }),
  ]

  return { changes, same: changes.length === 0 }
}

export type RestoreOutcome =
  | { ok: true; version: VersionResponse; reloaded: boolean }
  | { ok: false; step: 'save' | 'restore'; message: string }

/**
 * Restore `fromSeq` (S08 #177):
 * 1. with `saveFirst`, save pending work and stop if that fails;
 * 2. hold autosave so the head is settled and nothing races the restore;
 * 3. append the restore version against that head (409 if it moved);
 * 4. only after the acknowledgement, reload the draft from the cloud.
 * Publication is never touched. A failure releases autosave, so pending
 * work keeps saving.
 */
export async function restoreFromHistory({
  fromSeq,
  saveFirst,
  controller,
  restore,
  reload,
  mutationKey = crypto.randomUUID(),
}: {
  fromSeq: number
  saveFirst: boolean
  controller: Pick<SaveController, 'getState' | 'settle' | 'hold' | 'release'>
  restore: (request: {
    baseSeq: number
    fromSeq: number
    mutationKey: string
  }) => Promise<FlpResult<VersionResponse>>
  reload: () => Promise<boolean>
  mutationKey?: string
}): Promise<RestoreOutcome> {
  if (controller.getState().status === 'conflict') {
    return {
      ok: false,
      step: 'save',
      message: 'This design changed somewhere else. Open the saved version before restoring.',
    }
  }

  if (saveFirst && controller.getState().status !== 'saved') {
    const settled = await controller.settle()

    if (settled.status !== 'saved') {
      return {
        ok: false,
        step: 'save',
        message: settled.message ?? 'Your current work could not be saved, so nothing was restored.',
      }
    }
  }

  const held = await controller.hold()
  let result: FlpResult<VersionResponse>

  // A throw must not leave autosave held: it counts as not reaching the server.
  try {
    result = await restore({ baseSeq: held.headSeq, fromSeq, mutationKey })
  } catch {
    result = { ok: false, code: 'network', message: 'Could not reach the server' }
  }

  if (!result.ok) {
    controller.release()
    return {
      ok: false,
      step: 'restore',
      message:
        result.code === 'conflict'
          ? 'This design changed while restoring. Nothing was restored; refresh and try again.'
          : result.code === 'not_found'
            ? 'That version is not available.'
            : result.message,
    }
  }

  return { ok: true, version: result.data, reloaded: await reload() }
}
