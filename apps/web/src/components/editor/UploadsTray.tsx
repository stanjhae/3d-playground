import { useCallback, useEffect, useState } from 'react'

import { cn } from '../../lib/cn'
import { getAssetSources, useEditorStore } from '../../lib/editor-store'
import { type EarlierUploads, assetReadUrl, listAssets } from '../../lib/flp-api/assets'
import { chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'
import { reuseUpload } from '../../lib/uploaded-images'

type Upload = EarlierUploads['items'][number]

function uploadName({ upload }: { upload: Upload }) {
  const day = new Date(upload.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  return `Place upload from ${day}, ${upload.width} × ${upload.height} pixels`
}

/**
 * Uploads tray (Canva-style): this account's earlier uploads, to place again
 * without uploading them twice. A cloud design only, as uploads belong to
 * the account; `refreshKey` changes after each new upload so it shows first.
 */
export function UploadsTray({ refreshKey, onError }: { refreshKey: number; onError: (message: string | null) => void }) {
  const addUploadedImage = useEditorStore((state) => state.addUploadedImage)
  const [uploads, setUploads] = useState<Upload[]>([])
  const [nextBefore, setNextBefore] = useState<string | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [placing, setPlacing] = useState<string | null>(null)

  const load = useCallback(async ({ before }: { before: string | null }) => {
    setStatus('loading')
    const result = await listAssets({ before })

    if (!result.ok) {
      setStatus(result.code === 'account-changed' ? 'ready' : 'failed')
      return
    }

    setUploads((current) => (before ? [...current, ...result.data.items] : result.data.items))
    setNextBefore(result.data.nextBefore)
    setStatus('ready')
  }, [])

  useEffect(() => {
    void load({ before: null })
  }, [load, refreshKey])

  async function place({ upload }: { upload: Upload }) {
    onError(null)
    const known = getAssetSources()[upload.assetId]

    if (known) {
      addUploadedImage({ assetId: upload.assetId, aspect: upload.width / Math.max(1, upload.height), src: known })
      return
    }

    setPlacing(upload.assetId)
    // A tray left open past its signed URLs asks for a fresh one.
    const fresh = Date.now() < upload.readUrlExpiresAt ? { ok: true as const, data: upload } : await assetReadUrl({ assetId: upload.assetId })
    const result = fresh.ok ? await reuseUpload({ upload: fresh.data }) : fresh
    setPlacing(null)

    if (result.ok) {
      addUploadedImage(result.data)
    } else if (result.code !== 'account-changed') {
      onError(`Couldn’t place that upload: ${result.message}`)
    }
  }

  return (
    <section aria-label="Your uploads" className="flex flex-col gap-2">
      <p className="font-body text-xs font-medium text-flv-ink">Your uploads</p>
      {uploads.length > 0 ? (
        <ul className="grid grid-cols-4 gap-1.5">
          {uploads.map((upload) => (
            <li key={upload.assetId}>
              <button
                type="button"
                aria-label={uploadName({ upload })}
                data-tip="Place again"
                disabled={placing !== null}
                aria-busy={placing === upload.assetId}
                onClick={() => void place({ upload })}
                className={cn(
                  'flex aspect-square w-full items-center justify-center overflow-hidden rounded-md border border-flv-line bg-flv-paper p-1 hover:border-flv-accent disabled:opacity-60',
                  { 'border-flv-accent': placing === upload.assetId },
                )}
              >
                <img src={upload.readUrl} alt="" loading="lazy" decoding="async" className="max-h-full max-w-full object-contain" />
              </button>
            </li>
          ))}
        </ul>
      ) : status === 'ready' ? (
        <p className={chromeMutedClass()}>Images you upload appear here, to use again on any design.</p>
      ) : null}
      {status === 'loading' ? <p className={chromeMutedClass()}>Loading your uploads…</p> : null}
      {status === 'failed' ? (
        <p className={cn(chromeMutedClass(), 'flex items-center gap-2')}>
          Couldn’t load your uploads.
          <button type="button" className="underline" onClick={() => void load({ before: null })}>
            Try again
          </button>
        </p>
      ) : null}
      {status === 'ready' && nextBefore ? (
        <button
          type="button"
          onClick={() => void load({ before: nextBefore })}
          className={cn('min-h-11 border border-flv-line px-3 text-flv-muted hover:text-flv-accent', chromeTextClass())}
        >
          Show more uploads
        </button>
      ) : null}
    </section>
  )
}
