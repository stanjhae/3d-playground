import { percent } from './percent.ts'
import type { DateRange, FunnelStep, Section } from './server/validation.ts'

/**
 * Pure helpers for the Validation view: the range presets, the query
 * string, and the funnel's percentages. Kept apart from the components so
 * they are unit-tested.
 */

export const PRESETS = [
  { id: '7d', label: 'Last 7 days', days: 7 },
  { id: '30d', label: 'Last 30 days', days: 30 },
  { id: '90d', label: 'Last 90 days', days: 90 },
  { id: 'all', label: 'All time', days: null },
] as const

export type PresetId = (typeof PRESETS)[number]['id']

function day(date: Date) {
  return date.toISOString().slice(0, 10)
}

/** The range a preset means today (UTC days, today included). */
export function presetRange({ id, now = new Date() }: { id: PresetId; now?: Date }): DateRange {
  const preset = PRESETS.find((entry) => entry.id === id)

  if (!preset || preset.days === null) {
    return { from: null, to: null }
  }

  return { from: day(new Date(now.getTime() - (preset.days - 1) * 86_400_000)), to: day(now) }
}

/** The preset a range matches today, if any, so the picker can show it. */
export function presetOf({ range, now = new Date() }: { range: DateRange; now?: Date }): PresetId | null {
  return PRESETS.find((preset) => {
    const other = presetRange({ id: preset.id, now })
    return other.from === range.from && other.to === range.to
  })?.id ?? null
}

export function sectionPath({
  section,
  range,
  csv = false,
  topic = null,
}: {
  section: Section
  range: DateRange
  csv?: boolean
  /** The feedback section's topic filter; null is every answer. */
  topic?: string | null
}) {
  const params = new URLSearchParams({ section })
  if (range.from) params.set('from', range.from)
  if (range.to) params.set('to', range.to)
  if (topic) params.set('topic', topic)
  if (csv) params.set('format', 'csv')
  return `/api/validation?${params}`
}

export type FunnelRow = FunnelStep & {
  /** Of everyone who signed up in the range. */
  ofSignups: number | null
  /** Of the step before, for the main funnel only. */
  ofPrevious: number | null
}

export function funnelRows(steps: FunnelStep[]): { main: FunnelRow[]; beside: FunnelRow[] } {
  const signups = steps.find((step) => step.step === 'signed_up')?.accounts ?? 0
  const main = steps.filter((step) => step.main)
  const row = (step: FunnelStep, previous: FunnelStep | undefined): FunnelRow => ({
    ...step,
    ofSignups: percent(step.accounts, signups),
    ofPrevious: previous ? percent(step.accounts, previous.accounts) : null,
  })

  return {
    main: main.map((step, index) => row(step, main[index - 1])),
    beside: steps.filter((step) => !step.main).map((step) => row(step, undefined)),
  }
}

/** The biggest drop between two steps of the main funnel: where to look first. */
export function biggestDrop(rows: FunnelRow[]): FunnelRow | null {
  return rows.slice(1).reduce<FunnelRow | null>((worst, current) => {
    if (current.ofPrevious === null) return worst
    return worst === null || (worst.ofPrevious ?? 100) > current.ofPrevious ? current : worst
  }, null)
}

export function formatPercent(value: number | null) {
  return value === null ? '—' : `${value}%`
}
