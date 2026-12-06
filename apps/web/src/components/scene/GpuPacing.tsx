import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'

import { createGpuPacer, isFenceContext } from '../../lib/gpu-pacing'

/**
 * Lives inside the studio's Canvas: the frames R3F draws on its own wait
 * for the GPU to finish the one before (`gpu-pacing.ts`), so a slow GPU
 * never builds a queue that freezes the page when something next has to
 * wait for it. Only R3F's own frame is paced: a still or a publish shot
 * calls `gl.render` itself and is drawn at once, as before.
 */
export function GpuPacing() {
  const gl = useThree((state) => state.gl)
  const scene = useThree((state) => state.scene)
  const camera = useThree((state) => state.camera)
  const invalidate = useThree((state) => state.invalidate)
  // Set just before R3F's own render of a frame; any other render is someone else's.
  const loopFrame = useRef(false)

  useFrame(() => {
    loopFrame.current = true
  })

  useEffect(() => {
    const context = gl.getContext()

    if (!isFenceContext(context)) {
      return
    }

    const pacer = createGpuPacer({ context })
    const render = gl.render

    gl.render = function paced(this: typeof gl, ...args: Parameters<typeof gl.render>) {
      const own = loopFrame.current && args[0] === scene && args[1] === camera
      loopFrame.current = false

      // The GPU is still on the last frame: draw this one on the next animation frame instead.
      if (own && !pacer.ready()) {
        invalidate()
        return
      }

      render.apply(this, args)

      if (own) {
        pacer.drew()
      }
    }

    return () => {
      gl.render = render
      pacer.dispose()
    }
  }, [camera, gl, invalidate, scene])

  return null
}
