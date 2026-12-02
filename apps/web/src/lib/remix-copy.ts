import type { RemixLink } from './flp-api/contract'

/**
 * The words around remixing, shared by the studio and the share page so a
 * remix credits its original the same way everywhere.
 */
export const REMIX_COPY = {
  button: 'Remix',
  busy: 'Making your copy…',
  signIn: 'Sign in to remix',
  hint: 'Opens a copy in your studio. The original stays as it is.',
  gone: 'Remix of a design that’s no longer public.',
  allowLabel: 'Let others remix this design',
  allowHint: 'Signed-in visitors can open a copy in their own studio. Their copy credits you and links here.',
} as const

/** " by Ana" when the designer shows a public name; nothing when they don't. */
export function remixByline({ link }: { link: RemixLink }) {
  return link.displayName ? ` by ${link.displayName}` : ''
}

/** "1 remix" / "3 remixes". */
export function remixCount({ count }: { count: number }) {
  return `${count} ${count === 1 ? 'remix' : 'remixes'}`
}

/** Where a signed-out visitor returns after sign-in: back to the page, straight into the remix. */
export function remixReturnPath({ slug }: { slug: string }) {
  return `/s/${slug}?remix=1`
}
