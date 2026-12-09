import { describe, expect, test } from 'vitest'

import { findForbiddenClaim } from '../../lib/claims-patterns'
import { gradedDoneMessage } from './DownloadImage'

describe('the graded download message', () => {
  const done = 'Graded draft downloaded (DXF), a block per piece per size, 6 sizes.'

  test('says only that it downloaded when every seam matched', () => {
    expect(gradedDoneMessage({ done, seams: [], pieces: [] })).toBe(done)
  })

  test("names the seams that don't match in every size, by the pieces they join, without naming a size", () => {
    const message = gradedDoneMessage({ done, seams: ['Hood, left side to Back', 'Hood, right side to Back'], pieces: [] })
    expect(message).toBe("Graded draft downloaded, but these seams don't match in every size: Hood, left side to Back; Hood, right side to Back. The file notes which sizes.")
    expect(findForbiddenClaim({ text: message })).toBeNull()
  })

  test('names a piece a graded size breaks', () => {
    const message = gradedDoneMessage({ done, seams: [], pieces: ['Right sleeve'] })
    expect(message).toBe('Graded draft downloaded. Check these pieces in every size before cutting: Right sleeve. The file notes which sizes.')
    expect(findForbiddenClaim({ text: message })).toBeNull()
  })
})
