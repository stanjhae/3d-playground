import { useEffect, useState } from 'react'

/**
 * Pixel sizes of the images the studio draws. Documents keep only an
 * upload's shape, not its pixels, and the bytes are already in memory as
 * object URLs, so decoding them once is cheaper than asking the server.
 */

export type NaturalSize = { width: number; height: number }

const sizes = new Map<string, Promise<NaturalSize | null>>()

export function naturalSize({ src }: { src: string }): Promise<NaturalSize | null> {
  const known = sizes.get(src)

  if (known) {
    return known
  }

  const measured = new Promise<NaturalSize | null>((resolve) => {
    const image = new Image()
    image.onload = () => resolve(image.naturalWidth > 0 ? { width: image.naturalWidth, height: image.naturalHeight } : null)
    image.onerror = () => resolve(null)
    image.src = src
  })
  sizes.set(src, measured)
  return measured
}

/** Sizes of `srcs`, filled in as each decodes; missing until then. */
export function useNaturalSizes({ srcs }: { srcs: readonly string[] }) {
  const [measured, setMeasured] = useState<Record<string, NaturalSize>>({})
  const key = srcs.join('\n')

  useEffect(() => {
    let live = true

    for (const src of key ? key.split('\n') : []) {
      void naturalSize({ src }).then((size) => {
        if (live && size) {
          setMeasured((current) => (current[src] ? current : { ...current, [src]: size }))
        }
      })
    }

    return () => {
      live = false
    }
  }, [key])

  return measured
}
