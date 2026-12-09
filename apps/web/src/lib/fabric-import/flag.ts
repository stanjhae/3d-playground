/**
 * Whether the studio offers "Import fabric (U3M)…" (`VITE_FABRIC_IMPORT`).
 * Off unless the build sets it to `true`; on for beta since 9 Dec. Every
 * build from the fabric-import release reads, validates and draws an
 * imported fabric whatever the flag, so with it off a design already made
 * of one still draws it and can still take it off; only importing is
 * hidden. Its rollback floor is in `docs/release.md`.
 */
export const FABRIC_IMPORT = import.meta.env?.VITE_FABRIC_IMPORT === 'true'
