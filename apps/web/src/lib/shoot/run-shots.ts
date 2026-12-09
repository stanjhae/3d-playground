import type { ShootAngle, ShootAngleId } from './shoot-presets'

export type TakenShot = { id: ShootAngleId; label: string; blob: Blob; url: string; width: number; height: number }

/**
 * Takes each angle in turn, one a frame, and keeps each as a PNG with an
 * object URL for the contact sheet. Null when `signal` aborts (the panel
 * closed mid-shoot): every URL made so far is revoked first, as nothing is
 * left to revoke them later. The stage, the encoder and the frame wait are
 * passed in, so this runs, and is tested, without a browser.
 */
export async function runShots<Picture>({
  angles,
  take,
  encode,
  nextFrame,
  onProgress,
  signal,
  size,
  createUrl = (blob) => URL.createObjectURL(blob),
  revokeUrl = (url) => URL.revokeObjectURL(url),
}: {
  angles: readonly ShootAngle[]
  /** Draws one shot (synchronously, so the stage is back as it was before anything else runs). */
  take: (angle: ShootAngle) => Picture | null
  /** The shot as a PNG; also lets go of the picture. */
  encode: (picture: Picture) => Promise<Blob | null>
  nextFrame: () => Promise<void>
  onProgress: (progress: { done: number; total: number }) => void
  signal: AbortSignal
  size: { width: number; height: number }
  createUrl?: (blob: Blob) => string
  revokeUrl?: (url: string) => void
}): Promise<TakenShot[] | null> {
  const shots: TakenShot[] = []
  const abandon = () => {
    for (const shot of shots) {
      revokeUrl(shot.url)
    }

    return null
  }

  for (const [index, angle] of angles.entries()) {
    onProgress({ done: index, total: angles.length })
    // One shot a frame: the progress paints and the stage keeps answering between shots.
    await nextFrame()

    if (signal.aborted) {
      return abandon()
    }

    const picture = take(angle)

    if (!picture) {
      continue
    }

    const blob = await encode(picture)

    if (signal.aborted) {
      return abandon()
    }

    if (blob) {
      shots.push({ id: angle.id, label: angle.label, blob, url: createUrl(blob), ...size })
    }
  }

  return shots
}
