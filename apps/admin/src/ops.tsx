import { type ReactNode, useState } from 'react'

import { AccountLink } from './insights.tsx'
import { type TrendSummary, changeLabel, compact, formatBytes, formatUsd, share, summarize } from './insights-view.ts'
import type { LimitsPanel, RefusalKind, TrendDay } from './server/panels.ts'
import type { Check, SignalsPanel, Source } from './server/signals.ts'
import type { DateRange } from './server/validation.ts'
import { Badge, Loaded, PanelTitle, card, formatDate, muted, useAdminGet } from './ui.tsx'
import { Bar, RangePicker } from './validation.tsx'
import { presetRange } from './validation-view.ts'

/**
 * Trends over time (Overview), what the site turned away (Abuse and
 * limits), and signals from outside the database (Health). Every chart
 * here is one series in the text ink, the latest day picked out, with a
 * hover readout; deltas carry an arrow and words, never colour alone.
 */

const row = 'border-t border-neutral-200 dark:border-neutral-800'
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

// ---------------------------------------------------------------------------
// Sparkline and daily bars
// ---------------------------------------------------------------------------

const W = 120
const H = 32

/** A 2px line of the daily series, the last point marked; hovering a day shows its value. */
function Sparkline({ series, format, label }: { series: TrendSummary['series']; format: (value: number) => string; label: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const peak = Math.max(1, ...series.map((point) => point.value))
  const step = series.length > 1 ? W / (series.length - 1) : W
  const y = (value: number) => H - 3 - (value / peak) * (H - 6)
  const points = series.map((point, index) => `${(index * step).toFixed(1)},${y(point.value).toFixed(1)}`).join(' ')
  const shown = hover ?? series.length - 1
  const last = series[shown]

  return (
    <div>
      <div className="relative mt-2 h-8">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-8 w-full overflow-visible"
        role="img"
        aria-label={`${label}, last ${series.length} days: ${series.map((point) => format(point.value)).join(', ')}`}
        onMouseLeave={() => setHover(null)}
      >
        <polyline points={points} fill="none" className="stroke-neutral-400 dark:stroke-neutral-500" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        {series.map((point, index) => (
          <rect key={point.day} x={index * step - step / 2} y={0} width={step} height={H} fill="transparent" onMouseEnter={() => setHover(index)} />
        ))}
      </svg>
      {last ? (
        // The marker sits over the stretched SVG as HTML, so it stays round.
        <span
          aria-hidden
          className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-neutral-900 ring-2 ring-white dark:bg-neutral-100 dark:ring-neutral-950"
          style={{ left: `${((shown * step) / W) * 100}%`, top: `${(y(last.value) / H) * 100}%` }}
        />
      ) : null}
      </div>
      <p className={`mt-1 text-xs tabular-nums ${muted}`} aria-live="polite">
        {last ? (hover === null ? `Today so far (${last.day} UTC): ${format(last.value)}` : `${last.day}: ${format(last.value)}`) : '—'}
      </p>
    </div>
  )
}

const ARROWS = { up: '↑', down: '↓', flat: '→' }
const TONES = { good: 'text-green-700 dark:text-green-400', bad: 'text-red-700 dark:text-red-400', neutral: muted }

function TrendTile({ label, summary, format = compact }: { label: string; summary: TrendSummary; format?: (value: number) => string }) {
  return (
    <div className={card}>
      <dt className={`text-sm ${muted}`}>{label}</dt>
      <dd>
        <span className="mt-1 flex items-baseline gap-1.5">
          <span className="text-2xl font-semibold tabular-nums">{format(summary.yesterday)}</span>
          <span className={`text-xs ${muted}`}>yesterday</span>
        </span>
        <span className={`block text-xs ${TONES[summary.tone]}`}>
          <span aria-hidden>{ARROWS[summary.direction]} </span>
          {changeLabel(summary)}
        </span>
        <Sparkline series={summary.series} format={format} label={label} />
      </dd>
    </div>
  )
}

/** The measures on Overview: what each is, and whether up is good news. */
const TREND_TILES: { label: string; value: (day: TrendDay) => number; upIsGood: boolean | null; format?: (value: number) => string }[] = [
  { label: 'Sign-ups', value: (day) => day.signups, upIsGood: true },
  { label: 'Designs started', value: (day) => day.designs_created, upIsGood: true },
  { label: 'Saves', value: (day) => day.saves, upIsGood: true },
  { label: 'Publishes', value: (day) => day.publishes, upIsGood: true },
  { label: 'Votes', value: (day) => day.votes, upIsGood: true },
  { label: 'This or that picks', value: (day) => day.matchup_picks, upIsGood: true },
  { label: 'Comments', value: (day) => day.comments, upIsGood: true },
  { label: 'Uploads', value: (day) => day.upload_bytes, upIsGood: null, format: formatBytes },
  { label: 'AI cost', value: (day) => day.ai_cost_micros, upIsGood: null, format: formatUsd },
  { label: 'Refused requests', value: (day) => day.refusals, upIsGood: false },
  { label: 'Deletions', value: (day) => day.deletions, upIsGood: false },
]

export function TrendsSection() {
  const { result, reload } = useAdminGet<{ from: string; to: string; days: TrendDay[] }>('/api/trends')

  return (
    <section className="mt-6">
      <h3 className="mb-2 font-medium">Last 30 days</h3>
      <Loaded result={result} reload={reload}>
        {({ days }) => (
          <>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {TREND_TILES.map((tile) => (
                <TrendTile key={tile.label} label={tile.label} summary={summarize(days, tile.value, tile.upIsGood)} format={tile.format} />
              ))}
            </dl>
            <p className={`mt-2 text-xs ${muted}`}>UTC days. Each tile compares yesterday with the 7 days before it; the line runs to today so far. Sign-ups leave admins out.</p>
          </>
        )}
      </Loaded>
    </section>
  )
}

/** One bar a day, 2px apart, rounded where the value ends; hovering a day shows its breakdown. */
function DayBars({ days }: { days: { day: string; total: number; parts: [string, number][] }[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const peak = Math.max(1, ...days.map((day) => day.total))
  const width = 100 / Math.max(1, days.length)
  const shown = hover === null ? null : days[hover]

  return (
    <div>
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-28 w-full" role="img" aria-label={days.map((day) => `${day.day}: ${day.total}`).join(', ')} onMouseLeave={() => setHover(null)}>
        <line x1={0} x2={100} y1={40} y2={40} className="stroke-neutral-300 dark:stroke-neutral-700" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        {days.map((day, index) => {
          const height = (day.total / peak) * 38
          return (
            <g key={day.day} onMouseEnter={() => setHover(index)}>
              <rect x={index * width} y={0} width={width} height={40} fill="transparent" />
              {height > 0 ? (
                <rect x={index * width + 0.2} y={40 - height} width={Math.max(0.2, width - 0.4)} height={height} rx={0.4} className={hover === index ? 'fill-neutral-900 dark:fill-neutral-100' : 'fill-neutral-500 dark:fill-neutral-400'} />
              ) : null}
            </g>
          )
        })}
      </svg>
      <p className={`mt-1 min-h-5 text-xs tabular-nums ${muted}`} aria-live="polite">
        {shown ? `${shown.day}: ${shown.total} — ${shown.parts.map(([name, count]) => `${name} ${count}`).join(', ') || 'none'}` : 'Hover a day for its breakdown.'}
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Abuse and limits
// ---------------------------------------------------------------------------

const KIND_LABELS: Record<RefusalKind, string> = {
  rate_limited: 'Rate limited (429)',
  limiter_down: 'Limiter unavailable (503)',
  quota: 'Account full (quota)',
  ai_budget: 'AI monthly budget reached',
  ai_paused: 'AI paused for the account',
  ai_check_down: 'AI spend check unavailable',
}

function Table({ head, children, empty }: { head: string[]; children: ReactNode[]; empty: string }) {
  if (children.length === 0) return <p className={`text-sm ${muted}`}>{empty}</p>

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className={muted}>
          <tr>
            {head.map((label, index) => (
              <th key={label} className={`py-2 pr-4 font-medium ${index === head.length - 1 ? 'text-right' : ''}`}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

/** Every UTC day in the range (up to 90), so quiet days show as gaps. */
function dailyTotals(range: DateRange, byDay: LimitsPanel['byDay']) {
  const last = range.to ?? new Date().toISOString().slice(0, 10)
  const first = range.from ?? byDay[0]?.day ?? last
  const days: { day: string; total: number; parts: [string, number][] }[] = []

  for (let time = Date.parse(`${first}T00:00:00Z`); time <= Date.parse(`${last}T00:00:00Z`) && days.length < 90; time += 86_400_000) {
    const day = new Date(time).toISOString().slice(0, 10)
    const parts = byDay.filter((entry) => entry.day === day).map((entry): [string, number] => [KIND_LABELS[entry.kind] ?? entry.kind, entry.count])
    days.push({ day, total: parts.reduce((total, [, count]) => total + count, 0), parts })
  }

  return days
}

export function LimitsPanelView() {
  const [range, setRange] = useState<DateRange>(() => presetRange({ id: '30d' }))
  const params = new URLSearchParams()
  if (range.from) params.set('from', range.from)
  if (range.to) params.set('to', range.to)
  const { result, reload } = useAdminGet<LimitsPanel & { range: DateRange }>(`/api/limits${params.size ? `?${params}` : ''}`)

  return (
    <section className="space-y-4">
      <PanelTitle aside={<RangePicker range={range} onChange={setRange} />}>Abuse and limits</PanelTitle>
      <Loaded result={result} reload={reload}>
        {(body) => (
          <>
            <div className={card}>
              <h3 className="mb-1 font-medium">Refused requests by day: {body.total.toLocaleString()}</h3>
              <DayBars days={dailyTotals(range, body.byDay)} />
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className={card}>
                <h3 className="mb-2 font-medium">By limit</h3>
                <Table head={['Why', 'Where', 'Callers', 'Refused']} empty="Nothing refused in this range.">
                  {body.byBucket.map((entry) => (
                    <tr key={`${entry.kind}-${entry.bucket}`} className={row}>
                      <td className="py-2 pr-4">{KIND_LABELS[entry.kind] ?? entry.kind}</td>
                      <td className="py-2 pr-4 font-mono text-xs">{entry.bucket}</td>
                      <td className="py-2 pr-4 tabular-nums">{entry.subjects}</td>
                      <td className="py-2 text-right tabular-nums">{entry.count}</td>
                    </tr>
                  ))}
                </Table>
              </div>
              <div className={card}>
                <h3 className="mb-2 font-medium">Accounts refused most</h3>
                <Table head={['Account', 'Limits', 'Refused']} empty="No account was refused.">
                  {body.topAccounts.map((entry) => (
                    <tr key={entry.accountId} className={row}>
                      <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                        <AccountLink id={entry.accountId}>{entry.email ?? entry.accountId}</AccountLink>
                      </td>
                      <td className="py-2 pr-4 font-mono text-xs">{entry.buckets.join(', ')}</td>
                      <td className="py-2 text-right tabular-nums">{entry.count}</td>
                    </tr>
                  ))}
                </Table>
              </div>
              <div className={card}>
                <h3 className="mb-2 font-medium">Signed-out callers refused most</h3>
                <Table head={['Caller (hashed)', 'Limits', 'Refused']} empty="No signed-out caller was refused.">
                  {body.topAddresses.map((entry) => (
                    <tr key={entry.subject} className={row}>
                      <td className="py-2 pr-4 font-mono text-xs">{entry.subject}…</td>
                      <td className="py-2 pr-4 font-mono text-xs">{entry.buckets.join(', ')}</td>
                      <td className="py-2 text-right tabular-nums">{entry.count}</td>
                    </tr>
                  ))}
                </Table>
                <p className={`mt-2 text-xs ${muted}`}>A keyed hash of the address, as the limiter keeps it. The address itself is never stored.</p>
              </div>
              <div className={card}>
                <h3 className="mb-2 font-medium">Accounts at a quota now</h3>
                <Table head={['Account', 'Designs', 'Uploads']} empty="No account is at 20 designs or near 100 MB.">
                  {body.atQuota.map((entry) => (
                    <tr key={entry.accountId} className={row}>
                      <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                        <AccountLink id={entry.accountId}>{entry.email ?? entry.accountId}</AccountLink>
                      </td>
                      <td className="py-2 pr-4 tabular-nums">{entry.designs} / 20</td>
                      <td className="w-32 py-2">
                        <Bar value={share(entry.storageBytes, 104_857_600)} tone={entry.storageBytes >= 104_857_600 ? 'bad' : 'ink'} />
                        <span className={`block text-right text-xs tabular-nums ${muted}`}>{formatBytes(entry.storageBytes)}</span>
                      </td>
                    </tr>
                  ))}
                </Table>
              </div>
            </div>

            <div className={card}>
              <h3 className="mb-2 font-medium">
                Deletions: {body.deletions.accounts} {body.deletions.accounts === 1 ? 'account' : 'accounts'}, {body.deletions.designs} {body.deletions.designs === 1 ? 'design' : 'designs'}
              </h3>
              <Table head={['What', 'By', 'Held', 'When']} empty="Nothing deleted in this range.">
                {body.deletions.recent.map((entry, index) => {
                  const detail = entry.detail as { designs?: number; published?: number; accountAgeDays?: number; versions?: number; wasPublished?: boolean }
                  return (
                    <tr key={`${entry.createdAt}-${index}`} className={row}>
                      <td className="py-2 pr-4">
                        {entry.kind === 'account' ? 'Account' : <AccountLink id={entry.ownerId}>Design</AccountLink>}
                      </td>
                      <td className="py-2 pr-4">{entry.by === 'self' ? 'Its owner' : 'An operator'}</td>
                      <td className="py-2 pr-4 text-xs">
                        {entry.kind === 'account'
                          ? `${count(detail.designs ?? 0, 'design')}, ${detail.published ?? 0} live, ${count(detail.accountAgeDays ?? 0, 'day')} old`
                          : `${count(detail.versions ?? 0, 'version')}${detail.wasPublished ? ', was live' : ''}`}
                      </td>
                      <td className="py-2 text-right whitespace-nowrap">{formatDate(entry.createdAt)}</td>
                    </tr>
                  )
                })}
              </Table>
              <p className={`mt-2 text-xs ${muted}`}>Account records name no one: only how old the account was and what it held.</p>
            </div>
          </>
        )}
      </Loaded>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Signals from outside the database
// ---------------------------------------------------------------------------

function SourceCard<T>({ title, source, children }: { title: string; source: Source<T>; children: (body: T) => ReactNode }) {
  return (
    <div className={card}>
      <h3 className="mb-2 font-medium">{title}</h3>
      {source.state === 'off' ? (
        <p className={`text-sm ${muted}`}>
          Off. Set {source.needs.map((name, index) => (
            <span key={name}>
              {index ? ', ' : ''}
              <code>{name}</code>
            </span>
          ))}{' '}
          on the admin to show it.
        </p>
      ) : source.state === 'error' ? (
        <p role="alert" className="text-sm">
          <Badge tone="bad">Unreachable</Badge> {source.message}
        </p>
      ) : (
        children(source as unknown as T)
      )}
    </div>
  )
}

const CHECK_BADGES: Record<Check['state'], ReactNode> = {
  alert: <Badge tone="bad">Alert</Badge>,
  ok: <Badge tone="good">OK</Badge>,
  too_few: <Badge tone="neutral">Too few</Badge>,
  look: <Badge tone="neutral">Look</Badge>,
}

function runBadge(conclusion: string | null, status: string | null) {
  if (conclusion === 'success') return <Badge tone="good">Passed</Badge>
  if (conclusion) return <Badge tone="bad">{conclusion === 'failure' ? 'Failed' : conclusion}</Badge>
  return <Badge tone="neutral">{status ?? 'No runs'}</Badge>
}

export function SignalsSection() {
  const { result, reload } = useAdminGet<SignalsPanel>('/api/signals')

  return (
    <section className="mt-6">
      <h3 className="mb-2 font-medium">Outside signals</h3>
      <Loaded result={result} reload={reload}>
        {(signals) => (
          <div className="grid gap-4 md:grid-cols-2">
            <SourceCard title="Scheduled jobs (GitHub Actions)" source={signals.ci}>
              {({ runs }) => (
                <ul className="space-y-2 text-sm">
                  {runs.map((run) => (
                    <li key={run.workflow} className="flex flex-wrap items-center justify-between gap-2">
                      <span>{run.label}</span>
                      <span className="flex items-center gap-2">
                        {runBadge(run.conclusion, run.status)}
                        {run.link ? (
                          <a href={run.link} target="_blank" rel="noreferrer noopener" className={`underline underline-offset-2 ${muted}`}>
                            {formatDate(run.at)}
                          </a>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </SourceCard>

            <SourceCard title="Errors (Sentry, last 24 hours)" source={signals.sentry}>
              {({ issues, unresolved, events24h }) => (
                <>
                  <p className="mb-2 text-sm">
                    {events24h} events across the top {issues.length} issues{unresolved !== null ? ` · ${unresolved} unresolved in all` : ''}
                  </p>
                  <ul className="space-y-1 text-sm">
                    {issues.map((issue) => (
                      <li key={`${issue.title}-${issue.lastSeen}`} className="flex justify-between gap-3">
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          {issue.link ? (
                            <a href={issue.link} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
                              {issue.title}
                            </a>
                          ) : (
                            issue.title
                          )}
                        </span>
                        <span className={`shrink-0 tabular-nums ${muted}`}>
                          {issue.events24h} · {issue.users} people
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </SourceCard>

            <SourceCard title="Usage counts against the alert thresholds" source={signals.counters}>
              {({ checks, since }) => (
                <>
                  <ul className="space-y-1.5 text-sm">
                    {checks.map((check) => (
                      <li key={check.id} className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          {CHECK_BADGES[check.state]} {check.label}
                        </span>
                        <span className={`tabular-nums ${muted}`}>{check.detail}</span>
                      </li>
                    ))}
                  </ul>
                  <p className={`mt-2 text-xs ${muted}`}>
                    {since ? `Change since the first reading on ${since} (UTC).` : 'No earlier reading yet: these are totals since the start. Tomorrow this shows the day’s change.'} Thresholds from docs/operations.md.
                  </p>
                </>
              )}
            </SourceCard>

            <SourceCard title="Waitlist" source={signals.waitlist}>
              {({ total, undated, weeks }) => {
                const peak = Math.max(1, ...weeks.map((week) => week.joined))
                return (
                  <>
                    <p className="mb-2 text-sm">
                      <span className="text-2xl font-semibold tabular-nums">{total}</span> waiting
                      {undated ? <span className={muted}> ({undated} joined before join times were kept)</span> : null}
                    </p>
                    <ul className="space-y-1 text-sm">
                      {weeks.map((week) => (
                        <li key={week.week} className="grid grid-cols-[7rem_1fr_2rem] items-center gap-2">
                          <span className="tabular-nums">week of {week.week.slice(5)}</span>
                          <Bar value={(week.joined / peak) * 100} />
                          <span className="text-right tabular-nums">{week.joined}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )
              }}
            </SourceCard>

            <SourceCard title="Top events (PostHog, last 7 days)" source={signals.posthog}>
              {({ events }) => {
                const peak = Math.max(1, ...events.map((entry) => entry.count))
                return (
                  <ul className="space-y-1 text-sm">
                    {events.map((entry) => (
                      <li key={entry.event} className="grid grid-cols-[minmax(0,12rem)_1fr_4rem] items-center gap-2">
                        <span className="truncate font-mono text-xs" title={entry.event}>
                          {entry.event}
                        </span>
                        <Bar value={(entry.count / peak) * 100} />
                        <span className="text-right tabular-nums">{compact(entry.count)}</span>
                      </li>
                    ))}
                  </ul>
                )
              }}
            </SourceCard>
          </div>
        )}
      </Loaded>
    </section>
  )
}
