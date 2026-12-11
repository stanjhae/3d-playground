import { type ReactNode, useId, useState } from 'react'

import type { Links } from './panels.tsx'
import type { DateRange, Section, SectionBody } from './server/validation.ts'
import { adminDownload } from './supabase.ts'
import { Badge, Loaded, PanelTitle, card, formatDate, input, muted, quietButton, useAdminGet } from './ui.tsx'
import { PRESETS, biggestDrop, formatPercent, funnelRows, presetOf, presetRange, sectionPath } from './validation-view.ts'
import { percent } from './percent.ts'
import { chooseKitPage } from './testing-kit.tsx'

/**
 * The Validation view (collaborator, 5 Dec): is the MVP working for the
 * people who try it? Every card reads one section of /api/validation for
 * its own dates, and downloads the same table as CSV. The numbers are
 * computed in SQL; this file only draws them.
 */

const TAG_LABELS: Record<string, string> = { fit: 'Fit', colour: 'Colour', graphic: 'Graphic', fabric: 'Fabric' }
const tagLabel = (tag: string) => TAG_LABELS[tag] ?? tag

/** A horizontal bar, `value` out of 100. Width is set through the DOM, which the admin's CSP allows. */
export function Bar({ value, tone = 'ink' }: { value: number | null; tone?: 'ink' | 'good' | 'bad' }) {
  const colours = { ink: 'bg-neutral-800 dark:bg-neutral-200', good: 'bg-green-600 dark:bg-green-500', bad: 'bg-red-500 dark:bg-red-400' }
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800" aria-hidden>
      <div className={`h-full rounded-full ${colours[tone]}`} style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%` }} />
    </div>
  )
}

export function RangePicker({ range, onChange }: { range: DateRange; onChange: (next: DateRange) => void }) {
  const id = useId()
  const preset = presetOf({ range })

  return (
    <fieldset className="flex flex-wrap items-end gap-2 text-sm">
      <legend className="sr-only">Dates</legend>
      <label className="space-y-1">
        <span className={`block text-xs ${muted}`}>Dates</span>
        <select
          className={`${input} w-auto py-1.5`}
          value={preset ?? 'custom'}
          onChange={(event) => {
            if (event.target.value !== 'custom') onChange(presetRange({ id: event.target.value as (typeof PRESETS)[number]['id'] }))
          }}
        >
          {PRESETS.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
          <option value="custom" disabled={preset !== null}>
            Custom
          </option>
        </select>
      </label>
      <label className="space-y-1" htmlFor={`${id}-from`}>
        <span className={`block text-xs ${muted}`}>From</span>
        <input id={`${id}-from`} className={`${input} w-auto py-1.5`} type="date" value={range.from ?? ''} max={range.to ?? undefined} onChange={(event) => onChange({ ...range, from: event.target.value || null })} />
      </label>
      <label className="space-y-1" htmlFor={`${id}-to`}>
        <span className={`block text-xs ${muted}`}>To</span>
        <input id={`${id}-to`} className={`${input} w-auto py-1.5`} type="date" value={range.to ?? ''} min={range.from ?? undefined} onChange={(event) => onChange({ ...range, to: event.target.value || null })} />
      </label>
    </fieldset>
  )
}

/** One card: a title, its own dates, a CSV download, and the section drawn by `children`. */
function SectionCard<S extends Section>({
  section,
  title,
  description,
  initial = { from: null, to: null },
  topic = null,
  filter,
  children,
}: {
  section: S
  title: string
  description: ReactNode
  initial?: DateRange
  /** The feedback section's topic filter. */
  topic?: string | null
  /** A control beside the dates, such as the topic filter. */
  filter?: ReactNode
  children: (body: SectionBody[S], range: DateRange) => ReactNode
}) {
  const [range, setRange] = useState<DateRange>(initial)
  const [downloading, setDownloading] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const { result, reload } = useAdminGet<SectionBody[S] & { range: DateRange }>(sectionPath({ section, range, topic }))
  const headingId = useId()

  async function download() {
    setDownloading(true)
    setMessage(null)
    const done = await adminDownload(sectionPath({ section, range, csv: true, topic }))
    setDownloading(false)
    if (!done.ok) setMessage(done.message)
  }

  return (
    <section aria-labelledby={headingId} className={`${card} space-y-4`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-prose space-y-1">
          <h3 id={headingId} className="font-semibold">
            {title}
          </h3>
          <div className={`text-sm ${muted}`}>{description}</div>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {filter}
          <RangePicker range={range} onChange={setRange} />
          <button type="button" className={quietButton} onClick={download} disabled={downloading}>
            {downloading ? 'Preparing…' : 'Download CSV'}
          </button>
        </div>
      </div>
      {message ? <p role="alert" className="text-sm">{message}</p> : null}
      <Loaded result={result} reload={reload}>
        {(body) => children(body, range)}
      </Loaded>
    </section>
  )
}

function Empty({ children }: { children: ReactNode }) {
  return <p className={`text-sm ${muted}`}>{children}</p>
}

// ---------------------------------------------------------------------------

function Funnel({ links }: { links: Links }) {
  return (
    <SectionCard
      section="funnel"
      title="Funnel"
      description="Accounts that signed up in these dates, and how many of them ever reached each step. Admin accounts are left out."
    >
      {({ steps }) => {
        const { main, beside } = funnelRows(steps)
        const drop = biggestDrop(main)

        if (!main[0]?.accounts) return <Empty>Nobody signed up in these dates.</Empty>

        return (
          <div className="space-y-4">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Funnel steps</caption>
              <thead className={muted}>
                <tr>
                  <th className="py-1 pr-3 font-medium">Step</th>
                  <th className="w-2/5 py-1 pr-3 font-medium">
                    <span className="sr-only">Share of sign-ups</span>
                  </th>
                  <th className="py-1 pr-3 text-right font-medium">Accounts</th>
                  <th className="py-1 pr-3 text-right font-medium">Of sign-ups</th>
                  <th className="py-1 text-right font-medium">Of the step before</th>
                </tr>
              </thead>
              <tbody>
                {main.map((row) => (
                  <tr key={row.step} className="border-t border-neutral-200 dark:border-neutral-800">
                    <td className="py-2 pr-3">{row.label}</td>
                    <td className="py-2 pr-3">
                      <Bar value={row.ofSignups} tone={row === drop ? 'bad' : 'ink'} />
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{row.accounts}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{formatPercent(row.ofSignups)}</td>
                    <td className={`py-2 text-right tabular-nums ${row === drop ? 'font-semibold text-red-700 dark:text-red-400' : ''}`}>{formatPercent(row.ofPrevious)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {drop ? (
              <p className="text-sm">
                Biggest drop: <strong>{drop.label}</strong>, where {formatPercent(drop.ofPrevious)} of the step before got through.
              </p>
            ) : null}
            <div>
              <h4 className="mb-1 text-sm font-medium">Beside the funnel</h4>
              <ul className="grid gap-1 text-sm sm:grid-cols-3">
                {beside.map((row) => (
                  <li key={row.step}>
                    {row.label}: <span className="tabular-nums">{row.accounts}</span> <span className={muted}>({formatPercent(row.ofSignups)})</span>
                  </li>
                ))}
              </ul>
            </div>
            <p className={`text-sm ${muted}`}>
              <strong>Shared</strong> isn’t in the database: sharing and visits to shared pages are anonymous events in PostHog (<code>share_link_copied</code>, <code>shared</code>, then a <code>$pageview</code> of <code>/s/:slug</code> and <code>make_your_own_clicked</code>).{' '}
              {links.posthogUrl ? (
                <a href={links.posthogUrl} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
                  Open PostHog
                </a>
              ) : (
                'Set FLV_POSTHOG_URL to link it here.'
              )}
            </p>
          </div>
        )
      }}
    </SectionCard>
  )
}

function Cohorts() {
  return (
    <SectionCard
      section="cohorts"
      title="Weekly cohorts and retention"
      description="Sign-ups by week (UTC, from Monday). Came back: did something again (saved, voted, picked in Compare two, answered, commented or sent feedback) on a later day, within 7 days of signing up."
    >
      {({ weeks }) =>
        weeks.length === 0 ? (
          <Empty>Nobody signed up in these dates.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Weekly cohorts</caption>
              <thead className={muted}>
                <tr>
                  <th className="py-1 pr-3 font-medium">Week of</th>
                  <th className="py-1 pr-3 text-right font-medium">Sign-ups</th>
                  <th className="py-1 pr-3 text-right font-medium">Made a design</th>
                  <th className="py-1 pr-3 text-right font-medium">Published</th>
                  <th className="py-1 pr-3 text-right font-medium">Came back in 7 days</th>
                  <th className="w-1/4 py-1 font-medium">
                    <span className="sr-only">Return rate</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {weeks.map((week) => {
                  const returned = percent(week.returned7d, week.signups)
                  return (
                    <tr key={week.weekStart} className="border-t border-neutral-200 dark:border-neutral-800">
                      <td className="py-2 pr-3 whitespace-nowrap">
                        {new Date(`${week.weekStart}T00:00:00Z`).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' })}
                        {week.complete ? null : <span className={`block text-xs ${muted}`}>Still filling in</span>}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">{week.signups}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {week.createdDesign} <span className={muted}>({formatPercent(percent(week.createdDesign, week.signups))})</span>
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {week.published} <span className={muted}>({formatPercent(percent(week.published, week.signups))})</span>
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {week.returned7d} <span className={muted}>({formatPercent(returned)})</span>
                      </td>
                      <td className="py-2">
                        <Bar value={returned} tone="good" />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )
      }
    </SectionCard>
  )
}

function Wear({ links }: { links: Links }) {
  return (
    <SectionCard
      section="wear"
      title="“Would you wear it?”"
      description="Answers given after a vote on a shared design, by the date they were last given. One answer per person per published version."
    >
      {({ overall, designs }) => {
        if (overall.answers === 0) return <Empty>No answers in these dates.</Empty>
        const share = percent(overall.wouldWear, overall.answers)

        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-4">
              <p className="text-3xl font-semibold tabular-nums">{formatPercent(share)}</p>
              <div className="min-w-48 flex-1 space-y-1">
                <p className="text-sm">
                  would wear it ({overall.wouldWear} of {overall.answers} {overall.answers === 1 ? 'answer' : 'answers'}, across {designs.length} {designs.length === 1 ? 'design' : 'designs'})
                </p>
                <Bar value={share} tone="good" />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Answers per design</caption>
                <thead className={muted}>
                  <tr>
                    <th className="py-1 pr-3 font-medium">Design</th>
                    <th className="py-1 pr-3 text-right font-medium">Answers</th>
                    <th className="py-1 pr-3 text-right font-medium">Would wear</th>
                    <th className="w-1/5 py-1 pr-3 font-medium">
                      <span className="sr-only">Would-wear share</span>
                    </th>
                    <th className="py-1 pr-3 font-medium">Top tags</th>
                    <th className="py-1 text-right font-medium">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {designs.map((design) => {
                    const yes = percent(design.wouldWear, design.answers)
                    return (
                      <tr key={design.slug} className="border-t border-neutral-200 dark:border-neutral-800">
                        <td className="py-2 pr-3 [overflow-wrap:anywhere]">
                          {links.siteUrl ? (
                            <a href={`${links.siteUrl}/s/${design.slug}`} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
                              {design.title ?? design.slug}
                            </a>
                          ) : (
                            (design.title ?? design.slug)
                          )}
                          {design.status === 'revoked' ? <span className={muted}> (unpublished)</span> : null}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums">{design.answers}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{formatPercent(yes)}</td>
                        <td className="py-2 pr-3">
                          <Bar value={yes} tone="good" />
                        </td>
                        <td className="py-2 pr-3">{design.topTags.map(tagLabel).join(', ') || '—'}</td>
                        <td className="py-2 text-right tabular-nums">{design.notes}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      }}
    </SectionCard>
  )
}

function WearTags() {
  return (
    <SectionCard
      section="wear-tags"
      title="What people pointed at"
      description="Tags picked with a “Would you wear it?” answer, split by Yes and No. A tag mostly on No answers is a reason people wouldn’t wear it."
    >
      {({ tags }) => {
        if (tags.length === 0) return <Empty>No tags in these dates.</Empty>
        const most = Math.max(...tags.map((tag) => tag.withYes + tag.withNo))

        return (
          <ul className="space-y-2 text-sm">
            {tags.map((tag) => (
              <li key={tag.tag} className="grid grid-cols-[6rem_1fr_auto] items-center gap-3">
                <span>{tagLabel(tag.tag)}</span>
                <div className="flex h-2.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800" aria-hidden>
                  <div className="h-full bg-green-600 dark:bg-green-500" style={{ width: `${(tag.withYes / most) * 100}%` }} />
                  <div className="h-full bg-red-500 dark:bg-red-400" style={{ width: `${(tag.withNo / most) * 100}%` }} />
                </div>
                <span className="tabular-nums">
                  {tag.withYes} with Yes · {tag.withNo} with No
                </span>
              </li>
            ))}
          </ul>
        )
      }}
    </SectionCard>
  )
}

function WearNotes() {
  return (
    <SectionCard section="wear-notes" title="Latest notes" description="What voters wrote with their answer, newest first (up to 200; the CSV has the same).">
      {({ notes }) =>
        notes.length === 0 ? (
          <Empty>No notes in these dates.</Empty>
        ) : (
          <ul className="space-y-3">
            {notes.map((note) => (
              <li key={`${note.slug}-${note.updatedAt}`} className="space-y-1 border-l-2 border-neutral-300 pl-3 dark:border-neutral-700">
                <p className="[overflow-wrap:anywhere]">“{note.note}”</p>
                <p className={`text-xs ${muted}`}>
                  <Badge tone={note.wouldWear ? 'good' : 'bad'}>{note.wouldWear ? 'Would wear' : 'Wouldn’t wear'}</Badge> {note.title ?? note.slug}
                  {note.tags.length ? ` · ${note.tags.map(tagLabel).join(', ')}` : ''} · {formatDate(note.updatedAt)}
                </p>
              </li>
            ))}
          </ul>
        )
      }
    </SectionCard>
  )
}

/** Where an answer was asked, for the filter and each answer's badge. */
const FEEDBACK_TOPIC_LABELS: Record<string, string> = {
  general: 'Feedback tab',
  'draw-a-garment': 'Draw a garment',
}

function AppFeedback() {
  const [topic, setTopic] = useState('')
  const topicId = useId()

  return (
    <SectionCard
      section="feedback"
      title="In-app feedback"
      description="From the Feedback tab on every page of the site: “How’s it going?” (1 to 5) and “What would make it better?”; and from a feature’s own question, such as Draw a garment’s “Would you use this in your design process?”, which has words but no rating. The email shows only when the sender asked to be emailed back."
      topic={topic || null}
      filter={
        <label htmlFor={topicId} className="flex flex-col gap-1 text-sm">
          <span className={muted}>Asked from</span>
          <select id={topicId} value={topic} onChange={(event) => setTopic(event.target.value)} className={input} data-testid="feedback-topic">
            <option value="">Everywhere</option>
            {Object.entries(FEEDBACK_TOPIC_LABELS).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      }
    >
      {({ total, average, ratings, items }) => {
        if (total === 0 && items.length === 0) return <Empty>No feedback in these dates.</Empty>
        const most = Math.max(...ratings.map((row) => row.answers))

        return (
          <div className="space-y-4">
            {/* Ratings are the Feedback tab's; a feature's question has none. */}
            {topic === '' || topic === 'general' ? (
              <div className="grid gap-4 sm:grid-cols-[auto_1fr]">
                <div>
                  <p className="text-3xl font-semibold tabular-nums">{average ?? '—'}</p>
                  <p className={`text-sm ${muted}`}>
                    average of {total} {total === 1 ? 'answer' : 'answers'}
                  </p>
                </div>
                <ul className="space-y-1 text-sm" aria-label="Answers per rating">
                  {[...ratings].reverse().map((row) => (
                    <li key={row.rating} className="grid grid-cols-[2.5rem_1fr_2.5rem] items-center gap-2">
                      <span>{row.rating} / 5</span>
                      <Bar value={most ? (row.answers / most) * 100 : 0} tone={row.rating <= 2 ? 'bad' : row.rating >= 4 ? 'good' : 'ink'} />
                      <span className="text-right tabular-nums">{row.answers}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <ul className="space-y-3">
              {items.map((item) => (
                <li key={item.id} className="space-y-1 border-l-2 border-neutral-300 pl-3 dark:border-neutral-700">
                  <p>
                    {item.rating === null ? (
                      <Badge tone="neutral">{FEEDBACK_TOPIC_LABELS[item.topic ?? 'general'] ?? item.topic}</Badge>
                    ) : (
                      <Badge tone={item.rating <= 2 ? 'bad' : item.rating >= 4 ? 'good' : 'neutral'}>{item.rating} / 5</Badge>
                    )}{' '}
                    {item.message ? <span className="[overflow-wrap:anywhere]">{item.message}</span> : <span className={muted}>No words</span>}
                  </p>
                  <p className={`text-xs ${muted}`}>
                    {formatDate(item.createdAt)} · <code>{item.route}</code>
                    {item.garment ? ` · ${item.garment}` : ''}
                    {item.viewport ? ` · ${item.viewport}` : ''}
                    {item.accountId ? '' : ' · signed out'}
                    {item.contactEmail ? (
                      <>
                        {' · '}
                        <a className="underline underline-offset-2" href={`mailto:${item.contactEmail}`}>
                          Email {item.contactEmail} back
                        </a>
                      </>
                    ) : null}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )
      }}
    </SectionCard>
  )
}

export function ValidationPanel({ links }: { links: Links }) {
  return (
    <section className="space-y-4">
      <PanelTitle aside={<a href="#testing-kit" className="text-sm underline underline-offset-2" onClick={() => chooseKitPage('numbers')}>
            How to read these
          </a>}>Validation</PanelTitle>
      <p className={`max-w-prose text-sm ${muted}`}>
        Numbers from the database, as of now. Each card has its own dates and its own CSV. Page visits, sharing and where people get stuck are anonymous events in PostHog.
      </p>
      <Funnel links={links} />
      <Cohorts />
      <Wear links={links} />
      <div className="grid gap-4 lg:grid-cols-2">
        <WearTags />
        <WearNotes />
      </div>
      <AppFeedback />
    </section>
  )
}
