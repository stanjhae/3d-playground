/**
 * A percentage with one decimal, or null when there is nothing to divide
 * by. Shared by the server's CSV files and the browser's view, so both
 * round the same way.
 */
export function percent(part: number, whole: number) {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null
}
