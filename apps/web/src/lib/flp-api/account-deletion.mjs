import { listFilesUnder, removeFiles } from './storage-tree.mjs'

/**
 * Deletes one account and everything it stored (A07 #151, P1). Shared by
 * `scripts/delete-account.mjs` (an operator, by email) and
 * `DELETE /api/flp/account` (the person themself, from My Studio).
 *
 * The database cascades remove designs, history, publications, render and
 * upload rows, the profile (public name, terms acceptance) and rate-limit
 * rows. Files are not rows, so they go first: if anything fails part-way,
 * the account still exists and a rerun finishes the job. Plain JavaScript
 * so the script runs it unbuilt; types are in the .d.mts.
 */

export class AccountDeletionError extends Error {
  /** @param {'files' | 'account'} stage @param {string} message */
  constructor(stage, message) {
    super(message)
    this.name = 'AccountDeletionError'
    this.stage = stage
  }
}

/**
 * Reads what an account holds, for the deletion record. Never fails the
 * deletion: an unreadable footprint is recorded as empty.
 */
async function footprint({ admin, userId }) {
  try {
    const { data, error } = await admin.rpc('flp_account_footprint', { p_owner_id: userId })
    return !error && data && typeof data === 'object' ? data : {}
  } catch {
    return {}
  }
}

/**
 * Leaves one row in `public.deletions` naming no one: how old the account
 * was and what it held (migration 20261208100000_flp_ops_records.sql).
 * The account is already gone, so a failure is logged, never thrown.
 */
async function recordDeletion({ admin, by, detail }) {
  try {
    const { error } = await admin.from('deletions').insert({ kind: 'account', by, detail })

    if (error) {
      console.error('account deletion record failed', { code: error.code })
    }
  } catch (error) {
    console.error('account deletion record failed', { message: error instanceof Error ? error.message : String(error) })
  }
}

/** @param {{ admin: any, userId: string, by?: 'self' | 'operator' }} options */
export async function deleteAccountAndFiles({ admin, userId, by = 'self' }) {
  if (!userId) {
    throw new AccountDeletionError('account', 'no account given')
  }

  const held = await footprint({ admin, userId })
  let files

  try {
    files = await listFilesUnder({ admin, prefix: userId })
    await removeFiles({ admin, files })
  } catch (error) {
    throw new AccountDeletionError('files', error instanceof Error ? error.message : String(error))
  }

  const deleted = await admin.auth.admin.deleteUser(userId)

  if (deleted.error) {
    throw new AccountDeletionError('account', deleted.error.message)
  }

  // An upload that was already under way when the files were listed can
  // land after them. The account is gone now, so nothing new can start:
  // one more sweep catches it. A failure here leaves unreachable private
  // files that scripts/cleanup-orphans.mjs removes.
  const late = await listFilesUnder({ admin, prefix: userId })
    .then(async (rest) => {
      await removeFiles({ admin, files: rest })
      return rest.length
    })
    .catch(() => 0)

  await recordDeletion({ admin, by, detail: { ...held, files: files.length + late } })

  return { files: files.length + late }
}
