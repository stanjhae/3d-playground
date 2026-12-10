import { useGLTF } from '@react-three/drei'

import { failedAssetUrl } from '../../lib/load-error'

/**
 * R3F keeps a model's failed download (`useLoader` caches the rejection),
 * so a retry would throw the same error without fetching. This forgets it,
 * and the next render downloads the model again.
 */
export function forgetFailedModel(error: unknown) {
  const url = failedAssetUrl(error)

  if (url) {
    useGLTF.clear(url)
  }
}
