import { lazy, Suspense, type RefObject } from 'react'
import type { Group } from 'three'

import type { DesignDocument } from '../../lib/design-document'
import { useLandingDemoStore } from '../../lib/landing-demo-store'

const LandingLogoCorners = lazy(() => import('./LandingLogoCorners'))

/**
 * Corner handles on the landing tee's picked logo (client clips 8 and 13),
 * in Turn mode. Their code is fetched the first time a logo is picked.
 */
export function LandingLogoHandles({ group, document }: { group: RefObject<Group | null>; document: DesignDocument }) {
  const selectedLayerId = useLandingDemoStore((state) => state.selectedLayerId)
  const drawing = useLandingDemoStore((state) => state.surfaceMode === 'draw')

  if (!selectedLayerId || drawing) {
    return null
  }

  return (
    <Suspense fallback={null}>
      <LandingLogoCorners group={group} document={document} layerId={selectedLayerId} />
    </Suspense>
  )
}
