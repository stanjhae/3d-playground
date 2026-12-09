/**
 * Whether the studio offers "Import fabric (U3M)…" (`VITE_FABRIC_IMPORT`).
 * On unless the build sets it to `false`: beta wants it, and every build
 * that has this writer also reads and draws what it writes (reader and
 * writer in one release, `docs/release.md`). Setting it off hides the
 * import; a design already made of an imported fabric still draws it and
 * can still take it off.
 */
export const FABRIC_IMPORT = import.meta.env?.VITE_FABRIC_IMPORT !== 'false'
