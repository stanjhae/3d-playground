# Colour palette (K1), 19 Dec 2026

The shared colour control at 392 px and 1366 px, light and dark. The dark pictures were taken with the dark theme of #583 applied locally; this branch does not contain it.

| | 392 px | 1366 px |
| --- | --- | --- |
| **Compact** (the default): base, standard and recent rows | [light](phone-392-compact-light.png) · [dark](phone-392-compact-dark.png) | [light](desktop-1366-compact-light.png) · [dark](desktop-1366-compact-dark.png) |
| **Full**: tint and shade columns open | [light](phone-392-full-light.png) · [dark](phone-392-full-dark.png) | [light](desktop-1366-full-light.png) · [dark](desktop-1366-full-dark.png) |
| **More colours**: the custom picker | [light](phone-392-more-colours-light.png) · [dark](phone-392-more-colours-dark.png) | [light](desktop-1366-more-colours-light.png) · [dark](desktop-1366-more-colours-dark.png) |

In the text toolbar's popover, columns open: [1366 px, dark](desktop-1366-popover.png).

`TINTS_OPEN_BY_DEFAULT` in `apps/web/src/lib/colour-input.ts` picks which layout a new visitor sees. Either way the person's own choice is kept on their device.

To redo the columns, change a recipe in `apps/web/src/lib/colour-palette.test.ts`; the failing test prints the new colours for `colour-palette.ts`.
