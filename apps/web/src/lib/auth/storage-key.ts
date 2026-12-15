/**
 * Where the browser keeps its session (localStorage). Its own module so the
 * Vote page's boot script (`vote-boot-feed.ts`) can tell a returning account
 * from a visitor without loading the auth client.
 */
export const AUTH_STORAGE_KEY = 'flp-auth'
