import { Link, useLocation, useRouter } from '@tanstack/react-router'

import { signOut, useSessionStore } from '../../lib/auth/session-store'
import { getSupabaseClient } from '../../lib/auth/supabase-client'
import { loadedEditorStore } from '../../lib/editor-store-handle'
import { FLV_COPY } from '../../lib/flv-copy'
import { navLinkClass } from '../../lib/nav-link-class'
import { MENU_LINK_CLASS, menuLinkClass } from '../site/SiteMenu'

/**
 * Sign in, or My Studio and Sign out. `menu` lays them out as the phone
 * header menu's rows instead of the header bar's.
 */
export function AccountControl({
  studioActive = false,
  variant = 'bar',
}: { studioActive?: boolean; variant?: 'bar' | 'menu' } = {}) {
  const menu = variant === 'menu'
  const status = useSessionStore((state) => state.status)
  const email = useSessionStore((state) => state.account?.email)
  const location = useLocation()
  const router = useRouter()

  if (status === 'unavailable' || status === 'loading') {
    return null
  }

  if (status === 'signed-out') {
    return location.pathname === '/sign-in' ? null : (
      <Link
        to="/sign-in"
        search={{ returnTo: location.href }}
        className={menu ? MENU_LINK_CLASS : 'inline-flex min-h-11 items-center px-1 font-body text-sm text-flv-muted hover:text-flv-accent'}
      >
        Sign in
      </Link>
    )
  }

  return (
    <div className={menu ? 'flex flex-col font-body text-sm' : 'flex items-center gap-2 font-body text-sm'}>
      {/*
        Exact: the router otherwise counts /studio?new=true (Create's page) as
        this link's too and adds its own aria-current, marking two tabs.
      */}
      <Link
        to="/studio"
        activeOptions={{ exact: true }}
        aria-current={studioActive ? 'page' : undefined}
        className={menu ? menuLinkClass({ current: studioActive }) : navLinkClass({ active: studioActive })}
      >
        {FLV_COPY.myStudio}
      </Link>
      {menu ? (
        <>
          <Link to="/studio" hash="account" className={menuLinkClass({ current: false })}>
            Account settings
          </Link>
          <span className="truncate px-3 py-1 text-xs text-flv-muted" title={email ?? undefined}>
            {email}
          </span>
        </>
      ) : email ? (
        // The bar shows who is signed in as an initial, not the address: it
        // stays tidy and keeps the email out of screenshots and screen shares.
        // It opens the account settings too: they sit under the designs in My
        // Studio, where nothing pointed at them (audit, 11 Dec).
        <Link
          to="/studio"
          hash="account"
          data-tip="Account settings"
          className="hidden size-8 shrink-0 items-center justify-center rounded-full bg-flv-soft font-medium text-flv-accent uppercase hover:bg-flv-accent hover:text-white sm:inline-flex"
          title={`Signed in as ${email}`}
        >
          <span aria-hidden>{email.trim().charAt(0)}</span>
          <span className="sr-only">Account settings. Signed in as {email}</span>
        </Link>
      ) : null}
      <button
        type="button"
        className={menu ? MENU_LINK_CLASS : 'inline-flex min-h-11 items-center px-1 text-flv-muted hover:text-flv-accent'}
        onClick={() => {
          // From a page that needs an account (My Studio), go home first:
          // otherwise signing out on purpose ended on the sign-in form, as
          // if something had gone wrong (audit, 11 Dec).
          const leave = location.pathname.startsWith('/studio')
            ? router.navigate({ to: '/' }).catch(() => undefined)
            : Promise.resolve()

          void leave.then(() => signOut({ client: getSupabaseClient() })).then(() => {
            // An explicit sign-out leaves nothing private on screen for the
            // next person at this browser.
            loadedEditorStore()?.getState().reset()
          })
        }}
      >
        Sign out
      </button>
    </div>
  )
}
