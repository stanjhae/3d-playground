import { Check, Link as LinkIcon, Share2 } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'

import { track } from '../../lib/assumption-events'
import { cn } from '../../lib/cn'
import { useCopyStatus } from '../../lib/copy-text'
import { HOUSE_COPY } from '../../lib/house-copy'
import { canShareNatively, shareNatively, shareTargets } from '../../lib/share-links'
import { buttonClass } from '../ui/Button'
import { BrandGlyph } from './BrandGlyph'

/**
 * Sharing a public page: the phone's own share sheet where the browser has
 * one, Copy link, and plain links to X, WhatsApp, Pinterest and Facebook
 * (`share-links.ts`). The links are ordinary anchors that open the network
 * in a new tab; nothing from the networks loads on our page.
 *
 * `copy={false}` leaves Copy link to the caller (the studio has its own).
 */
export function ShareButtons({
  url,
  title,
  image,
  source,
  copy: withCopy = true,
  compact = false,
  lead = true,
  className,
  children,
  onShared,
}: {
  url: string
  title: string
  /** The picture Pinterest pins: the publication's share card. */
  image?: string | null
  /** Where the share started, for our own counts. */
  source: 'share_page' | 'studio' | 'profile' | 'matchup'
  copy?: boolean
  compact?: boolean
  /**
   * Whether sharing is the page's main action, in the red. A profile's
   * visitor is there to look and follow, so it passes false (MVP pass, 8 Dec).
   */
  lead?: boolean
  className?: string
  /** More actions for the first row (the share page's Make your own); the first of them leads. */
  children?: ReactNode
  /** Told each share as it happens, by the way it went (a matchup counts its own). */
  onShared?: (via: string) => void
}) {
  const { status: copyStatus, copy } = useCopyStatus()
  // Only known after mount: the server-rendered page has no navigator.
  const [native, setNative] = useState(false)
  const [nativeFailed, setNativeFailed] = useState(false)

  useEffect(() => {
    setNative(canShareNatively())
  }, [])

  // Share… leads; Copy link sits beside it. Compact (the studio, a profile) is a size smaller, still buttons.
  // A caller's own action in the first row (the share page's Make your own) leads instead, so one red button shows.
  const primaryClass = cn(buttonClass({ variant: children || !lead ? 'secondary' : 'primary' }), { 'px-4': compact })
  const secondaryClass = cn(buttonClass({ variant: 'secondary' }), { 'px-4': compact })
  // A phone shows the networks as round icons (named for screen readers), so they fit one row.
  const networkClass =
    'inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full border border-flv-ink/40 bg-white px-3 sm:px-4 font-body text-sm text-flv-ink transition-colors hover:border-flv-ink hover:bg-flv-ink hover:text-white focus-visible:border-flv-ink focus-visible:bg-flv-ink focus-visible:text-white'
  const copied = copyStatus === 'copied'

  const status = nativeFailed
    ? 'Your device couldn’t open its share options. Copy the link instead.'
    : copyStatus === 'failed'
      ? HOUSE_COPY.copyFailed
      : copyStatus === 'copied'
        ? HOUSE_COPY.linkCopied
        : ''

  return (
    <div role="group" aria-label="Share" data-testid="share-buttons" className={cn('flex flex-col gap-2', className)}>
      {native || withCopy || children ? (
        <div className="flex flex-wrap items-center gap-2">
          {children}
          {native ? (
            <button
              type="button"
              className={primaryClass}
              onClick={async () => {
                setNativeFailed(false)
                const result = await shareNatively({ url, title })

                if (result === 'shared') {
                  void track({ name: 'shared', properties: { source, via: 'device' } })
                  onShared?.('device')
                }

                setNativeFailed(result === 'failed')
              }}
            >
              <Share2 aria-hidden className="size-4" />
              Share…
            </button>
          ) : null}
          {withCopy ? (
            <button
              type="button"
              // The lead action when the device has no share sheet of its own.
              className={native ? secondaryClass : primaryClass}
              onClick={() => {
                void track({ name: 'share_link_copied', properties: { source } })
                onShared?.('copy')
                void copy(url)
              }}
            >
              {copied ? <Check aria-hidden className="size-4" /> : <LinkIcon aria-hidden className="size-4" />}
              {copied ? HOUSE_COPY.linkCopied : HOUSE_COPY.copyLink}
            </button>
          ) : null}
        </div>
      ) : null}
      <ul aria-label="Share on" className="flex flex-wrap items-center gap-2">
        <li aria-hidden className="pr-1 font-body text-sm text-flv-muted">
          Share on
        </li>
        {shareTargets({ url, title, image }).map((target) => (
          <li key={target.id}>
            <a
              href={target.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Share on ${target.label} (opens in a new tab)`}
              className={networkClass}
              onClick={() => {
                void track({ name: 'shared', properties: { source, via: target.id } })
                onShared?.(target.id)
              }}
            >
              <BrandGlyph id={target.id} className="size-4 shrink-0" />
              <span className="max-sm:sr-only">{target.label}</span>
            </a>
          </li>
        ))}
      </ul>
      {/* The Copy link button's label says "copied"; only a refusal needs words on screen. */}
      <p role="status" className={copyStatus === 'failed' || nativeFailed ? 'font-body text-xs text-flv-accent' : 'sr-only'}>
        {status}
      </p>
    </div>
  )
}
