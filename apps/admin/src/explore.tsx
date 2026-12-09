import { type FormEvent, type ReactNode, useState } from 'react'

import {
  FEED_LABELS,
  describeEvent,
  designPath,
  feedPath,
  hiddenByLabel,
  operatorHid,
  searchHash,
} from './explore-view.ts'
import { AccountLink, DesignLink, Pager, Stat, Table, row, shareLink } from './insights.tsx'
import { actionLabel, formatBytes, formatUsd, share } from './insights-view.ts'
import type { Links } from './panels.tsx'
import type { AdminMatchup, CommentRow, DesignDetail, FeedEvent, SearchResults, StoragePanel, UserActivity } from './server/explore.ts'
import { type CommentState, FEED_KINDS, type FeedKind } from './server/explore-shared.ts'
import { adminPost } from './supabase.ts'
import { Badge, Loaded, PanelTitle, button, card, formatDate, input, muted, quietButton, useAdminGet } from './ui.tsx'
import { Bar } from './validation.tsx'

/**
 * The 360° views: one search over everything, one design in full, every
 * comment, a feed of what is happening across the site, matchups, storage
 * and the rest of one account's activity. Every design, account and link
 * shown links on to its own page, so an operator can walk from any record
 * to the ones around it.
 */

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
      {children}
    </a>
  )
}

function VisibilityBadge({ visibility }: { visibility: string }) {
  if (visibility === 'published') return <Badge tone="good">Published</Badge>
  if (visibility === 'unlisted') return <Badge tone="good">Link only</Badge>
  return <Badge tone="neutral">Private</Badge>
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

/** The search box above the tabs: it opens `#search/<text>`. */
export function GlobalSearch({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial)

  function submit(event: FormEvent) {
    event.preventDefault()
    if (value.trim()) window.location.hash = searchHash(value)
  }

  return (
    <form role="search" className="flex min-w-64 flex-1 gap-2 sm:max-w-md" onSubmit={submit}>
      <label className="sr-only" htmlFor="admin-search">
        Search everything
      </label>
      <input
        id="admin-search"
        className={`${input} py-1.5 text-sm`}
        type="search"
        maxLength={200}
        placeholder="Email, @handle, design, link, comment or id"
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <button className={`${button} py-1.5`}>Search</button>
    </form>
  )
}

function ResultGroup({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <div className={card}>
      <h3 className="mb-2 font-medium">
        {title} <span className={`text-sm font-normal ${muted}`}>{count}</span>
      </h3>
      {count === 0 ? <p className={`text-sm ${muted}`}>None.</p> : <ul className="space-y-1.5 text-sm">{children}</ul>}
    </div>
  )
}

export function SearchPanel({ query }: { query: string }) {
  const { result, reload } = useAdminGet<SearchResults>(`/api/search?q=${encodeURIComponent(query)}`)

  return (
    <section>
      <PanelTitle aside={<span className={`text-sm ${muted}`}>Up to 8 of each. An exact id, email, handle or link comes first.</span>}>
        <span className="[overflow-wrap:anywhere]">Search: “{query}”</span>
      </PanelTitle>
      <Loaded result={result} reload={reload}>
        {(found) => {
          const total = Object.values(found).reduce((sum, list) => sum + list.length, 0)
          return (
            <>
              {total === 0 ? <p className={`mb-4 ${muted}`}>Nothing matches. Try part of an email, a title, or paste an id or link.</p> : null}
              <div className="grid gap-4 md:grid-cols-2">
                <ResultGroup title="Accounts" count={found.users.length}>
                  {found.users.map((user) => (
                    <li key={user.id} className="[overflow-wrap:anywhere]">
                      <AccountLink id={user.id}>{user.email ?? user.id}</AccountLink>
                      <span className={muted}>
                        {user.displayName ? ` · ${user.displayName}` : ''}
                        {user.handle ? ` @${user.handle}` : ''} · joined {formatDate(user.createdAt)}
                      </span>
                    </li>
                  ))}
                </ResultGroup>
                <ResultGroup title="Designs" count={found.designs.length}>
                  {found.designs.map((design) => (
                    <li key={design.id} className="flex flex-wrap items-center gap-2 [overflow-wrap:anywhere]">
                      <DesignLink target={design.id}>{design.title}</DesignLink>
                      <VisibilityBadge visibility={design.visibility} />
                      <span className={muted}>
                        by <AccountLink id={design.ownerId}>{design.ownerEmail ?? design.ownerId}</AccountLink>
                      </span>
                    </li>
                  ))}
                </ResultGroup>
                <ResultGroup title="Publication links" count={found.publications.length}>
                  {found.publications.map((publication) => (
                    <li key={publication.slug} className="[overflow-wrap:anywhere]">
                      <DesignLink target={publication.designId ?? publication.slug}>{publication.title ?? publication.slug}</DesignLink>{' '}
                      <code className={`text-xs ${muted}`}>{publication.slug}</code> <Badge tone={publication.status === 'revoked' ? 'neutral' : 'good'}>{publication.status}</Badge>
                    </li>
                  ))}
                </ResultGroup>
                <ResultGroup title="Comments" count={found.comments.length}>
                  {found.comments.map((comment) => (
                    <li key={comment.id} className="[overflow-wrap:anywhere]">
                      “{comment.body}” {comment.hidden ? <Badge tone="neutral">Hidden</Badge> : null}
                      <span className={`block ${muted}`}>
                        <AccountLink id={comment.authorId}>{comment.authorEmail ?? comment.authorId}</AccountLink> on{' '}
                        <DesignLink target={comment.designId ?? comment.slug}>{comment.slug}</DesignLink> · {formatDate(comment.createdAt)}
                      </span>
                    </li>
                  ))}
                </ResultGroup>
                {found.matchups.length ? (
                  <ResultGroup title="Matchups" count={found.matchups.length}>
                    {found.matchups.map((matchup) => (
                      <li key={matchup.slug}>
                        <code>{matchup.slug}</code>: <DesignLink target={matchup.slugA}>{matchup.slugA}</DesignLink> vs <DesignLink target={matchup.slugB}>{matchup.slugB}</DesignLink>
                        <span className={muted}>
                          {' '}
                          by <AccountLink id={matchup.creatorId}>account</AccountLink> · {formatDate(matchup.createdAt)}
                        </span>
                      </li>
                    ))}
                  </ResultGroup>
                ) : null}
                {found.reports.length ? (
                  <ResultGroup title="Reports" count={found.reports.length}>
                    {found.reports.map((report) => (
                      <li key={report.id}>
                        <Badge tone="bad">{report.reason}</Badge> on <DesignLink target={report.designId ?? report.slug}>{report.slug}</DesignLink> · {report.status} · {formatDate(report.createdAt)}
                      </li>
                    ))}
                  </ResultGroup>
                ) : null}
              </div>
            </>
          )
        }}
      </Loaded>
    </section>
  )
}

// ---------------------------------------------------------------------------
// One design
// ---------------------------------------------------------------------------

function CommentActions({ comment, onDone }: { comment: { id: string; hiddenAt: string | null; hiddenBy: string | null }; onDone: (message: string) => void }) {
  const [busy, setBusy] = useState(false)

  async function act(action: 'hide' | 'unhide') {
    if (action === 'hide' && !window.confirm('Hide this comment for everyone? You can show it again from here.')) return
    setBusy(true)
    const done = await adminPost('/api/comments', { id: comment.id, action })
    setBusy(false)
    onDone(done.ok ? (action === 'hide' ? 'Comment hidden.' : 'Comment shown again.') : done.message)
  }

  if (!comment.hiddenAt) {
    return (
      <button type="button" className={quietButton} disabled={busy} onClick={() => act('hide')}>
        Hide
      </button>
    )
  }

  return operatorHid(comment.hiddenBy) ? (
    <button type="button" className={quietButton} disabled={busy} onClick={() => act('unhide')}>
      Show again
    </button>
  ) : null
}

function CommentBody({ comment }: { comment: { body: string; hiddenAt: string | null; hiddenBy: string | null } }) {
  return (
    <>
      <span className={`[overflow-wrap:anywhere] ${comment.hiddenAt ? 'line-through decoration-neutral-400' : ''}`}>{comment.body}</span>
      {comment.hiddenAt ? (
        <span className={`block text-xs ${muted}`}>
          Hidden {formatDate(comment.hiddenAt)} by {hiddenByLabel(comment.hiddenBy)}
        </span>
      ) : null}
    </>
  )
}

const REPORT_TONES = { open: 'bad', dismissed: 'neutral', actioned: 'good' } as const

/** Who withdrew a publication: the operator named on it, a takedown placed as it was withdrawn, or else its owner. */
function withdrawnBy(publication: NonNullable<DesignDetail['publication']>, hold: DesignDetail['hold']) {
  if (publication.revokedBy) return publication.revokedBy
  if (hold && publication.revokedAt && Math.abs(Date.parse(hold.heldAt) - Date.parse(publication.revokedAt)) < 5000) return `a takedown (${hold.heldBy})`
  return 'the owner'
}

export function DesignDetailPanel({ target, links }: { target: { id: string } | { slug: string }; links: Links }) {
  const { result, reload } = useAdminGet<DesignDetail>(designPath(target))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  function done(next: string) {
    setMessage(next)
    reload()
  }

  async function unpublish(detail: DesignDetail) {
    if (!window.confirm(`Unpublish “${detail.design.title}”? It leaves the board and its link stops working. The owner can publish it again.`)) return
    setBusy(true)
    const result = await adminPost('/api/designs', { action: 'unpublish', designId: detail.design.id })
    setBusy(false)
    done(result.ok ? 'Unpublished.' : result.message)
  }

  async function hold(detail: DesignDetail) {
    const reason = window.prompt(`Take “${detail.design.title}” down and hold its link? The owner can’t publish it again until the hold is cleared.\n\nWhy (the owner isn’t shown this):`)
    if (reason === null) return
    if (!reason.trim()) return setMessage('Say why, so the next admin knows.')
    setBusy(true)
    const result = await adminPost('/api/designs', { action: 'hold', designId: detail.design.id, reason: reason.trim().slice(0, 500) })
    setBusy(false)
    done(result.ok ? 'Taken down and held.' : result.message)
  }

  async function clearHold(slug: string) {
    if (!window.confirm('Clear the hold? The owner may publish again; nothing is republished.')) return
    setBusy(true)
    const result = await adminPost('/api/holds', { action: 'clear', slug })
    setBusy(false)
    done(result.ok ? 'Hold cleared.' : result.message)
  }

  return (
    <section className="space-y-6">
      <p className="text-sm">
        <a href="#designs" className="underline underline-offset-2">
          ← Designs
        </a>
      </p>
      {message ? (
        <p role="status" className="text-sm">
          {message}
        </p>
      ) : null}
      <Loaded result={result} reload={reload}>
        {(detail) => {
          const { design, owner, publication, hold: held, counts } = detail
          const live = publication && publication.status !== 'revoked'
          const activeHold = held && !held.clearedAt ? held : null
          const link = publication && live ? shareLink(links.siteUrl, publication.slug) : null
          return (
            <>
              <PanelTitle
                aside={
                  <div className="flex flex-wrap items-center gap-2">
                    <VisibilityBadge visibility={design.visibility} />
                    {activeHold ? <Badge tone="bad">Held</Badge> : null}
                    {counts.openReports ? <Badge tone="bad">{counts.openReports} open reports</Badge> : null}
                    {link ? <ExternalLink href={link}>View on the site</ExternalLink> : null}
                    {live ? (
                      <button type="button" className={quietButton} disabled={busy} onClick={() => unpublish(detail)}>
                        Unpublish
                      </button>
                    ) : null}
                    {publication && !activeHold ? (
                      <button type="button" className={quietButton} disabled={busy} onClick={() => hold(detail)}>
                        Take down and hold
                      </button>
                    ) : null}
                    {activeHold && publication ? (
                      <button type="button" className={quietButton} disabled={busy} onClick={() => clearHold(publication.slug)}>
                        Clear hold
                      </button>
                    ) : null}
                  </div>
                }
              >
                <span className="[overflow-wrap:anywhere]">{design.title}</span>
              </PanelTitle>

              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className={muted}>Owner</dt>
                <dd className="[overflow-wrap:anywhere]">
                  {owner ? (
                    <>
                      <AccountLink id={owner.id}>{owner.email ?? owner.id}</AccountLink>
                      {owner.handle ? <span className={muted}> @{owner.handle}</span> : null}
                    </>
                  ) : (
                    '—'
                  )}
                </dd>
                <dt className={muted}>Design id</dt>
                <dd className="font-mono text-xs [overflow-wrap:anywhere]">{design.id}</dd>
                <dt className={muted}>Description</dt>
                <dd className="[overflow-wrap:anywhere]">{design.description || '—'}</dd>
                <dt className={muted}>Started</dt>
                <dd>{formatDate(design.createdAt)}</dd>
                <dt className={muted}>Last changed</dt>
                <dd>{formatDate(design.updatedAt)}</dd>
                {design.remixedFromSlug ? (
                  <>
                    <dt className={muted}>Remix of</dt>
                    <dd>
                      <DesignLink target={design.remixedFromDesignId ?? design.remixedFromSlug}>{design.remixedFromSlug}</DesignLink>
                      {design.remixedFromSeq ? <span className={muted}> at version {design.remixedFromSeq}</span> : null}
                    </dd>
                  </>
                ) : null}
                <dt className={muted}>Publication</dt>
                <dd className="[overflow-wrap:anywhere]">
                  {publication ? (
                    <>
                      <code className="text-xs">{publication.slug}</code> · {publication.status}
                      {publication.versionSeq ? ` · version ${publication.versionSeq}` : ''} · {publication.licence}
                      {publication.allowRemix ? ' · remix allowed' : ''}
                      <span className={`block text-xs ${muted}`}>
                        {publication.publishedAt ? `Published ${formatDate(publication.publishedAt)}` : 'Never live'}
                        {publication.revokedAt ? ` · withdrawn ${formatDate(publication.revokedAt)} by ${withdrawnBy(publication, held)}` : ''}
                      </span>
                    </>
                  ) : (
                    'Never published'
                  )}
                </dd>
                {held ? (
                  <>
                    <dt className={muted}>Hold</dt>
                    <dd className="[overflow-wrap:anywhere]">
                      {held.reason}
                      <span className={`block text-xs ${muted}`}>
                        Held {formatDate(held.heldAt)} by {held.heldBy}
                        {held.clearedAt ? ` · cleared ${formatDate(held.clearedAt)} by ${held.clearedBy}` : ''}
                      </span>
                    </dd>
                  </>
                ) : null}
              </dl>

              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Stat label="Versions" value={counts.versions}>
                  <p className={`mt-1 text-xs ${muted}`}>{formatBytes(counts.versionBytes)} of history</p>
                </Stat>
                <Stat label="Votes" value={counts.votes} />
                <Stat label="Would wear" value={`${counts.wouldWear} / ${counts.wearAnswers}`} />
                <Stat label="Comments" value={counts.comments}>
                  {counts.hiddenComments ? <p className={`mt-1 text-xs ${muted}`}>{counts.hiddenComments} hidden</p> : null}
                </Stat>
                <Stat label="Colourway picks" value={counts.colourwayPicks} />
                <Stat label="This or that picks" value={counts.matchupPicks} />
                <Stat label="Head-to-head wins" value={counts.comparisonWins} />
                <Stat label="Remixes" value={counts.remixes} />
              </dl>

              <div className={card}>
                <h3 className="mb-2 font-medium">Comments, newest first</h3>
                <Table head={['Comment', 'By', 'When', '']} empty="No comments.">
                  {detail.comments.map((comment) => (
                    <tr key={comment.id} className={row}>
                      <td className="py-2 pr-4">
                        <CommentBody comment={comment} />
                      </td>
                      <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                        <AccountLink id={comment.authorId}>{comment.authorEmail ?? comment.authorId}</AccountLink>
                      </td>
                      <td className="py-2 pr-4 whitespace-nowrap">{formatDate(comment.createdAt)}</td>
                      <td className="py-2 text-right">
                        <CommentActions comment={comment} onDone={done} />
                      </td>
                    </tr>
                  ))}
                </Table>
              </div>

              <div className={card}>
                <h3 className="mb-2 font-medium">Reports, every state</h3>
                <Table head={['Reason', 'By', 'When', 'State']} empty="Never reported.">
                  {detail.reports.map((report) => (
                    <tr key={report.id} className={row}>
                      <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                        {report.reason}
                        {report.commentId ? <span className={muted}> (a comment)</span> : null}
                        {report.note ? <span className={`block text-xs ${muted}`}>“{report.note}”</span> : null}
                      </td>
                      <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                        <AccountLink id={report.reporterId}>{report.reporterEmail ?? report.reporterId ?? 'Deleted account'}</AccountLink>
                      </td>
                      <td className="py-2 pr-4 whitespace-nowrap">{formatDate(report.createdAt)}</td>
                      <td className="py-2 text-right">
                        <Badge tone={REPORT_TONES[report.status]}>{report.status}</Badge>
                        {report.resolvedBy ? <span className={`block text-xs ${muted}`}>{report.resolvedBy}</span> : null}
                      </td>
                    </tr>
                  ))}
                </Table>
                {counts.openReports ? (
                  <p className="mt-2 text-sm">
                    <a href="#reports" className="underline underline-offset-2">
                      Act on open reports in Reports
                    </a>
                  </p>
                ) : null}
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className={card}>
                  <h3 className="mb-2 font-medium">Versions, newest first</h3>
                  <Table head={['#', 'Kind', 'Size', 'Saved']} empty="No versions.">
                    {detail.versions.map((version) => (
                      <tr key={version.seq} className={row}>
                        <td className="py-2 pr-4 tabular-nums">
                          {version.seq}
                          {publication?.versionSeq === version.seq ? <span className={muted}> (live)</span> : null}
                        </td>
                        <td className="py-2 pr-4">
                          {version.kind}
                          {version.label ? <span className={muted}> “{version.label}”</span> : null}
                          {version.restoredFromSeq ? <span className={muted}> from #{version.restoredFromSeq}</span> : null}
                        </td>
                        <td className="py-2 pr-4 tabular-nums">{formatBytes(version.bytes)}</td>
                        <td className="py-2 text-right whitespace-nowrap">{formatDate(version.createdAt)}</td>
                      </tr>
                    ))}
                  </Table>
                  {counts.versions > detail.versions.length ? <p className={`mt-2 text-xs ${muted}`}>The latest {detail.versions.length} of {counts.versions}.</p> : null}
                </div>
                <div className={card}>
                  <h3 className="mb-2 font-medium">Latest votes</h3>
                  <Table head={['Voter', 'When']} empty="No votes.">
                    {detail.votes.map((vote) => (
                      <tr key={vote.voterId} className={row}>
                        <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                          <AccountLink id={vote.voterId}>{vote.email ?? vote.voterId}</AccountLink>
                        </td>
                        <td className="py-2 text-right whitespace-nowrap">{formatDate(vote.createdAt)}</td>
                      </tr>
                    ))}
                  </Table>
                </div>
                <div className={card}>
                  <h3 className="mb-2 font-medium">This or that matchups</h3>
                  <Table head={['Against', 'Picks for', 'Against it']} empty="In no matchup.">
                    {detail.matchups.map((matchup) => (
                      <tr key={matchup.slug} className={row}>
                        <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                          <DesignLink target={matchup.otherDesignId ?? matchup.otherSlug}>{matchup.otherTitle ?? matchup.otherSlug}</DesignLink>
                          <span className={`block text-xs ${muted}`}>
                            <code>{matchup.slug}</code> · {formatDate(matchup.createdAt)}
                          </span>
                        </td>
                        <td className="py-2 pr-4 tabular-nums">{matchup.picksFor}</td>
                        <td className="py-2 text-right tabular-nums">{matchup.picksAgainst}</td>
                      </tr>
                    ))}
                  </Table>
                </div>
                <div className={card}>
                  <h3 className="mb-2 font-medium">Remixes of it</h3>
                  <Table head={['Design', 'By', 'When']} empty="No remixes.">
                    {detail.remixes.map((remix) => (
                      <tr key={remix.designId} className={row}>
                        <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                          <DesignLink target={remix.designId}>{remix.title}</DesignLink>
                        </td>
                        <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                          <AccountLink id={remix.ownerId}>{remix.ownerEmail ?? remix.ownerId}</AccountLink>
                        </td>
                        <td className="py-2 text-right whitespace-nowrap">{formatDate(remix.createdAt)}</td>
                      </tr>
                    ))}
                  </Table>
                </div>
              </div>

              <div className={card}>
                <h3 className="mb-2 font-medium">What admins did to it</h3>
                <Table head={['Action', 'By', 'When']} empty="Nothing.">
                  {detail.adminActions.map((action) => (
                    <tr key={action.id} className={row}>
                      <td className="py-2 pr-4">
                        {actionLabel(action.action)}
                        {typeof action.detail.reason === 'string' ? <span className={`block text-xs ${muted}`}>{action.detail.reason}</span> : null}
                      </td>
                      <td className="py-2 pr-4 [overflow-wrap:anywhere]">{action.adminEmail ?? '—'}</td>
                      <td className="py-2 text-right whitespace-nowrap">{formatDate(action.createdAt)}</td>
                    </tr>
                  ))}
                </Table>
              </div>
            </>
          )
        }}
      </Loaded>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Comments
// ---------------------------------------------------------------------------

const STATE_LABELS: Record<CommentState, string> = { all: 'All', visible: 'Showing', hidden: 'Hidden', reported: 'Reported (open)' }

export function CommentsPanel() {
  const [state, setState] = useState<CommentState>('all')
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState('')
  const [page, setPage] = useState(1)
  const [message, setMessage] = useState<string | null>(null)
  const params = new URLSearchParams({ state, page: String(page) })
  if (query) params.set('q', query)
  const { result, reload } = useAdminGet<{ total: number; page: number; pageSize: number; comments: CommentRow[] }>(`/api/comments?${params}`)

  function submit(event: FormEvent) {
    event.preventDefault()
    setQuery(draft.trim())
    setPage(1)
  }

  return (
    <section>
      <PanelTitle aside={<span className={`text-sm ${muted}`}>Every comment, newest first. Hiding one here is logged.</span>}>Comments</PanelTitle>
      <form role="search" className="mb-4 flex flex-wrap items-end gap-3" onSubmit={submit}>
        <label className="block min-w-60 flex-1 space-y-1 text-sm">
          <span>Text or comment id</span>
          <input className={input} type="search" maxLength={200} value={draft} onChange={(event) => setDraft(event.target.value)} />
        </label>
        <label className="block space-y-1 text-sm">
          <span>Showing</span>
          <select
            className={input}
            value={state}
            onChange={(event) => {
              setState(event.target.value as CommentState)
              setPage(1)
            }}
          >
            {(Object.keys(STATE_LABELS) as CommentState[]).map((key) => (
              <option key={key} value={key}>
                {STATE_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
        <button className={button}>Search</button>
      </form>
      {message ? (
        <p role="status" className="mb-3 text-sm">
          {message}
        </p>
      ) : null}
      <Loaded result={result} reload={reload}>
        {({ total, pageSize, comments }) => (
          <>
            <Pager page={page} pageSize={pageSize} shown={comments.length} total={total} noun={['comment', 'comments']} onPage={setPage} />
            <Table head={['Comment', 'On', 'By', '']} empty={query || state !== 'all' ? 'No comments match.' : 'No comments yet.'}>
              {comments.map((comment) => (
                <tr key={comment.id} className={row}>
                  <td className="py-2 pr-4">
                    <CommentBody comment={comment} />
                    <span className={`block text-xs ${muted}`}>
                      {formatDate(comment.createdAt)}
                      {comment.openReports ? (
                        <>
                          {' · '}
                          <Badge tone="bad">{comment.openReports} open reports</Badge>
                        </>
                      ) : null}
                    </span>
                  </td>
                  <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                    <DesignLink target={comment.designId ?? comment.slug}>{comment.title ?? comment.slug}</DesignLink>
                  </td>
                  <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                    <AccountLink id={comment.authorId}>{comment.authorEmail ?? comment.authorId}</AccountLink>
                    {comment.authorHandle ? <span className={muted}> @{comment.authorHandle}</span> : null}
                  </td>
                  <td className="py-2 text-right">
                    <CommentActions
                      comment={comment}
                      onDone={(next) => {
                        setMessage(next)
                        reload()
                      }}
                    />
                  </td>
                </tr>
              ))}
            </Table>
          </>
        )}
      </Loaded>
    </section>
  )
}

// ---------------------------------------------------------------------------
// The feed
// ---------------------------------------------------------------------------

function FeedPage({ kinds, before, last, onMore }: { kinds: FeedKind[]; before: string | null; last: boolean; onMore: (next: string) => void }) {
  const { result, reload } = useAdminGet<{ events: FeedEvent[]; next: string | null }>(feedPath({ kinds, before }))

  return (
    <Loaded result={result} reload={reload}>
      {({ events, next }) => (
        <>
          {events.length === 0 && before === null ? <p className={muted}>Nothing has happened yet.</p> : null}
          <ol className="divide-y divide-neutral-200 text-sm dark:divide-neutral-800">
            {events.map((event, index) => {
              const { verb, subject, note } = describeEvent(event)
              const target = event.designId ?? event.slug
              return (
                <li key={`${event.kind}-${event.at}-${index}`} className="grid grid-cols-[11.5rem_8rem_1fr] gap-3 py-2 max-sm:grid-cols-1 max-sm:gap-0.5">
                  <time className={`whitespace-nowrap tabular-nums ${muted}`} dateTime={event.at}>
                    {formatDate(event.at)}
                  </time>
                  <span>
                    <Badge tone={event.kind === 'report' || event.kind === 'deletion' ? 'bad' : event.kind === 'admin' ? 'neutral' : 'good'}>{FEED_LABELS[event.kind]}</Badge>
                  </span>
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {event.actorId ? (
                      <AccountLink id={event.actorId}>{event.actorEmail ?? 'an account'}</AccountLink>
                    ) : event.kind === 'feedback' ? (
                      <span className={muted}>Someone signed out</span>
                    ) : event.kind === 'deletion' || event.kind === 'unpublish' ? null : (
                      <span className={muted}>A deleted account</span>
                    )}{' '}
                    {verb}{' '}
                    {subject ? <DesignLink target={target}>{event.title ?? event.slug ?? 'a design'}</DesignLink> : null}
                    {note ? <span className={`block text-xs ${muted}`}>{note}</span> : null}
                  </span>
                </li>
              )
            })}
          </ol>
          {last && next ? (
            <button type="button" className={`${quietButton} mt-3`} onClick={() => onMore(next)}>
              Older
            </button>
          ) : null}
        </>
      )}
    </Loaded>
  )
}

export function FeedPanel() {
  const [kinds, setKinds] = useState<FeedKind[]>([])
  const [pages, setPages] = useState<(string | null)[]>([null])

  function toggle(kind: FeedKind) {
    setKinds((current) => (current.includes(kind) ? current.filter((entry) => entry !== kind) : [...current, kind]))
    setPages([null])
  }

  return (
    <section>
      <PanelTitle
        aside={
          <button type="button" className={quietButton} onClick={() => setPages([null])}>
            Latest
          </button>
        }
      >
        Activity
      </PanelTitle>
      <fieldset className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <legend className={`mb-1 ${muted}`}>Only show (none ticked: everything)</legend>
        {FEED_KINDS.map((kind) => (
          <label key={kind} className="flex items-center gap-1.5">
            <input type="checkbox" checked={kinds.includes(kind)} onChange={() => toggle(kind)} />
            {FEED_LABELS[kind]}
          </label>
        ))}
      </fieldset>
      {pages.map((before, index) => (
        <FeedPage key={`${kinds.join(',')}-${before ?? 'now'}`} kinds={kinds} before={before} last={index === pages.length - 1} onMore={(next) => setPages((current) => [...current, next])} />
      ))}
      <p className={`mt-3 text-xs ${muted}`}>
        Everything the database records, newest first, 100 at a time. Saves, colourway picks and head-to-head picks are left out (Overview counts them); refused requests are in Abuse and limits.
      </p>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Matchups
// ---------------------------------------------------------------------------

function Side({ side, total }: { side: AdminMatchup['a']; total: number }) {
  return (
    <div className="min-w-0 flex-1">
      <DesignLink target={side.designId ?? side.slug}>{side.title ?? side.slug}</DesignLink>
      <div className="mt-1 flex items-center gap-2">
        <div className="flex-1">
          <Bar value={share(side.picks, total)} />
        </div>
        <span className="w-8 text-right tabular-nums">{side.picks}</span>
      </div>
    </div>
  )
}

export function MatchupsPanel() {
  const [page, setPage] = useState(1)
  const { result, reload } = useAdminGet<{ total: number; page: number; pageSize: number; matchups: AdminMatchup[] }>(`/api/matchups?page=${page}`)

  return (
    <section>
      <PanelTitle aside={<span className={`text-sm ${muted}`}>Newest first, with each side’s picks.</span>}>This or that</PanelTitle>
      <Loaded result={result} reload={reload}>
        {({ total, pageSize, matchups }) => (
          <>
            <Pager page={page} pageSize={pageSize} shown={matchups.length} total={total} noun={['matchup', 'matchups']} onPage={setPage} />
            {matchups.length === 0 ? (
              <p className={muted}>No matchups yet.</p>
            ) : (
              <ul className="space-y-2">
                {matchups.map((matchup) => {
                  const picks = matchup.a.picks + matchup.b.picks
                  return (
                    <li key={matchup.slug} className={`${card} text-sm`}>
                      <div className="flex flex-wrap gap-4 [overflow-wrap:anywhere]">
                        <Side side={matchup.a} total={picks} />
                        <span className={`self-center ${muted}`}>vs</span>
                        <Side side={matchup.b} total={picks} />
                      </div>
                      <p className={`mt-2 text-xs ${muted}`}>
                        <code>{matchup.slug}</code> · set up by <AccountLink id={matchup.creatorId}>{matchup.creatorEmail ?? matchup.creatorId}</AccountLink> · {formatDate(matchup.createdAt)} · {picks} picks
                      </p>
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
      </Loaded>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Storage (on Overview)
// ---------------------------------------------------------------------------

/** Supabase's free plan holds 1 GB of files; the bar reads against that. */
const STORAGE_PLAN_BYTES = 1024 ** 3

export function StorageSection() {
  const { result, reload } = useAdminGet<StoragePanel>('/api/storage')

  return (
    <section className="mt-6">
      <h3 className="mb-2 font-medium">Storage</h3>
      <Loaded result={result} reload={reload}>
        {(storage) => {
          const files = storage.buckets?.reduce((sum, bucket) => sum + bucket.bytes, 0) ?? null
          const ready = storage.uploads.find((entry) => entry.status === 'ready')
          return (
            <div className="grid gap-4 md:grid-cols-2">
              <dl className="grid grid-cols-2 gap-4">
                <Stat label="Files in storage" value={files === null ? '—' : formatBytes(files)}>
                  {files === null ? (
                    <p className={`mt-1 text-xs ${muted}`}>The database didn’t show Supabase’s record.</p>
                  ) : (
                    <>
                      <div className="mt-2">
                        <Bar value={share(files, STORAGE_PLAN_BYTES)} tone={files >= STORAGE_PLAN_BYTES * 0.8 ? 'bad' : 'ink'} />
                      </div>
                      <p className={`mt-1 text-xs ${muted}`}>of 1 GB (free plan)</p>
                    </>
                  )}
                </Stat>
                <Stat label="Uploads" value={ready ? formatBytes(ready.bytes) : '0 B'}>
                  <p className={`mt-1 text-xs ${muted}`}>{storage.uploads.map((entry) => `${entry.count} ${entry.status}`).join(', ') || 'none'}</p>
                </Stat>
                <Stat label="Design history" value={formatBytes(storage.versions.bytes)}>
                  <p className={`mt-1 text-xs ${muted}`}>{storage.versions.count.toLocaleString()} versions</p>
                </Stat>
                <Stat label="Renders" value={storage.renders.ready.toLocaleString()}>
                  <p className={`mt-1 text-xs ${muted}`}>
                    {storage.thumbnails} thumbnails · {storage.patternMeshes.ready} pattern meshes ({formatBytes(storage.patternMeshes.bytes)})
                  </p>
                </Stat>
              </dl>
              <div className={card}>
                <h4 className="mb-2 text-sm font-medium">Accounts holding the most uploads</h4>
                <Table head={['Account', 'Files', 'Size']} empty="No uploads yet.">
                  {storage.topAccounts.map((entry) => (
                    <tr key={entry.accountId} className={row}>
                      <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                        <AccountLink id={entry.accountId}>{entry.email ?? entry.accountId}</AccountLink>
                      </td>
                      <td className="py-2 pr-4 tabular-nums">{entry.uploads}</td>
                      <td className="py-2 text-right tabular-nums">{formatBytes(entry.bytes)}</td>
                    </tr>
                  ))}
                </Table>
                {storage.buckets?.length ? (
                  <p className={`mt-2 text-xs ${muted}`}>{storage.buckets.map((bucket) => `${bucket.bucket}: ${bucket.objects.toLocaleString()} files, ${formatBytes(bucket.bytes)}`).join(' · ')}</p>
                ) : null}
              </div>
            </div>
          )
        }}
      </Loaded>
    </section>
  )
}

// ---------------------------------------------------------------------------
// One account's activity (on its page)
// ---------------------------------------------------------------------------

export function UserActivitySection({ id }: { id: string }) {
  const { result, reload } = useAdminGet<UserActivity>(`/api/user-activity?id=${encodeURIComponent(id)}`)
  const [message, setMessage] = useState<string | null>(null)

  return (
    <section className="space-y-4">
      <h3 className="text-lg font-semibold">Activity</h3>
      {message ? (
        <p role="status" className="text-sm">
          {message}
        </p>
      ) : null}
      <Loaded result={result} reload={reload}>
        {(activity) => (
          <>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="Followers" value={activity.follows.followers}>
                <p className={`mt-1 text-xs ${muted}`}>
                  following {activity.follows.following} · profile {activity.profilePublic ? 'public' : 'private'}
                </p>
              </Stat>
              <Stat label="This or that picks" value={activity.matchupPicks}>
                <p className={`mt-1 text-xs ${muted}`}>{activity.matchups.length} matchups set up</p>
              </Stat>
              <Stat label="Would-wear answers" value={activity.wearAnswers} />
              <Stat label="Pattern meshes" value={activity.patternMeshes.count}>
                <p className={`mt-1 text-xs ${muted}`}>{formatBytes(activity.patternMeshes.bytes)}</p>
              </Stat>
            </dl>

            <div className={card}>
              <h4 className="mb-2 font-medium">Their comments</h4>
              <Table head={['Comment', 'On', 'When', '']} empty="No comments.">
                {activity.comments.map((comment) => (
                  <tr key={comment.id} className={row}>
                    <td className="py-2 pr-4">
                      <CommentBody comment={comment} />
                    </td>
                    <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                      <DesignLink target={comment.designId ?? comment.slug}>{comment.title ?? comment.slug}</DesignLink>
                    </td>
                    <td className="py-2 pr-4 whitespace-nowrap">{formatDate(comment.createdAt)}</td>
                    <td className="py-2 text-right">
                      <CommentActions
                        comment={comment}
                        onDone={(next) => {
                          setMessage(next)
                          reload()
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </Table>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className={card}>
                <h4 className="mb-2 font-medium">Votes they cast</h4>
                <Table head={['Design', 'When']} empty="No votes.">
                  {activity.votes.map((vote) => (
                    <tr key={vote.slug} className={row}>
                      <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                        <DesignLink target={vote.designId ?? vote.slug}>{vote.title ?? vote.slug}</DesignLink>
                      </td>
                      <td className="py-2 text-right whitespace-nowrap">{formatDate(vote.createdAt)}</td>
                    </tr>
                  ))}
                </Table>
              </div>
              <div className={card}>
                <h4 className="mb-2 font-medium">Uploads</h4>
                <p className={`mb-2 text-sm ${muted}`}>{activity.uploads.byStatus.map((entry) => `${entry.count} ${entry.status} (${formatBytes(entry.bytes)})`).join(', ') || 'None.'}</p>
                <Table head={['File', 'Size', 'When']} empty="No uploads.">
                  {activity.uploads.recent.map((upload) => (
                    <tr key={upload.id} className={row}>
                      <td className="py-2 pr-4">
                        {upload.mime}
                        {upload.width ? <span className={muted}> {upload.width}×{upload.height}</span> : null}
                        {upload.status !== 'ready' ? <span className={`block text-xs ${muted}`}>{upload.status}{upload.rejection ? `: ${upload.rejection}` : ''}</span> : null}
                      </td>
                      <td className="py-2 pr-4 tabular-nums">{upload.bytes === null ? '—' : formatBytes(upload.bytes)}</td>
                      <td className="py-2 text-right whitespace-nowrap">{formatDate(upload.createdAt)}</td>
                    </tr>
                  ))}
                </Table>
              </div>
              <div className={card}>
                <h4 className="mb-2 font-medium">Follows</h4>
                <Table head={['Account', 'Direction', 'When']} empty="No follows.">
                  {[
                    ...activity.follows.recentFollowers.map((entry) => ({ ...entry, direction: 'follows them' })),
                    ...activity.follows.recentFollowing.map((entry) => ({ ...entry, direction: 'they follow' })),
                  ].map((entry) => (
                    <tr key={`${entry.direction}-${entry.id}`} className={row}>
                      <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                        <AccountLink id={entry.id}>{entry.email ?? entry.id}</AccountLink>
                      </td>
                      <td className="py-2 pr-4">{entry.direction}</td>
                      <td className="py-2 text-right whitespace-nowrap">{formatDate(entry.createdAt)}</td>
                    </tr>
                  ))}
                </Table>
              </div>
              <div className={card}>
                <h4 className="mb-2 font-medium">Feedback they sent</h4>
                <Table head={['Rating', 'Message', 'When']} empty="None.">
                  {activity.feedback.map((entry) => (
                    <tr key={entry.id} className={row}>
                      <td className="py-2 pr-4 tabular-nums">{entry.rating === null ? '—' : `${entry.rating}/5`}</td>
                      <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                        {entry.message ?? '—'}
                        {entry.route ? <span className={`block text-xs ${muted}`}>{entry.route}</span> : null}
                      </td>
                      <td className="py-2 text-right whitespace-nowrap">{formatDate(entry.createdAt)}</td>
                    </tr>
                  ))}
                </Table>
              </div>
              <div className={card}>
                <h4 className="mb-2 font-medium">Refused in the last 30 days</h4>
                <Table head={['Why', 'Where', 'Times']} empty="Never refused.">
                  {activity.refusals.map((entry) => (
                    <tr key={`${entry.kind}-${entry.bucket}`} className={row}>
                      <td className="py-2 pr-4">{entry.kind}</td>
                      <td className="py-2 pr-4 font-mono text-xs">{entry.bucket}</td>
                      <td className="py-2 text-right tabular-nums">{entry.count}</td>
                    </tr>
                  ))}
                </Table>
              </div>
              <div className={card}>
                <h4 className="mb-2 font-medium">Latest AI calls</h4>
                <Table head={['Model', 'Outcome', 'Cost']} empty="No calls.">
                  {activity.ai.map((call, index) => (
                    <tr key={`${call.createdAt}-${index}`} className={row}>
                      <td className="py-2 pr-4 font-mono text-xs">{call.model}</td>
                      <td className="py-2 pr-4">
                        {call.outcome} <span className={`text-xs ${muted}`}>{formatDate(call.createdAt)}</span>
                      </td>
                      <td className="py-2 text-right tabular-nums">{formatUsd(call.costMicros)}</td>
                    </tr>
                  ))}
                </Table>
              </div>
              <div className={card}>
                <h4 className="mb-2 font-medium">Matchups they set up</h4>
                <Table head={['Matchup', 'When']} empty="None.">
                  {activity.matchups.map((matchup) => (
                    <tr key={matchup.slug} className={row}>
                      <td className="py-2 pr-4 [overflow-wrap:anywhere]">
                        <DesignLink target={matchup.slugA}>{matchup.slugA}</DesignLink> vs <DesignLink target={matchup.slugB}>{matchup.slugB}</DesignLink>
                      </td>
                      <td className="py-2 text-right whitespace-nowrap">{formatDate(matchup.createdAt)}</td>
                    </tr>
                  ))}
                </Table>
              </div>
              <div className={card}>
                <h4 className="mb-2 font-medium">Designs they deleted</h4>
                <Table head={['Versions', 'Was live', 'When']} empty="None.">
                  {activity.deletedDesigns.map((entry, index) => (
                    <tr key={`${entry.createdAt}-${index}`} className={row}>
                      <td className="py-2 pr-4 tabular-nums">{String(entry.detail.versions ?? '—')}</td>
                      <td className="py-2 pr-4">{entry.detail.wasPublished ? 'yes' : 'no'}</td>
                      <td className="py-2 text-right whitespace-nowrap">{formatDate(entry.createdAt)}</td>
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
