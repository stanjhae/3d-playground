// Rules of the print space (`build-print-space.mjs`) that differ by template
// version. A table already shipped is never re-phased: saved and published
// designs on it must draw exactly as they did. A new rule applies from the
// version named here on, per template.

/**
 * Sleeves phased from the body (client, zip jacket, 19 Dec): a sleeve's
 * print heights share the body's zero (the front's lowest point) and its
 * scale, and its across is shifted so that at the top of the shoulder, where
 * the sleeve is sewn to the body, a stripe or check on the sleeve meets the
 * body's. Before, each sleeve was measured from its own middle, so its
 * stripes landed anywhere against the body's.
 */
export const SLEEVES_FROM_BODY_SINCE = Object.freeze({ coat: 2, hoodie: 2, mixed: 2, suit: 2, tailored: 2, 'tee-crew-short': 8 })

/** From which version a garment with two legs has its front and back lined up by its outer side seams alone. */
export const LEGS_SINCE = Object.freeze({ suit: 2, tailored: 2 })

export function hasLegs({ templateId, version }) {
  return version >= (LEGS_SINCE[templateId] ?? Infinity)
}

export function sleevesFollowBody({ templateId, version }) {
  const since = SLEEVES_FROM_BODY_SINCE[templateId]
  return since !== undefined && version >= since
}

/**
 * Where the sleeve meets the body at the top of the shoulder, from its own
 * triangles (atlas UVs, metres per atlas width, model-space corners): the
 * cloth within half a centimetre of the sleeve's top (its highest print v,
 * the cap) as one point, with its print u and v.
 */
export function capTop({ triangles, metresPerUv }) {
  let top = -Infinity
  for (const { uvs } of triangles) for (const [, v] of uvs) top = Math.max(top, v)
  const near = 0.005 / metresPerUv
  const sum = [0, 0, 0, 0, 0]
  let count = 0
  for (const { uvs, positions } of triangles) {
    uvs.forEach(([u, v], corner) => {
      if (v < top - near) return
      const [x, y, z] = positions[corner]
      sum[0] += x
      sum[1] += y
      sum[2] += z
      sum[3] += u
      sum[4] += v
      count += 1
    })
  }
  return { point: [sum[0] / count, sum[1] / count, sum[2] / count], u: sum[3] / count, v: sum[4] / count }
}

/**
 * The least-squares line through (x, y) pairs: height in print space as a
 * function of height on the model, along a wrapped body (exactly linear
 * there: a wrapped panel's print v is the model's height).
 */
export function fitLine(pairs) {
  const n = pairs.length
  const [sx, sy, sxx, sxy] = pairs.reduce(([a, b, c, d], [x, y]) => [a + x, b + y, c + x * x, d + x * y], [0, 0, 0, 0])
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx)
  return { slope, at: (x) => (sy - slope * sx) / n + slope * x }
}

/**
 * A sleeve's height offset and across shift under `sleevesFollowBody`:
 * `bodyHeightAt` gives the body's print height at a model height, and
 * `bodyAcrossAt` the body's across at a model point (its nearest cloth on
 * the front or back). The sleeve's cap top then reads the same height and
 * across as the body there.
 */
export function sleeveFromBody({ cap, metresPerUv, rawAcross, bodyHeightAt, bodyAcrossAt }) {
  return {
    offset: bodyHeightAt(cap.point[1]) - cap.v * metresPerUv,
    shift: bodyAcrossAt(cap.point) - rawAcross(cap.u),
  }
}

/**
 * A hood's across shift (hoodie @2), per row band: its centre-back seam, where
 * its two halves are sewn, is across 0, as the back's own middle is, so a
 * check runs on from one half to the other. `seams` gives, per band, the raw
 * across (metres) of that seam's points on this half; a band with none takes
 * its nearest neighbour's.
 */
export function hoodShifts({ seams }) {
  const means = seams.map((list) => (list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : null))
  return means.map((mean, band) => {
    if (mean !== null) return -mean
    const near = means.flatMap((value, at) => (value === null ? [] : [at])).sort((a, b) => Math.abs(a - band) - Math.abs(b - band))[0]
    return near === undefined ? 0 : -means[near]
  })
}
