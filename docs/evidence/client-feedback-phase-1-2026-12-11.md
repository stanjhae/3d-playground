# Client feedback, Phase 1: what reproduced (11 Dec)

Phase 0 of the client-feedback plan, before any fix.

## Builds and settings

- **Commit:** beta runs `257e89d49789`. Its bundle has `VITE_SENTRY_RELEASE: 257e89d49789`, which is `origin/master` at the start of this work. So beta and master are the same build.
- **Other branches:** `claude/beta-audit-round-2` is already merged into `master` (its tip `1af8067f` is an ancestor), so it adds nothing beyond beta. `origin/master` had not moved by the end of this work.
- **PostHog:** `VITE_POSTHOG_KEY` is set on beta. The bundle carries a `phc_…` project key.
- **How it was reproduced:**
  - Browser pane at 392 × 850, emulated as a touch phone.
  - Locally, the dev server ran with beta's flags (`VITE_FLP_REQUIRE_AUTH`, `VITE_FLP_TRIMS`, `VITE_FLP_SKETCH`, `VITE_FLP_SHOOT`, `VITE_FLP_MATCHUPS`).
  - Touch was sent through CDP `Input.dispatchTouchEvent`, as the `chromium-touch` e2e project does.
  - Where a check needed no sign-in, it was also run on beta.

## Reproduced

| Point | Client clip | On beta | On master (local) | What was seen |
|---|---|---|---|---|
| 1.1 | Logo on the landing tee won't move; Delete sits by Smaller / Larger | yes (landing, no sign-in) | yes | A one-finger drag on a picked logo turned the tee (1.53 rad) and left the logo where it was. Remove sat in the same row as Smaller / Larger with no gap. |
| 1.2 | Can't start drawing on mobile | not tried (needs sign-in) | yes | Draw stayed on Orbit. A one-finger stroke after a two-finger turn saved nothing: the finger turned the view. |
| 1.3 | Text doesn't work on mobile | not tried (needs sign-in) | partly | A clean tap with Tap to place armed **does** place the word, which contradicts the plan's stated cause (see below). |
| 1.4 | "Drag to place" vs tap; the artwork notice covers the Flat / 3D switch | yes (copy) | copy yes; the note not seen | The wording mixed "drag" and "tap" for the same act. The "Artwork is missing…" / loading note was not seen locally, even at 6× CPU throttle. Measured from its CSS position, it overlaps the Flat / 3D switch on a phone and "Hide flat sides" on a laptop. |
| 1.5 | Keyboard shortcuts shown on a phone | not tried (needs sign-in) | yes | The command search showed 8 key badges and a "Keyboard shortcuts" entry on touch. |
| 1.6 | Smallest font still too big | not tried (needs sign-in) | yes | On the dress, 5% (the smallest allowed) read as 53.6 cm in Printed size. |
| 1.7 | Published design not under Vote or Ranking | not tried (needs a publish) | yes, by reading the code and an e2e test | Your own designs are left out of your Vote page. Ranking lists a design only after its first counted vote. A first publish is link-only by default. |

The landing check failed on beta at first only because of a race in the e2e helper: Spin was checked before the page hydrated. The fixed helper waits for the live tee first.

## Where a reproduction contradicted the plan

- **1.3: the tap itself works.** The plan says "placement on tap (pointer-up)", as if a tap did not place. A clean tap placed the word. The real failures were:
  - no feedback after Add text;
  - the "where to tap" prompt lived only in a tooltip, which a phone never shows;
  - a swipe that started on the garment also placed the word (reproduced).

  The fix places on pointer-up only for a short, still press (`isPlacementTap`). It also makes Add text the main button, with a status line, and shows the prompt on the stage.
- **1.4: the note's trigger was not reproduced locally.** Locally the artwork loads in well under the 400 ms before the note shows. On beta the likely trigger is a graphic fetched over the network that takes longer than that.

  The fix moves the note below the stage's top controls. It also waits 1.5 s before saying "Loading artwork…". An e2e test holds an image back and checks that the note overlaps no button or switch, at the default size and at 392 × 850.

## 1.6: why 5% read as 53.6 cm on the dress

- The dress front's print frame is the whole pattern frame, 121.6 × 162.4 cm, not a chest area.
- A word's Size is its letter (em) height in atlas units, while Printed size reports the word's **width**. A word of about ten letters at 5% is about 44% of 121.6 cm, which is 53.6 cm wide. Its letters are about 11 cm tall.
- The text box had a floor of 0.06 atlas units in height and 0.1 in width. So nothing under about 7% measured smaller, whatever its size.

The fix:

- text gets its own floor of 1.5%;
- an "Extra small" preset at 3%;
- box floors low enough that a small word measures its own size;
- a legibility note when the letters print under 1 cm.

At 1.5% the same ten-letter word reads 19.6 × 3.3 cm on the dress.
