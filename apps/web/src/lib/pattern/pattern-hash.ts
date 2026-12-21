import { type ContentHash, serializeCanonicalValue, sha256Hex } from '../canonical-hash.ts'
import type { CanonicalPattern } from './pattern-document.ts'

/**
 * A pattern's identity, shared by the studio and the server: the SHA-256
 * of its stored form. A draped mesh is kept per pattern hash (and solver
 * version), so an edit that leaves the pattern alone reuses its mesh.
 */
export async function hashPattern({ pattern }: { pattern: CanonicalPattern }): Promise<ContentHash> {
  return `sha256:${await sha256Hex({ text: serializeCanonicalValue({ value: pattern }) })}`
}

/**
 * A drape's identity when a figure wears the pattern: the pattern and the
 * body it was draped on (`bodyKeyOf`), in the same form as a pattern's own
 * hash, so it is stored in the same place with no new column. A pattern's
 * own hash stays the standard drape's: what older studios look up, what
 * designs already saved have, and what publishing checks for.
 */
export async function hashWornPattern({ pattern, body }: { pattern: CanonicalPattern; body: string }): Promise<ContentHash> {
  return `sha256:${await sha256Hex({ text: serializeCanonicalValue({ value: { body, pattern } }) })}`
}
