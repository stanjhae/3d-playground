import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Counts a request the site turned away (`public.ops_refusals`, migration
 * 20261208100000_flp_ops_records.sql), for the admin's Abuse and limits
 * view. Called after the answer is decided; it never throws and gives up
 * quickly, so a slow or broken database can't change or delay the answer
 * by much.
 */

export type RefusalKind = 'rate_limited' | 'limiter_down' | 'quota' | 'ai_budget' | 'ai_paused' | 'ai_check_down'

const RECORD_TIMEOUT_MS = 800

export async function recordRefusal({
  admin,
  kind,
  bucket,
  ownerId = null,
  subject = null,
}: {
  admin: SupabaseClient
  kind: RefusalKind
  bucket: string
  /** The signed-in account, when there is one. */
  ownerId?: string | null
  /** Otherwise `ip:<keyed hash>` from the limiter, never an address. */
  subject?: string | null
}) {
  try {
    const { error } = await admin
      .rpc('flp_record_refusal', { p_kind: kind, p_bucket: bucket.slice(0, 40), p_owner_id: ownerId, p_subject: subject })
      .abortSignal(AbortSignal.timeout(RECORD_TIMEOUT_MS))

    if (error) {
      console.error('flp refusal record failed', { kind, bucket, code: error.code })
    }
  } catch (error) {
    console.error('flp refusal record failed', { kind, bucket, message: error instanceof Error ? error.message : 'unknown' })
  }
}

/** The route a request was for, as a short label: `designs`, `designs/versions`, `public/remix`. */
export function routeLabel(parts: readonly (string | undefined)[]) {
  const [collection, , action] = parts
  return [collection, action].filter((part): part is string => Boolean(part) && /^[a-z0-9-]{1,30}$/.test(part!)).join('/') || 'unknown'
}

/** Whether an answer is a quota refusal (409 `quota_exceeded`), read from a copy. */
export async function isQuotaRefusal(response: Response) {
  if (response.status !== 409) {
    return false
  }

  try {
    const body = (await response.clone().json()) as { error?: { code?: string } }
    return body?.error?.code === 'quota_exceeded'
  } catch {
    return false
  }
}
