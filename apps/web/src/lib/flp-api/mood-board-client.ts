import type { MoodBoardContent, MoodBoardResponse } from '../mood-board.ts'
import { call } from './client.ts'

/**
 * Browser calls for a design's private mood board. Kept apart from
 * `mood-board.ts`, which the API server loads: `client.ts` reads the
 * browser's Supabase settings on import.
 */
const boardPath = ({ designId }: { designId: string }) => `designs/${encodeURIComponent(designId)}/mood-board`

export function getMoodBoard({ designId, fetchImpl }: { designId: string; fetchImpl?: typeof fetch }) {
  return call<MoodBoardResponse>({ path: boardPath({ designId }), fetchImpl })
}

/** Saves the whole board on top of `baseRevision`; a `conflict` carries the latest revision as `headSeq`. */
export function saveMoodBoard({
  designId,
  baseRevision,
  content,
  fetchImpl,
}: {
  designId: string
  baseRevision: number
  content: MoodBoardContent
  fetchImpl?: typeof fetch
}) {
  return call<MoodBoardResponse>({ path: boardPath({ designId }), method: 'POST', body: { baseRevision, content }, fetchImpl })
}
