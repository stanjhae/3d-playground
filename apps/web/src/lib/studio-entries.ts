import type { CreateStepId } from './create-steps'

/**
 * The studio's step bar (client review, 17 Dec; `docs/decisions.md`): one
 * ordered list that the desktop rail, the phone bar, Next and the guided
 * first run all read. Same on phone and desktop:
 *
 *   Garment · Colour & fabric · Patterns · Draw · Text · Graphics · Upload ·
 *   Edit sketch* · Sewing pattern & pockets* · Publish
 *
 * Each entry names the panel it opens as the store keeps it: one of the
 * four `createStep` values (which the address carries as `?step=` and
 * analytics as `step_viewed`) and, on the design step, a `designTool`
 * (`tool_opened`). Those values never change here; an entry is new by its
 * id. "Sewing pattern & pockets" opens the `trims` tool, the pockets and
 * buttons tool it grew from, so `tool_opened { tool: 'trims' }` keeps its
 * meaning.
 *
 * Entries marked `advanced` (*) are for experienced designers: drawn in a
 * soft orange with an asterisk, their panels open with a written "Advanced"
 * tag, and Next walks past them (it offers "Advanced steps" instead).
 *
 * This file is shared (Foundation). Change it only by a small PR of its own.
 */

/** The design step's tools, as the store keeps them (`useEditorStore.designTool`). */
export const DESIGN_TOOLS = ['draw', 'text', 'graphics', 'upload', 'trims', 'patterns', 'sketch'] as const

export type DesignTool = (typeof DESIGN_TOOLS)[number]

export const STUDIO_ENTRY_IDS = ['garment', 'cloth', 'patterns', 'draw', 'text', 'graphics', 'upload', 'sketch', 'sewing', 'publish'] as const

export type StudioEntryId = (typeof STUDIO_ENTRY_IDS)[number]

/** The build switches that hide an entry. */
export type StudioEntryFlag = 'patterns' | 'sketch' | 'trims'

export type StudioEntryFlags = Readonly<Record<StudioEntryFlag, boolean>>

export type StudioEntry = {
  id: StudioEntryId
  /** The rail's words, and what Next says ("Next: Text"). */
  label: string
  /** A shorter label for the phone's bar, where the width is shared. */
  barLabel?: string
  /** The tooltip, when it says more than the label. */
  tip?: string
  step: CreateStepId
  tool?: DesignTool
  /** For experienced designers: Next skips it, it is drawn apart and its panel says so. */
  advanced: boolean
  /** Shown only in a build with this switch on. */
  flag?: StudioEntryFlag
}

export const STUDIO_ENTRIES: readonly StudioEntry[] = [
  { id: 'garment', label: 'Garment', step: 'select', advanced: false },
  // Colour, fabric and surface in one panel (collaborator, 5 Dec, point 15).
  { id: 'cloth', label: 'Colour & fabric', barLabel: 'Colour', tip: 'Colour & fabric', step: 'color', advanced: false },
  // Patterns in your colours and ready-made prints (plan K2). Hidden until its panel exists (`PATTERNS_STEP`).
  { id: 'patterns', label: 'Patterns', step: 'design', tool: 'patterns', advanced: false, flag: 'patterns' },
  { id: 'draw', label: 'Draw', step: 'design', tool: 'draw', advanced: false },
  { id: 'text', label: 'Text', step: 'design', tool: 'text', advanced: false },
  { id: 'graphics', label: 'Graphics', step: 'design', tool: 'graphics', advanced: false },
  { id: 'upload', label: 'Upload', step: 'design', tool: 'upload', advanced: false },
  // The garment's outline, drawn and draped (`VITE_FLP_SKETCH`).
  { id: 'sketch', label: 'Edit sketch', barLabel: 'Sketch', tip: 'Edit sketch (advanced)', step: 'design', tool: 'sketch', advanced: true, flag: 'sketch' },
  // Pockets and buttons, and the sewing pattern's pieces (`VITE_FLP_TRIMS`).
  {
    id: 'sewing',
    label: 'Sewing pattern & pockets',
    barLabel: 'Sewing',
    tip: 'Sewing pattern & pockets (advanced)',
    step: 'design',
    tool: 'trims',
    advanced: true,
    flag: 'trims',
  },
  { id: 'publish', label: 'Publish', step: 'share', advanced: false },
]

/**
 * Temporary: the Patterns entry stays out of the bar until its panel exists
 * (plan K2). Its slot (`PatternsStepPanel`) is in place; the session that
 * builds the panel turns this on.
 */
export const PATTERNS_STEP = false

/** What this build has on (`studio-flags.ts`); tests pass their own. */
export function buildEntryFlags(): StudioEntryFlags {
  return {
    patterns: PATTERNS_STEP,
    sketch: import.meta.env.VITE_FLP_SKETCH === 'true',
    trims: import.meta.env.VITE_FLP_TRIMS === 'true',
  }
}

/** The entries this build shows, in order. */
export function studioEntries({ flags = buildEntryFlags() }: { flags?: StudioEntryFlags } = {}): readonly StudioEntry[] {
  return STUDIO_ENTRIES.filter((entry) => !entry.flag || flags[entry.flag])
}

export function studioEntry({ id }: { id: StudioEntryId }): StudioEntry {
  return STUDIO_ENTRIES.find((entry) => entry.id === id)!
}

export function isStudioEntryId(value: unknown): value is StudioEntryId {
  return typeof value === 'string' && (STUDIO_ENTRY_IDS as readonly string[]).includes(value)
}

/** What Next walks: every shown entry but the advanced ones. */
export function basicEntries({ flags = buildEntryFlags() }: { flags?: StudioEntryFlags } = {}) {
  return studioEntries({ flags }).filter((entry) => !entry.advanced)
}

export function advancedEntries({ flags = buildEntryFlags() }: { flags?: StudioEntryFlags } = {}) {
  return studioEntries({ flags }).filter((entry) => entry.advanced)
}

/**
 * The entry Next opens from `from`; null on Publish, the last. Next walks
 * the basic entries only, so from Upload it goes to Publish. From an
 * advanced entry it goes on to the next shown entry (the next advanced one,
 * then Publish). An entry this build hides goes on as from the shown entry
 * before it.
 */
export function nextEntry({ from, flags = buildEntryFlags() }: { from: StudioEntryId; flags?: StudioEntryFlags }): StudioEntryId | null {
  const shown = studioEntries({ flags })
  const at = STUDIO_ENTRIES.findIndex((entry) => entry.id === from)
  const after = STUDIO_ENTRIES.slice(at + 1).filter((entry) => shown.includes(entry))
  const advanced = studioEntry({ id: from }).advanced && shown.includes(studioEntry({ id: from }))
  const next = advanced ? after[0] : after.find((entry) => !entry.advanced)
  return next?.id ?? null
}

/**
 * "Advanced steps", beside Next: the first advanced entry, offered on the
 * last basic entry before Publish (Upload) when this build has any.
 */
export function advancedStepsEntry({ from, flags = buildEntryFlags() }: { from: StudioEntryId; flags?: StudioEntryFlags }): StudioEntryId | null {
  const first = advancedEntries({ flags })[0]

  if (!first || nextEntry({ from, flags }) !== 'publish' || studioEntry({ id: from }).advanced) {
    return null
  }

  return first.id
}

/**
 * The entry whose panel is open. A design-step entry is matched by its tool;
 * another step by its step alone. A tool this build hides falls back to the
 * first shown entry of that step.
 */
export function activeEntry({
  step,
  tool,
  flags = buildEntryFlags(),
}: {
  step: CreateStepId
  tool: DesignTool
  flags?: StudioEntryFlags
}): StudioEntry {
  const shown = studioEntries({ flags })
  return (
    shown.find((entry) => entry.step === step && (entry.tool === undefined || entry.tool === tool)) ??
    shown.find((entry) => entry.step === step) ??
    shown[0]!
  )
}

/** The one line an advanced panel opens with, after its "Advanced" tag. */
export const ADVANCED_NOTE = 'For experienced designers. You can skip this step.'

/** An advanced entry's accessible name ("Edit sketch, advanced"). */
export function entryAccessibleName({ entry }: { entry: StudioEntry }) {
  return entry.advanced ? `${entry.label}, advanced` : entry.label
}
