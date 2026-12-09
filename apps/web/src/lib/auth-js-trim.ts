/**
 * The parts of Supabase's auth client (`@supabase/auth-js`) the browser
 * never calls, left out of the build by `browserAuthOnly` in vite.config.ts
 * (9 Dec 2026).
 *
 * The site signs in with an emailed one-time code only (`signInWithOtp`,
 * `verifyOtp`, `sign-in.tsx`) and otherwise reads, refreshes and ends the
 * session (`getSession`, `onAuthStateChange`, `refreshSession`, `signOut`).
 * Everything listed here is another way to sign in, account management the
 * site doesn't offer, MFA, recovery codes, passkeys or the OAuth server.
 * The `mfa`, `passkey` and `oauth` objects the constructor builds still
 * exist; calling into them throws "left out of this build".
 *
 * Calling a new auth method from the browser: take it off this list.
 * `auth-js-trim.test.ts` fails while browser code calls a method listed
 * here, or while a method kept calls one left out.
 */
export const GOTRUE_UNUSED_METHODS = [
  // Other ways to sign in, and the account changes the site doesn't offer.
  'signInAnonymously',
  'signUp',
  'signInWithPassword',
  'signInWithOAuth',
  'signInWithIdToken',
  'signInWithWeb3',
  'signInWithEthereum',
  'signInWithSolana',
  'signInWithSSO',
  'signInWithPasskey',
  'registerPasskey',
  'resend',
  'resetPasswordForEmail',
  'reauthenticate',
  '_reauthenticate',
  'updateUser',
  '_updateUser',
  'linkIdentity',
  'linkIdentityOAuth',
  'linkIdentityIdToken',
  'unlinkIdentity',
  'getUserIdentities',
  '_handleProviderSignIn',
  '_getUrlForProvider',
  'getClaims',
  'fetchJwk',
  // MFA and recovery codes.
  '_enroll',
  '_challenge',
  '_verify',
  '_unenroll',
  '_challengeAndVerify',
  '_listFactors',
  '_getAuthenticatorAssuranceLevel',
  '_verifyRecoveryCode',
  '_generateRecoveryCodes',
  '_regenerateRecoveryCodes',
  '_unenrollRecoveryCodes',
  '_getRecoveryCodesStatus',
  // Passkeys.
  '_verifyPasskeyRegistration',
  '_updatePasskey',
  '_deletePasskey',
  '_startPasskeyRegistration',
  '_listPasskeys',
  '_verifyPasskeyAuthentication',
  '_startPasskeyAuthentication',
  // The OAuth server.
  '_approveAuthorization',
  '_denyAuthorization',
  '_revokeOAuthGrant',
  '_getAuthorizationDetails',
  '_listOAuthGrants',
] as const

/** The admin API keeps `signOut` alone: GoTrueClient's sign-out goes through it. */
export const GOTRUE_ADMIN_UNUSED_METHODS = [
  'inviteUserByEmail',
  'generateLink',
  'createUser',
  'listUsers',
  'getUserById',
  'updateUserById',
  'deleteUser',
  '_listFactors',
  '_deleteFactor',
  '_listOAuthClients',
  '_createOAuthClient',
  '_getOAuthClient',
  '_updateOAuthClient',
  '_deleteOAuthClient',
  '_regenerateOAuthClientSecret',
  '_listCustomProviders',
  '_createCustomProvider',
  '_getCustomProvider',
  '_updateCustomProvider',
  '_deleteCustomProvider',
  '_adminListPasskeys',
  '_adminDeletePasskey',
] as const

const LEFT_OUT =
  'const flvLeftOut = (what) => () => { throw new Error(`@supabase/auth-js: ${what} is left out of this build (vite.config.ts)`) };'

function methodHead({ method }: { method: string }) {
  return new RegExp(`^    (async )?${method}\\(.*\\{\\s*$`)
}

/**
 * Where each method of a compiled auth-js class starts and ends. auth-js
 * compiles every class method to start at four spaces of indent and end
 * at the first line after it that is exactly `    }`.
 */
export function methodRange({ lines, method, file }: { lines: readonly string[]; method: string; file: string }) {
  const head = methodHead({ method })
  const starts = lines.flatMap((line, index) => (head.test(line) ? [index] : []))

  if (starts.length !== 1) {
    throw new Error(`flv-browser-auth-only: ${file} has ${starts.length} methods named ${method}; update src/lib/auth-js-trim.ts`)
  }

  const start = starts[0]!
  const end = lines.indexOf('    }', start)

  if (end < 0) {
    throw new Error(`flv-browser-auth-only: ${file}'s ${method} has no end; update src/lib/auth-js-trim.ts`)
  }

  return { start, end, isAsync: Boolean(head.exec(lines[start]!)?.[1]) }
}

/**
 * Replaces each named method's body with one that throws "left out of this
 * build", and defines `flvLeftOut` at the top. Throws if a method is
 * missing or appears twice, so an auth-js upgrade that moves things fails
 * the build rather than slipping by.
 */
export function stubAuthMethods({ code, file, methods }: { code: string; file: string; methods: readonly string[] }) {
  const lines = code.split('\n')

  for (const method of methods) {
    const { start, end, isAsync } = methodRange({ lines, method, file })
    lines.splice(start, end - start + 1, `    ${isAsync ? 'async ' : ''}${method}() { flvLeftOut('${method}')(); }`)
  }

  return `${LEFT_OUT}\n${lines.join('\n')}`
}
