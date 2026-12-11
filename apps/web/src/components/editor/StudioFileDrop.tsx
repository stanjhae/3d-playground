import { ImagePlus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { ARTWORK_RIGHTS_COPY, artworkRightsConfirmed, confirmArtworkRights } from '../../lib/artwork-rights'
import { track } from '../../lib/assumption-events'
import { useSessionStore } from '../../lib/auth/session-store'
import { placeUpload } from '../../lib/place-upload'
import { announce, flashNotice } from '../../lib/studio-announcer'
import { ConfirmDialog } from '../ui/ConfirmDialog'

/** An image file among what is being dragged or pasted, or null. */
export function imageFileIn({ files }: { files: ArrayLike<File> | null | undefined }) {
  return Array.from(files ?? []).find((file) => file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)$/i.test(file.name)) ?? null
}

/** True while typing somewhere: a paste there is text for that field. */
function typingTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
}

/**
 * An image dropped anywhere on the studio, or pasted from the clipboard, is
 * placed on the open side, as in other editors (audit, 11 Dec). Before this
 * only the box inside the Upload tool took a file, and a file dropped on the
 * garment made the browser leave the studio to show it.
 *
 * The Upload tool's own box and the mood board handle their drops first;
 * this only takes what nothing else did. The first upload still asks the
 * rights question (`artwork-rights`).
 */
export function StudioFileDrop() {
  const ownerId = useSessionStore((state) => state.account?.userId ?? null)
  const [over, setOver] = useState(false)
  const [asking, setAsking] = useState<File | null>(null)
  const busy = useRef(false)
  const depth = useRef(0)
  const placeRef = useRef<(file: File) => Promise<void>>(async () => {})

  useEffect(() => {
    async function place(file: File) {
      if (busy.current) {
        return
      }

      busy.current = true
      announce({ message: 'Adding your image…' })

      try {
        const placed = await placeUpload({ file })

        if (placed.ok) {
          flashNotice({ message: placed.note ? `Image added. ${placed.note}` : 'Image added' })
        } else if (placed.message) {
          flashNotice({ message: placed.message })
        }
      } finally {
        busy.current = false
      }
    }

    function take(file: File) {
      if (!artworkRightsConfirmed({ ownerId })) {
        setAsking(file)
        return
      }

      void place(file)
    }

    // A drag that began in the studio (a library graphic, an upload from the
    // tray) is not a file from outside, even where the browser adds 'Files'.
    const hasFiles = (event: DragEvent) => {
      const types = Array.from(event.dataTransfer?.types ?? [])
      return types.includes('Files') && !types.some((type) => type.startsWith('application/x-flv'))
    }

    function onDragEnter(event: DragEvent) {
      if (hasFiles(event)) {
        depth.current += 1
        setOver(true)
      }
    }

    function onDragLeave(event: DragEvent) {
      if (hasFiles(event)) {
        depth.current = Math.max(0, depth.current - 1)
        setOver(depth.current > 0)
      }
    }

    function onDragOver(event: DragEvent) {
      // Always: without this the browser opens the file in place of the studio.
      if (hasFiles(event) && !event.defaultPrevented) {
        event.preventDefault()

        if (event.dataTransfer) {
          event.dataTransfer.dropEffect = 'copy'
        }
      }
    }

    function onDrop(event: DragEvent) {
      depth.current = 0
      setOver(false)

      if (!hasFiles(event) || event.defaultPrevented) {
        return
      }

      event.preventDefault()
      const file = imageFileIn({ files: event.dataTransfer?.files })

      if (file) {
        take(file)
      } else if (event.dataTransfer?.files.length) {
        flashNotice({ message: 'Only images can be added: PNG, JPEG, WebP or SVG.' })
      }
    }

    function onPaste(event: ClipboardEvent) {
      if (typingTarget(event.target) || event.defaultPrevented) {
        return
      }

      const file = imageFileIn({ files: event.clipboardData?.files })

      if (file) {
        event.preventDefault()
        take(file)
      }
    }

    // Asked from the rights dialog below.
    placeRef.current = place
    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    window.addEventListener('paste', onPaste)

    return () => {
      window.removeEventListener('dragenter', onDragEnter)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
      window.removeEventListener('paste', onPaste)
    }
  }, [ownerId])

  return (
    <>
      {over ? (
        <div
          aria-hidden
          data-testid="studio-file-drop"
          className="pointer-events-none fixed inset-0 z-[150] flex items-center justify-center bg-flv-ink/30 p-6"
        >
          <p className="inline-flex items-center gap-3 rounded-flv border-2 border-dashed border-flv-accent bg-white px-6 py-5 font-display text-lg text-flv-ink shadow-flv">
            <ImagePlus aria-hidden className="size-6 text-flv-accent" />
            Drop your image to add it to the design
          </p>
        </div>
      ) : null}
      <ConfirmDialog
        open={asking !== null}
        title={ARTWORK_RIGHTS_COPY.title}
        confirmLabel={ARTWORK_RIGHTS_COPY.confirm}
        cancelLabel={ARTWORK_RIGHTS_COPY.cancel}
        tone="plain"
        onConfirm={() => {
          const file = asking
          confirmArtworkRights({ ownerId })
          void track({ name: 'artwork_rights_confirmed' })
          setAsking(null)

          if (file) {
            void placeRef.current(file)
          }
        }}
        onCancel={() => setAsking(null)}
      >
        <p>{ARTWORK_RIGHTS_COPY.body}</p>
      </ConfirmDialog>
    </>
  )
}
