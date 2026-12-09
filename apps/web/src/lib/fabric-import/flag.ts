/**
 * Whether the studio offers "Import fabric (U3M)…" (`VITE_FABRIC_IMPORT`).
 * Off unless the build sets it to `true`. `base.customFabric` is a new
 * document field, so its reader goes out first (`docs/release.md`): every
 * build from this one reads, validates and draws an imported fabric, and
 * the owner turns the writer on for beta at least 24 h after it deployed,
 * so a rollback in that window never meets a design it can't open. With
 * the flag off a design already made of an imported fabric still draws it
 * and can still take it off; only importing is hidden.
 */
export const FABRIC_IMPORT = import.meta.env?.VITE_FABRIC_IMPORT === 'true'
