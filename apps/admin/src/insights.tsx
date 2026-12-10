import { type ReactNode, useState } from 'react'

import { designHash } from './explore-view.ts'
import { actionLabel, aiPath, formatBytes, formatUsd, hasNextPage, pageLabel, share, userHash } from './insights-view.ts'
import type { Links } from './panels.tsx'
import type { AdminAction, AdminHold, AdminVoteFlag, AiUsage, UserDetail } from './server/panels.ts'
import type { DateRange } from './server/validation.ts'
import { adminPost } from './supabase.ts'
import { Badge, Loaded, PanelTitle, card, formatDate, muted, quietButton, useAdminGet } from './ui.tsx'
import { Bar, RangePicker } from './validation.tsx'
import { presetRange } from './validation-view.ts'

/**
 * The admin's wider view: one account in full, what the AI assist costs,
 * takedowns still in force and vote-integrity signs, and the log of what
 * admins did. Each reads one admin route; the numbers come from SQL.
 */

export const shareLink = (siteUrl: string | null, slug: string) => (siteUrl ? `${siteUrl}/s/${slug}` : null)

/** A link to one account's page in the admin. */
export function AccountLink({ id, children }: { id: string | null; children: ReactNode }) {
  return id ? (
    <a href={userHash(id)} className="underline underline-offset-2">
      {children}
    </a>
  ) : (
    <>{children}</>
  )
}

/** A link to one design's page in the admin, by id or by its publication's link. */
export function DesignLink({ target, children }: { target: string | null; children: ReactNode }) {
  return target ? (
    <a href={designHash(target)} className="underline underline-offset-2">
      {children}
    </a>
  ) : (
    <>{children}</>
  )
}

/** Previous and next, with where this page sits. */
export function Pager({
  page,
  pageSize,
  shown,
  total,
  noun,
  onPage,
}: {
  page: number
  pageSize: number
  shown: number
  total: number
  noun: [string, string]
  onPage: (page: number) => void
}) {
  const more = hasNextPage({ page, pageSize, total })

  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
      <p className={`text-sm ${muted}`}>{pageLabel({ page, pageSize, shown, total, noun })}</p>
      {page > 1 || more ? (
        <div className="flex gap-2">
          <button type="button" className={quietButton} disabled={page <= 1} onClick={() => onPage(page - 1)}>
            Previous
          </button>
          <button type="button" className={quietButton} disabled={!more} onClick={() => onPage(page + 1)}>
            Next
          </button>
        </div>
      ) : null}
    </div>
  )
}

export function Stat({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <div className={card}>
      <dt className={`text-sm ${muted}`}>{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
      {children}
    </div>
  )
}

export function Table({ head, children, empty }: { head: string[]; children: ReactNode[]; empty: string }) {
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

export const row = 'border-t border-neutral-200 dark:border-neutral-800'

// ---------------------------------------------------------------------------
// One account
// ---------------------------------------------------------------------------

export function UserDetailPanel({ id, links }: { id: string; links: Links }) {
  const { result, reload } = useAdminGet<UserDetail>(`/api/user?id=${encodeURIComponent(id)}`)

  return (
    <section className="space-y-6">
      <p className="text-sm">
        <a href="#users" className="underline underline-offset-2">
          ← Users
        </a>
      </p>
      <Loaded result={result} reload={reload}>
        {({ account, usage, designs, reportsFiled, reportsReceived, voteFlags, adminActions }) => (
          <>
            <PanelTitle aside={account.admin ? <Badge tone="neutral">Admin</Badge> : null}>
              <span className="[overflow-wrap:anywhere]">{account.email ?? account.id}</span>
            </PanelTitle>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className={muted}>Name</dt>
              <dd>
                {account.displayName ?? '—'}
                {account.handle ? <span className={muted}> @{account.handle}</span> : null}
              </dd>
              <dt className={muted}>Signed up</dt>
              <dd>{formatDate(account.createdAt)}</dd>
              <dt className={muted}>Last sign-in</dt>
              <dd>{formatDate(account.lastSignInAt)}</dd>
              <dt className={muted}>Terms</dt>
              <dd>{account.termsVersion ? `${account.termsVersion}, accepted ${formatDate(account.termsAcceptedAt)}` : 'Not accepted'}</dd>
              <dt className={muted}>Account id</dt>
              <dd className="font-mono text-xs [overflow-wrap:anywhere]">{account.id}</dd>
            </dl>

            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="Designs" value={`${usage.designs} / ${usage.designCap}`}>
                <div className="mt-2">
                  <Bar value={share(usage.designs, usage.designCap)} tone={usage.designs >= usage.designCap ? 'bad' : 'ink'} />
                </div>
              </Stat>
              <Stat label="Uploads" value={formatBytes(usage.storageBytes)}>
                <div className="mt-2">
                  <Bar value={share(usage.storageBytes, usage.storageCap)} tone={usage.storageBytes >= usage.storageCap ? 'bad' : 'ink'} />
                </div>
                <p className={`mt-1 text-xs ${muted}`}>of {formatBytes(usage.storageCap)}</p>
              </Stat>
              <Stat label="Published" value={usage.published} />
              <Stat label="AI cost" value={formatUsd(usage.aiCostMicros)}>
                <p className={`mt-1 text-xs ${muted}`}>
                  {usage.aiCalls} calls, {usage.aiRefused} refused
                </p>
              </Stat>
              <Stat label="Votes cast" value={usage.votesCast} />
              <Stat label="Votes received" value={usage.votesReceived} />
              <Stat label="Comments" value={usage.comments} />
              <Stat label="Vote flags" value={voteFlags.length} />
            </dl>

            <div className={card}>
              <h3 className="mb-2 font-medium">Designs, last changed first</h3>
              <Table head={['Title', 'Changed', 'State']} empty="No designs.">
                {designs.map((design) => {
                  const link = design.slug ? shareLink(links.siteUrl, design.slug) : null
                  return (
                    <tr key={design.id} className={row}>
                      <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                        <DesignLink target={design.id}>{design.title}</DesignLink>
                        {link ? (
                          <a className={`ml-2 text-xs underline underline-offset-2 ${muted}`} href={link} target="_blank" rel="noreferrer noopener">
                            View
                          </a>
                        ) : null}
                      </td>
                      <td className="py-2 pr-4 whitespace-nowrap">{formatDate(design.updatedAt)}</td>
                      <td className="py-2 text-right">
                        {design.visibility === 'published' ? <Badge tone="good">Published</Badge> : design.visibility === 'unlisted' ? <Badge tone="good">Link only</Badge> : <Badge tone="neutral">Private</Badge>}
                        {design.status === 'revoked' && design.revokedBy ? <span className={`block text-xs ${muted}`}>withdrawn by {design.revokedBy}</span> : null}
                      </td>
                    </tr>
                  )
                })}
              </Table>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className={card}>
                <h3 className="mb-2 font-medium">Reports against their designs</h3>
                <Table head={['Reason', 'When', 'Status']} empty="None.">
                  {reportsReceived.map((report) => (
                    <tr key={report.id} className={row}>
                      <td className="py-2 pr-4">
                        <DesignLink target={report.slug}>{report.reason}</DesignLink>
                      </td>
                      <td className="py-2 pr-4 whitespace-nowrap">{formatDate(report.createdAt)}</td>
                      <td className="py-2 text-right">{report.status}</td>
                    </tr>
                  ))}
                </Table>
              </div>
              <div className={card}>
                <h3 className="mb-2 font-medium">Reports they filed</h3>
                <Table head={['Reason', 'When', 'Status']} empty="None.">
                  {reportsFiled.map((report) => (
                    <tr key={report.id} className={row}>
                      <td className="py-2 pr-4">
                        <DesignLink target={report.slug}>{report.reason}</DesignLink>
                      </td>
                      <td className="py-2 pr-4 whitespace-nowrap">{formatDate(report.createdAt)}</td>
                      <td className="py-2 text-right">{report.status}</td>
                    </tr>
                  ))}
                </Table>
              </div>
              <div className={card}>
                <h3 className="mb-2 font-medium">Vote flags on their votes</h3>
                <Table head={['Sign', 'Detail', 'When']} empty="None.">
                  {voteFlags.map((flag) => (
                    <tr key={`${flag.slug}-${flag.flag}`} className={row}>
                      <td className="py-2 pr-4">
                        <DesignLink target={flag.slug}>{flag.flag}</DesignLink>
                      </td>
                      <td className="py-2 pr-4">{flag.detail ?? '—'}</td>
                      <td className="py-2 text-right whitespace-nowrap">{formatDate(flag.createdAt)}</td>
                    </tr>
                  ))}
                </Table>
              </div>
              <div className={card}>
                <h3 className="mb-2 font-medium">What admins did to their content</h3>
                <Table head={['Action', 'By', 'When']} empty="Nothing.">
                  {adminActions.map((action) => (
                    <tr key={action.id} className={row}>
                      <td className="py-2 pr-4">{actionLabel(action.action)}</td>
                      <td className="py-2 pr-4 [overflow-wrap:anywhere]">{action.adminEmail ?? '—'}</td>
                      <td className="py-2 text-right whitespace-nowrap">{formatDate(action.createdAt)}</td>
                    </tr>
                  ))}
                </Table>
              </div>
            </div>
          </>
        )}
      </Loaded>
    </section>
  )
}

// ---------------------------------------------------------------------------
// AI spend
// ---------------------------------------------------------------------------

export function AiPanel() {
  const [range, setRange] = useState<DateRange>(() => presetRange({ id: '30d' }))
  const { result, reload } = useAdminGet<AiUsage & { range: DateRange }>(aiPath(range))

  return (
    <section className="space-y-4">
      <PanelTitle aside={<RangePicker range={range} onChange={setRange} />}>AI spend</PanelTitle>
      <Loaded result={result} reload={reload}>
        {({ totals, days, models, top, monthMicros, budgetMicros }) => {
          const peak = Math.max(1, ...days.map((day) => day.costMicros))
          return (
            <>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Stat label="This month (UTC)" value={formatUsd(monthMicros)}>
                  {budgetMicros !== null ? (
                    <>
                      <div className="mt-2">
                        <Bar value={share(monthMicros, budgetMicros)} tone={monthMicros >= budgetMicros * 0.8 ? 'bad' : 'ink'} />
                      </div>
                      <p className={`mt-1 text-xs ${muted}`}>of {formatUsd(budgetMicros)} budget</p>
                    </>
                  ) : (
                    <p className={`mt-1 text-xs ${muted}`}>Set FLP_AI_MONTHLY_BUDGET_USD on the admin to compare</p>
                  )}
                </Stat>
                <Stat label="In range" value={formatUsd(totals.costMicros)}>
                  <p className={`mt-1 text-xs ${muted}`}>
                    {totals.calls} calls by {totals.accounts} accounts
                  </p>
                </Stat>
                <Stat label="Refused" value={totals.refused}>
                  <p className={`mt-1 text-xs ${muted}`}>of {totals.calls} calls</p>
                </Stat>
                <Stat label="Failed" value={totals.failed}>
                  <p className={`mt-1 text-xs ${muted}`}>
                    {(totals.inputTokens + totals.outputTokens).toLocaleString()} tokens in all
                  </p>
                </Stat>
              </dl>

              <div className={card}>
                <h3 className="mb-2 font-medium">Cost by day</h3>
                {days.length === 0 ? (
                  <p className={`text-sm ${muted}`}>No calls in this range.</p>
                ) : (
                  <ul className="space-y-1.5 text-sm">
                    {days.map((day) => (
                      <li key={day.day} className="grid grid-cols-[6rem_1fr_6rem] items-center gap-3">
                        <span className="tabular-nums">{day.day}</span>
                        <Bar value={(day.costMicros / peak) * 100} />
                        <span className="text-right tabular-nums">
                          {formatUsd(day.costMicros)} <span className={muted}>· {day.calls}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className={card}>
                  <h3 className="mb-2 font-medium">By model</h3>
                  <Table head={['Model', 'Calls', 'Cost']} empty="No calls.">
                    {models.map((model) => (
                      <tr key={model.model} className={row}>
                        <td className="py-2 pr-4 font-mono text-xs">{model.model}</td>
                        <td className="py-2 pr-4 tabular-nums">{model.calls}</td>
                        <td className="py-2 text-right tabular-nums">{formatUsd(model.costMicros)}</td>
                      </tr>
                    ))}
                  </Table>
                </div>
                <div className={card}>
                  <h3 className="mb-2 font-medium">Costliest accounts</h3>
                  <Table head={['Account', 'Calls', 'Cost']} empty="No calls.">
                    {top.map((entry) => (
                      <tr key={entry.accountId ?? 'deleted'} className={row}>
                        <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                          <AccountLink id={entry.accountId}>{entry.email ?? (entry.accountId ? entry.accountId : 'Deleted accounts')}</AccountLink>
                        </td>
                        <td className="py-2 pr-4 tabular-nums">
                          {entry.calls}
                          {entry.refused ? <span className={muted}> ({entry.refused} refused)</span> : null}
                        </td>
                        <td className="py-2 text-right tabular-nums">{formatUsd(entry.costMicros)}</td>
                      </tr>
                    ))}
                  </Table>
                </div>
              </div>
              <p className={`text-xs ${muted}`}>Calls turned away before reaching Claude (over budget or rate-limited) aren’t recorded yet.</p>
            </>
          )
        }}
      </Loaded>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Holds and vote signs
// ---------------------------------------------------------------------------

export function ModerationPanel({ links }: { links: Links }) {
  const holds = useAdminGet<{ holds: AdminHold[] }>('/api/holds')
  const votes = useAdminGet<{ flags: AdminVoteFlag[] }>('/api/votes')
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  async function clear(hold: AdminHold) {
    if (!window.confirm(`Clear the hold on “${hold.title ?? hold.slug}”? The owner may publish it again; nothing is republished.`)) return
    setBusy(hold.slug)
    const done = await adminPost('/api/holds', { action: 'clear', slug: hold.slug })
    setBusy(null)
    setMessage(done.ok ? `Cleared the hold on “${hold.title ?? hold.slug}”.` : done.message)
    holds.reload()
  }

  return (
    <section className="space-y-6">
      <div>
        <PanelTitle aside={<span className={`text-sm ${muted}`}>Takedowns still in force. The owner can’t publish these again until cleared.</span>}>Holds</PanelTitle>
        {message ? <p role="status" className="mb-3 text-sm">{message}</p> : null}
        <Loaded result={holds.result} reload={holds.reload}>
          {({ holds: list }) =>
            list.length === 0 ? (
              <p className={muted}>No holds.</p>
            ) : (
              <ul className="space-y-2">
                {list.map((hold) => {
                  const link = shareLink(links.siteUrl, hold.slug)
                  return (
                    <li key={hold.slug} className={card}>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1 text-sm">
                          <p className="font-medium [overflow-wrap:anywhere]">
                            <DesignLink target={hold.slug}>{hold.title ?? hold.slug}</DesignLink>
                          </p>
                          <p className="[overflow-wrap:anywhere]">{hold.reason}</p>
                          <p className={muted}>
                            Held {formatDate(hold.heldAt)} by {hold.heldBy} · owner <AccountLink id={hold.ownerId}>{hold.ownerEmail ?? hold.ownerId ?? '—'}</AccountLink>
                            {link ? (
                              <>
                                {' · '}
                                <a href={link} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
                                  View
                                </a>
                              </>
                            ) : null}
                          </p>
                        </div>
                        <button type="button" className={quietButton} disabled={busy === hold.slug} onClick={() => clear(hold)}>
                          Clear hold
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )
          }
        </Loaded>
      </div>

      <div>
        <PanelTitle aside={<span className={`text-sm ${muted}`}>Signs, not proof: a sign doesn’t remove the vote.</span>}>Vote signs</PanelTitle>
        <Loaded result={votes.result} reload={votes.reload}>
          {({ flags }) => (
            <Table head={['Voter', 'Design', 'Sign', 'When']} empty="No vote signs.">
              {flags.map((flag) => (
                <tr key={`${flag.slug}-${flag.voterId}-${flag.flag}`} className={row}>
                  <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                    <AccountLink id={flag.voterId}>{flag.voterEmail ?? flag.voterId}</AccountLink>
                  </td>
                  <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                    <DesignLink target={flag.slug}>{flag.title ?? flag.slug}</DesignLink>
                  </td>
                  <td className="py-2 pr-4">
                    {flag.flag}
                    {flag.detail ? <span className={`block text-xs ${muted}`}>{flag.detail}</span> : null}
                  </td>
                  <td className="py-2 text-right whitespace-nowrap">{formatDate(flag.createdAt)}</td>
                </tr>
              ))}
            </Table>
          )}
        </Loaded>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// The admin log
// ---------------------------------------------------------------------------

function describeTarget(action: AdminAction) {
  if (action.action === 'export') {
    const { from, to } = action.detail as { from?: string | null; to?: string | null }
    return `${action.targetId} · ${from ?? 'start'} to ${to ?? 'now'}`
  }

  return action.targetId ?? '—'
}

export function ActivityLogPanel() {
  const [page, setPage] = useState(1)
  const { result, reload } = useAdminGet<{ total: number; page: number; pageSize: number; actions: AdminAction[] }>(`/api/audit?page=${page}`)

  return (
    <section>
      <PanelTitle aside={<span className={`text-sm ${muted}`}>Every admin write and CSV download. Nobody can edit or delete it.</span>}>Activity log</PanelTitle>
      <Loaded result={result} reload={reload}>
        {({ total, pageSize, actions }) => (
          <>
            <Pager page={page} pageSize={pageSize} shown={actions.length} total={total} noun={['entry', 'entries']} onPage={setPage} />
            <Table head={['When', 'Admin', 'Action', 'Target']} empty="Nothing yet.">
              {actions.map((action) => {
                const ownerId = typeof action.detail.ownerId === 'string' ? action.detail.ownerId : null
                return (
                  <tr key={action.id} className={row}>
                    <td className="py-2 pr-4 whitespace-nowrap">{formatDate(action.createdAt)}</td>
                    <td className="py-2 pr-4 [overflow-wrap:anywhere]">{action.adminEmail ?? '—'}</td>
                    <td className="py-2 pr-4">{actionLabel(action.action)}</td>
                    <td className="py-2 text-right font-mono text-xs [overflow-wrap:anywhere]">
                      {action.targetType === 'design' || action.targetType === 'publication' ? (
                        <DesignLink target={action.targetId}>{describeTarget(action)}</DesignLink>
                      ) : (
                        describeTarget(action)
                      )}
                      {typeof action.detail.reason === 'string' ? <span className="block font-sans">{action.detail.reason}</span> : null}
                      {ownerId ? (
                        <span className="block font-sans">
                          <AccountLink id={ownerId}>owner</AccountLink>
                        </span>
                      ) : null}
                    </td>
                  </tr>
                )
              })}
            </Table>
          </>
        )}
      </Loaded>
    </section>
  )
}
