import type { SupabaseClient } from '@supabase/supabase-js'

import { percent } from '../percent.ts'
import { PanelError } from './panels.ts'

export { percent }

/**
 * The Validation view's numbers (collaborator, 5 Dec: MVP validation, user
 * acquisition, feedback collection). Everything is computed in SQL by the
 * `flp_admin_*` functions (migration 20261206120000_flp_validation.sql);
 * this file asks for one section over one date range and shapes the answer
 * as JSON or as a CSV file. Called only after `requireAdmin`.
 */

export const SECTIONS = ['funnel', 'cohorts', 'wear', 'wear-tags', 'wear-notes', 'feedback'] as const
export type Section = (typeof SECTIONS)[number]

/** A date range as the admin picked it: whole UTC days, both ends included. Null is open. */
export type DateRange = { from: string | null; to: string | null }

const DAY = /^\d{4}-\d{2}-\d{2}$/
const NOTES_LIMIT = 200
const FEEDBACK_LIMIT = 500

function validDay(value: string) {
  if (!DAY.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
}

/** The range in a query string (`from`, `to` as YYYY-MM-DD), or a 400. */
export function parseRange(search: URLSearchParams): DateRange {
  const from = search.get('from') || null
  const to = search.get('to') || null

  for (const value of [from, to]) {
    if (value !== null && !validDay(value)) {
      throw new PanelError(400, 'invalid', 'Dates are YYYY-MM-DD')
    }
  }

  if (from && to && from > to) {
    throw new PanelError(400, 'invalid', 'The start date is after the end date')
  }

  return { from, to }
}

/**
 * In-app feedback by where it was asked: the Feedback tab ('general') or a
 * feature's own question (web `FEEDBACK_TOPICS`). Absent is every answer.
 */
export const FEEDBACK_TOPICS = ['general', 'draw-a-garment'] as const
export type FeedbackTopicFilter = (typeof FEEDBACK_TOPICS)[number]

export function parseTopic(search: URLSearchParams): FeedbackTopicFilter | null {
  const value = search.get('topic') || null

  if (value !== null && !FEEDBACK_TOPICS.includes(value as FeedbackTopicFilter)) {
    throw new PanelError(400, 'invalid', `topic is one of ${FEEDBACK_TOPICS.join(', ')}`)
  }

  return value as FeedbackTopicFilter | null
}

/** The SQL arguments: from midnight UTC on `from` to midnight after `to`. */
export function rangeArgs({ from, to }: DateRange) {
  const next = to ? new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000).toISOString() : null
  return { p_from: from ? `${from}T00:00:00.000Z` : null, p_to: next }
}

export function parseSection(value: string | null): Section {
  if (!SECTIONS.includes(value as Section)) {
    throw new PanelError(400, 'invalid', `section is one of ${SECTIONS.join(', ')}`)
  }

  return value as Section
}

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

export type FunnelStep = { step: string; label: string; accounts: number; main: boolean }
export type FunnelSection = { steps: FunnelStep[] }

export type CohortWeek = {
  weekStart: string
  signups: number
  createdDesign: number
  published: number
  returned7d: number
  complete: boolean
}
export type CohortsSection = { weeks: CohortWeek[] }

export type WearDesign = {
  slug: string
  title: string | null
  status: 'published' | 'unlisted' | 'revoked'
  answers: number
  wouldWear: number
  topTags: string[]
  notes: number
  latestAt: string
}
export type WearSection = { overall: { answers: number; wouldWear: number }; designs: WearDesign[] }

export type WearTag = { tag: string; withYes: number; withNo: number }
export type WearTagsSection = { tags: WearTag[] }

export type WearNote = { slug: string; title: string | null; wouldWear: boolean; tags: string[]; note: string; updatedAt: string }
export type WearNotesSection = { notes: WearNote[] }

export type AppFeedbackItem = {
  id: string
  createdAt: string
  /** Null on a feature's own question, which has no rating. */
  rating: number | null
  /** Null from the Feedback tab; the feature's id when asked beside it. */
  topic: string | null
  message: string | null
  route: string
  garment: string | null
  viewport: string | null
  accountId: string | null
  contactEmail: string | null
}
export type FeedbackSection = {
  total: number
  average: number | null
  ratings: { rating: number; answers: number }[]
  items: AppFeedbackItem[]
}

export type SectionBody = {
  funnel: FunnelSection
  cohorts: CohortsSection
  wear: WearSection
  'wear-tags': WearTagsSection
  'wear-notes': WearNotesSection
  feedback: FeedbackSection
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

async function call<T>({ client, fn, args }: { client: SupabaseClient; fn: string; args: Record<string, unknown> }) {
  const { data, error } = await client.rpc(fn, args)

  if (error) {
    throw new Error(`${fn} failed: ${error.code ?? error.message ?? 'unknown'}`)
  }

  return (data ?? []) as T[]
}

export async function readSection<S extends Section>({
  client,
  section,
  range,
  topic = null,
}: {
  client: SupabaseClient
  section: S
  range: DateRange
  /** The feedback section only: one topic's answers. */
  topic?: FeedbackTopicFilter | null
}): Promise<SectionBody[S]> {
  const args = rangeArgs(range)

  switch (section) {
    case 'funnel': {
      const rows = await call<FunnelStep & { ord: number }>({ client, fn: 'flp_admin_funnel', args })
      return { steps: rows.map(({ step, label, accounts, main }) => ({ step, label, accounts, main })) } as SectionBody[S]
    }

    case 'cohorts': {
      const rows = await call<{ week_start: string; signups: number; created_design: number; published: number; returned_7d: number; complete: boolean }>({
        client,
        fn: 'flp_admin_cohorts',
        args,
      })
      return {
        weeks: rows.map((row) => ({
          weekStart: row.week_start,
          signups: row.signups,
          createdDesign: row.created_design,
          published: row.published,
          returned7d: row.returned_7d,
          complete: row.complete,
        })),
      } as SectionBody[S]
    }

    case 'wear': {
      const rows = await call<{ slug: string; title: string | null; status: 'published' | 'revoked'; answers: number; would_wear: number; top_tags: string[]; notes: number; latest_at: string }>({
        client,
        fn: 'flp_admin_wear_by_design',
        args,
      })
      const designs = rows.map((row) => ({
        slug: row.slug,
        title: row.title,
        status: row.status,
        answers: row.answers,
        wouldWear: row.would_wear,
        topTags: row.top_tags ?? [],
        notes: row.notes,
        latestAt: row.latest_at,
      }))
      const overall = designs.reduce((sum, design) => ({ answers: sum.answers + design.answers, wouldWear: sum.wouldWear + design.wouldWear }), { answers: 0, wouldWear: 0 })
      return { overall, designs } as SectionBody[S]
    }

    case 'wear-tags': {
      const rows = await call<{ tag: string; would_wear: boolean; answers: number }>({ client, fn: 'flp_admin_wear_tags', args })
      const tags = new Map<string, WearTag>()

      for (const row of rows) {
        const entry = tags.get(row.tag) ?? { tag: row.tag, withYes: 0, withNo: 0 }
        if (row.would_wear) entry.withYes += row.answers
        else entry.withNo += row.answers
        tags.set(row.tag, entry)
      }

      return { tags: [...tags.values()].sort((a, b) => b.withYes + b.withNo - (a.withYes + a.withNo) || a.tag.localeCompare(b.tag)) } as SectionBody[S]
    }

    case 'wear-notes': {
      const rows = await call<{ slug: string; title: string | null; would_wear: boolean; tags: string[]; note: string; updated_at: string }>({
        client,
        fn: 'flp_admin_wear_notes',
        args: { ...args, p_limit: NOTES_LIMIT },
      })
      return {
        notes: rows.map((row) => ({ slug: row.slug, title: row.title, wouldWear: row.would_wear, tags: row.tags ?? [], note: row.note, updatedAt: row.updated_at })),
      } as SectionBody[S]
    }

    case 'feedback': {
      const [ratings, items] = await Promise.all([
        call<{ rating: number; answers: number }>({ client, fn: 'flp_admin_app_feedback_ratings', args }),
        call<{
          id: string
          created_at: string
          rating: number | null
          message: string | null
          route: string
          garment: string | null
          viewport_width: number | null
          viewport_height: number | null
          account_id: string | null
          contact_email: string | null
          topic?: string | null
        }>({
          client,
          fn: 'flp_admin_app_feedback',
          // Only with a filter, so the read works before the topic migration is pushed.
          args: { ...args, p_limit: FEEDBACK_LIMIT, ...(topic ? { p_topic: topic } : {}) },
        }),
      ])
      const total = ratings.reduce((sum, row) => sum + row.answers, 0)
      const points = ratings.reduce((sum, row) => sum + row.rating * row.answers, 0)

      return {
        total,
        average: total ? Math.round((points / total) * 10) / 10 : null,
        ratings: ratings.map(({ rating, answers }) => ({ rating, answers })),
        items: items.map((row) => ({
          id: row.id,
          createdAt: row.created_at,
          rating: row.rating,
          topic: row.topic ?? null,
          message: row.message,
          route: row.route,
          garment: row.garment,
          viewport: row.viewport_width && row.viewport_height ? `${row.viewport_width}×${row.viewport_height}` : null,
          accountId: row.account_id,
          contactEmail: row.contact_email,
        })),
      } as SectionBody[S]
    }
  }

  throw new PanelError(400, 'invalid', 'Unknown section')
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

type Cell = string | number | boolean | null | undefined | string[]

/**
 * One CSV cell. Text people typed (notes, messages) could start with `=`,
 * `+`, `-` or `@` and run as a formula when the file is opened in a
 * spreadsheet, so such text gets a leading apostrophe.
 */
export function csvCell(value: Cell): string {
  if (value === null || value === undefined) return ''
  if (Array.isArray(value)) return csvCell(value.join('; '))
  if (typeof value !== 'string') return String(value)

  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

/** A CSV file: a byte-order mark (so Excel reads UTF-8), a header row, CRLF lines. */
export function toCsv({ header, rows }: { header: string[]; rows: Cell[][] }) {
  return `\uFEFF${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`
}

/** The table each section exports. */
export function sectionTable<S extends Section>(section: S, body: SectionBody[S]): { header: string[]; rows: Cell[][] } {
  switch (section) {
    case 'funnel': {
      const { steps } = body as FunnelSection
      const signups = steps.find((step) => step.step === 'signed_up')?.accounts ?? 0
      const main = steps.filter((step) => step.main)
      return {
        header: ['step', 'label', 'accounts', 'pct_of_signups', 'pct_of_previous_step', 'in_main_funnel'],
        rows: steps.map((step) => {
          const index = main.indexOf(step)
          const previous = index > 0 ? main[index - 1].accounts : null
          return [step.step, step.label, step.accounts, percent(step.accounts, signups), previous === null ? null : percent(step.accounts, previous), step.main]
        }),
      }
    }

    case 'cohorts':
      return {
        header: ['week_start', 'signups', 'created_design', 'published', 'returned_within_7_days', 'returned_pct', 'complete'],
        rows: (body as CohortsSection).weeks.map((week) => [
          week.weekStart,
          week.signups,
          week.createdDesign,
          week.published,
          week.returned7d,
          percent(week.returned7d, week.signups),
          week.complete,
        ]),
      }

    case 'wear':
      return {
        header: ['slug', 'title', 'status', 'answers', 'would_wear', 'would_not_wear', 'would_wear_pct', 'top_tags', 'notes', 'latest_answer_at'],
        rows: (body as WearSection).designs.map((design) => [
          design.slug,
          design.title,
          design.status,
          design.answers,
          design.wouldWear,
          design.answers - design.wouldWear,
          percent(design.wouldWear, design.answers),
          design.topTags,
          design.notes,
          design.latestAt,
        ]),
      }

    case 'wear-tags':
      return {
        header: ['tag', 'with_would_wear', 'with_would_not_wear', 'total'],
        rows: (body as WearTagsSection).tags.map((tag) => [tag.tag, tag.withYes, tag.withNo, tag.withYes + tag.withNo]),
      }

    case 'wear-notes':
      return {
        header: ['answered_at', 'slug', 'title', 'would_wear', 'tags', 'note'],
        rows: (body as WearNotesSection).notes.map((note) => [note.updatedAt, note.slug, note.title, note.wouldWear, note.tags, note.note]),
      }

    case 'feedback':
      return {
        header: ['sent_at', 'topic', 'rating', 'message', 'page', 'garment', 'viewport', 'account_id', 'email_me_back'],
        rows: (body as FeedbackSection).items.map((item) => [
          item.createdAt,
          item.topic ?? 'general',
          item.rating,
          item.message,
          item.route,
          item.garment,
          item.viewport,
          item.accountId,
          item.contactEmail,
        ]),
      }
  }

  throw new PanelError(400, 'invalid', 'Unknown section')
}

export function csvFilename({ section, range }: { section: Section; range: DateRange }) {
  return `flv-${section}-${range.from ?? 'start'}-to-${range.to ?? 'now'}.csv`
}
