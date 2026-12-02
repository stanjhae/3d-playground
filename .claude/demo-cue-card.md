# Demo cue card: 10 Nov, master `cb4d4c9`

Dry run on this build passed all eight steps (`docs/demo.md`). Below: what's set up, what looks different from the runbook, and what to do if something breaks.

## Already running (don't touch)
- Local Supabase and Mailpit: <http://127.0.0.1:54324>
- The production build of master, served at <http://localhost:4173>. My session started it; keep the Claude app open.
- The demo account was reset after the dry run and the video. Night Market share link: **<http://localhost:4173/s/e64a22cc96a24535>**
- `pnpm demo:preflight` said "Ready for the demo." after the final reset.

## Your 10 minutes before (T+45)
1. In **your** Chrome: sign in once at <http://localhost:4173/sign-in> (`demo@example.test`, code from Mailpit). Open **Studio draft** and switch **Pro tools** on in the editor's top-left, then press **Hide all hints** if a hint shows. Sign out again if you want to show sign-in live.
2. Keep a Mailpit tab open, and have a private window ready for the share link.
3. Power in, notifications off, zoom 100%, window at least 1440×900. Close other WebGL tabs and heavy apps.
4. Have `demo-fallback.webm` (repo root, recorded today on this build) open and paused in a player. Copy it to your phone too. `demo-fallback-rc6.webm` is the older backup.

## What looks different from `docs/demo.md`
| Step | On screen now |
| --- | --- |
| Header | Signed in, it shows **My Studio**, your email and **Sign out**. |
| 5 History | The new restore appears on top as **Current · From v3**. |
| 6 Publish | It took about **16 s** in the dry run. Success says **"Published version N. Anyone with the link can view it."** |
| 7 Copy link | If the browser refuses the clipboard, it says **"The link could not be copied. Select it above and copy it yourself."** Then right-click the link and copy it, or just click it. The share page has its own **Copy link**, **Make your own** and **Report this design**. |
| 8 Unpublish | Reloading shows **"This design is not available. It may have been unpublished, or the link is wrong."**, plus **Make your own**. |

Say "Stroke goes on top, as you draw it" if anyone asks why a new stroke sits above a word.

## If something breaks (more in `docs/demo.md`)
- **Page blank:** in a terminal at the repo root, run `pnpm preview --port 4173` (no rebuild).
- **Publish spins for over a minute:** reload the publish step. If it's not published, show the Night Market link above.
- **No code in Mailpit:** wait 10 s, refresh, use the newest one. A new code can be sent after 60 s.
- **Anything still broken after 30 s:** switch to `demo-fallback.webm` and narrate over it.
- **Never** run `supabase stop` or `db reset`, rebuild, or run tests during the demo.

## After the demo
Run `node scripts/demo-reset.mjs` before any rerun. I'll then put the checkout back on the A2 branch and carry on with #329.
