import { useStudioAnnouncer } from '../../lib/studio-announcer'

export function StudioAnnouncer() {
  const message = useStudioAnnouncer((state) => state.message)
  const serial = useStudioAnnouncer((state) => state.serial)
  const notice = useStudioAnnouncer((state) => state.notice)
  const action = useStudioAnnouncer((state) => state.noticeAction)

  return (
    <>
      <p role="status" aria-live="polite" className="sr-only">
        {/* Keyed so a repeated message replaces the node and is read again. */}
        <span key={serial}>{message}</span>
      </p>
      {notice ? (
        // Read through the live region above; these are the same words on screen.
        <div
          data-studio-notice=""
          className={`fixed bottom-6 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-full border border-flv-line bg-white/95 px-4 py-2 font-body text-sm text-flv-ink shadow-md ${action ? '' : 'pointer-events-none'}`}
        >
          <p aria-hidden>{notice}</p>
          {action ? (
            // The one thing a notice can offer: taking back what it reports (audit, 11 Dec).
            <button
              type="button"
              className="min-h-9 shrink-0 rounded-full px-2 font-medium text-flv-accent underline-offset-2 hover:underline pointer-coarse:min-h-11"
              onClick={() => {
                action.run()
                useStudioAnnouncer.setState({ notice: null, noticeAction: null })
              }}
            >
              {action.label}
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  )
}
