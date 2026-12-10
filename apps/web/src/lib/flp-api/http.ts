/** A JSON API response that no cache keeps: shared by the API server and the routes it hands off to. */
export function json({ status, body }: { status: number; body: unknown }) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}
