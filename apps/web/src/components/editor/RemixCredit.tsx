import { Link } from '@tanstack/react-router'

import { useEditorStore } from '../../lib/editor-store'
import { REMIX_COPY, remixByline } from '../../lib/remix-copy'

/**
 * On a remix, the credit to the design it was copied from: its title and
 * designer, linked to its page while it is public. Once the original is
 * unpublished or deleted, only that it was a remix.
 */
export function RemixCredit() {
  const remix = useEditorStore((state) => state.cloud?.remix)

  if (!remix) {
    return null
  }

  const from = remix.from

  return (
    <p className="font-body text-xs text-flv-muted" data-testid="remix-credit">
      {from ? (
        <>
          Remix of{' '}
          <Link to="/s/$slug" params={{ slug: from.slug }} className="underline hover:text-flv-accent">
            {from.title}
          </Link>
          {remixByline({ link: from })}
        </>
      ) : (
        REMIX_COPY.gone
      )}
    </p>
  )
}
