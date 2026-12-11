# Claims audit: landing, legacy concepts and pitch claims (V04 #199)

This is the engineering half of #199. It maps each of the 11 founder mockups, and every claim a visitor can see on the site, to one of four states:

- **Working:** the alpha does this, and there is a file, route or test to show it.
- **Concept:** shown only with a nearby "Concept preview" label (`ConceptPreviewBadge`).
- **Hidden:** shown only with `VITE_FLP_CONCEPT=true` (`CONCEPT_FEATURES`, `src/lib/concept-flags.ts`), which is off wherever the alpha runs, so no visitor sees it.
- **Removed:** a claim with no evidence, deleted.

The product owner gives final acceptance. #138 (asset rights) and #198 (product decisions and brand) still block #199, so this document doesn't close it. The questions still open are at the end.

**Audited:** `master` at `06e6c4c`, 11 Nov 2026, with `VITE_FLP_CONCEPT` off and sign-in required, as on beta. The first audit (1 Nov, `4631c16`) is in the history of this file. The copy fixes listed under "Changed on 11 Nov" are in the same PR as this document.

## How the site is gated

- **The landing** (`src/routes/index.tsx`) is public. Since the 12 Nov rebuild it has no concept-only sections; only the Community nav link still depends on `VITE_FLP_CONCEPT`. Before that it depended on the flag: With the flag off, these don't render: the Community nav link and `#community` section, the Vote stage chip and its sample ranking, the Coming soon section (model shoot, video), the Gradient pattern, non-tee silhouettes, and the Share stage's sample stills. What remains of the concepts carries a visible badge.
- **The studio** (`/create`, `/studio`) and pages behind sign-in need an account wherever Supabase is configured, and the terms are accepted once before them (`TermsGate`). The flag also hides non-tee garments and sample sizes in the studio (`SilhouetteSwitch.tsx`). The studio contains no marketing copy: no counts, offers or waitlist.
- **Guest-era pages:** `/vote` and `/look/*` show "Not part of this alpha" when sign-in is required (`NotInAlpha.tsx`). The server refuses new guest looks, and guest votes answer 410 (V1). Voting is one vote per account, on a shared design's page.
- **Pinned by tests:**
  - `e2e/claims.spec.ts` reads every landing section (FAQ answers open), sign-in, `/vote`, each studio step, the shared page and `/privacy`, including visible field values. It fails on measurements, sizes, fabric weights, production readiness, traction counts, early or free access, the old name, "oversized", "voting comes later" and sample creators, and on any image from `/stills/`.
  - `src/lib/brand-name.test.ts` keeps the old name out of the code, the auth config and the sign-in email, and pins the email's code expiry.

## The 11 mockups

The mockups are `IMG-20260915-WA00xx.jpg`, supplied by the founder (S10 in #125). The "PRD treatment" column quotes #125 §17. A mockup establishes a design idea, not an implementation commitment.

| Mockup | Signal | PRD treatment | State | Evidence |
| --- | --- | --- | --- | --- |
| WA0000 | Draw, suggestions, live garment preview | One canonical editor. Drawing and 3D work. Curated graphics are labelled Graphics, not AI. | **Working** | Studio draw → 3D: `e2e/journey.spec.ts`, `e2e/render-idle.spec.ts`. The landing hero pad and graphics write to one document (`LandingHero.tsx`). Both the landing and the studio call the panel **Graphics** (`FLV_COPY.suggestionsTitle`, `GraphicLibrary.tsx`). The studio's still carries a concept badge though it works (the hero's was removed on 18 Nov); see R1. |
| WA0001 | Garment selection and details | One cleared T-shirt. Extra categories deferred. No fabric-weight or size claims. | **Working** (tee); others **hidden** | The tee is the only canonical garment (`isCanonicalGarment`). The landing's Select stage lists only categories with a studio garment, so Tops → Tee (`landing-demo.ts`, `showsGarmentInStudio`). Sample sizes are hidden. Garment asset rights: #138. |
| WA0003 | Base color, patterns, material finish | Solid, stripes, check with controlled colors. One credible material preset. | **Working** (color, solid/stripes/check); finish and texture **concept**; gradient **hidden** | `BASE_KINDS = ['solid','stripes','check']` (`canonical-document.ts`); `e2e/visual-matrix.spec.ts`. The landing's Finish, Texture and Material details carry badges. |
| WA0008 | Four-sided drawing | Front, back, both sleeves. Brush, eraser, undo. One canvas with a persistent preview. | **Working** | Four panels (`garments.ts`); `e2e/journey.spec.ts`, `panel-uv.test.ts`, `editor-history.test.ts`; `docs/demo.md` step 4. The landing pad paints the front only; the four-sided claim refers to the studio. |
| WA0010 | Precise placement, graphic library | Text, graphics, layers and numeric transforms. Embroidery, seam wrapping, stitching and manufacturer units deferred. | **Working** | Numeric position and size: `e2e/transform-fields.spec.ts`. Layers, restacking, locks, flips and snapping: `layer-list.test.ts`, `reorder-colour.test.ts`, `locks-writer.test.ts`, `flip-writer.test.ts`, `panel-snap.test.ts`. No embroidery, stitching or centimetre placement appears anywhere. |
| WA0012 | Draw, then refine, then inspect | Tools and views of one document. Pattern reshapes the garment's real pieces (a regular feature since 4 Dec), and an AI suggestion can propose pattern edits from a sketch. The AI suggestion is behind owner flags and is off. No AI draws or designs a garment. | **Working** (Pattern on, AI off) | Tools are views over one canonical document (`docs/canonical-document.md`). The AI suggestion needs `VITE_AI_ASSIST` and `FLP_AI_ASSIST`, returns only bounded pattern edits (`src/lib/flp-api/ai-sketch.ts`), and applies them only when you choose Apply. Before it is turned on for anyone: a monthly spending cap and a per-account refusal pause (`FLP_AI_MONTHLY_BUDGET_USD`, `FLP_AI_REFUSAL_LIMIT`, cost recorded in `public.ai_usage`), the designer's words passed to Claude as tagged data, and notes shown as plain text with links and markup removed. "Start from a sketch (beta)" in My Studio (`ai-start.ts`, `POST /api/flp/ai/start`) has Claude pick one of the studio's own starting garments and return the same bounded edits, under the same switches, limits and moderation; it never draws a pattern. The site makes no AI claim beyond those two "(beta)" labels; any landing or pitch claim about AI needs its own row here first. `claims-patterns.ts` refuses "AI-designed" style claims. |
| WA0015 | Avatar measurements, realistic fit | Future fit exploration. No measurement-driven accuracy or simulation claim. | **Concept** | The landing's Preview stage says "3D try-on preview" with a badge and "Visual fit simulation — not production sizing." No measurements are shown. Try-on in the studio is opt-in, and published pictures never show the figure. Public pages say "Creator-supplied preview, not a certified fit or manufacturing render" (`PUBLIC_PREVIEW_DISCLAIMER`). |
| WA0017 | AI model-shoot presets and results | A conditional downstream still-image experiment. | **Hidden** | The Coming soon section doesn't render with the flag off. With it on, it says "Live generation is not built yet" (`LandingSoon.tsx`). No AI service exists. Rights to `public/stills/*`: #138. The virtual shoot (FLV2-09 pilot, `VITE_FLP_SHOOT`, off) is a different thing: renders of the studio's own scene, labelled as renders, no AI (see Other pages). |
| WA0019 | Runway/video studio | Future pipeline. Any sample clip is illustrative. | **Hidden** | As WA0017. With the flag on: "Motion generation is not built yet". No video exists. |
| WA0022 | Personal work, draft save, publishing, visibility | Account workspace, private by default, a public link to a chosen version. Comments on shared designs and a Following list of designers you follow are on beta (17 Nov, `docs/decisions.md`); no remix rights. | **Working** | `e2e/journey.spec.ts` (create → save → publish → view signed out → unpublish → delete), `e2e/isolation.spec.ts`, My Studio (`e2e/my-studio.spec.ts`). The landing's Share stage is a badged sample: its visibility choice is **Private / Published by link**, matching the real model, and its button reads "Publish from My Studio". |
| WA0028 | Discovery and rankings | A separate concept phase. No live rankings and no traction inferred. | **Working** (votes and rankings) | Real voting: one vote per account on a shared design (`VoteButton.tsx`, `publication_votes` primary key, `votes.integration.test.ts`). The count is read from the database, never claimed. Rankings on `/ranking` are built only from counted account votes, and `/vote` is a discovery feed that lists designs with fewest recent votes first (`flp_vote_feed`) (`flp_board_ranked`, by period and garment; see `docs/abuse.md` for what counts). The landing's sample "Top designs" is hidden; with the flag on it says "Sample ranking from the legacy guest board. Not live traction." |

## Every visible claim

Listed top to bottom, as a visitor sees them with the flag off. Copy lives in `src/lib/flv-copy.ts` unless another file is named.

### Landing (rebuilt 12 Nov 2026)

All landing copy is in `src/lib/landing-copy.ts`; the live page (`src/routes/index.tsx`) and the prerendered HTML (`src/prerender/landing.tsx`, written into `dist/index.html` by `scripts/prerender-landing.mjs`) render the same components. The prerender refuses to write a page that matches the forbidden claims (`src/lib/claims-patterns.ts`, shared with `e2e/claims.spec.ts`), and `src/lib/landing.test.ts` checks every string. Blocks marked `data-claim="concept"` must carry the Concept preview badge, which both tests check. Since 11 Dec the landing has none: the last, the Features Graphics card, was working, so its badge went, and the tests now also check that no working block wears one.

#### Header and footer (`src/components/site/LandingHeader.tsx`, `src/components/landing/LandingFooter.tsx`)

| Claim | State | Evidence |
| --- | --- | --- |
| Brand "FLV / Fashion Leader Vote" | Working | One name across pages (Q1). |
| Nav: How it works, Features, Voting, FAQ | Working | Anchors on the same page. |
| "Sign in", or "My Studio" when signed in; "Start creating" | Working | Start creating opens My Studio, through sign-in when signed out. |
| Footer: tagline, section links, Start creating, Join the waitlist, Privacy, Terms, Contact, Credits; "Fashion Leader Vote is an early alpha." | Working | Credits is `/third-party-notices.txt`. Other pages keep the slim `SiteFooter`. |

#### Hero (`LandingSections.tsx` → `LandingHeroSection`, `HeroStage.tsx`, `HeroToolDock.tsx`)

| Claim | State | Evidence |
| --- | --- | --- |
| "3D T-shirt studio · Early alpha" | Working | |
| "Sketch it. See it in 3D. Put it to the vote." | Working | Drawing and 3D: WA0008. Voting: one vote per account on a published design (WA0028). |
| "Draw, type or drop a graphic on a T-shirt and watch it change in 3D as you go. No pattern-making, nothing to install. Try it right here, no sign-up." | Working | Since 11 Dec the hero does all three without an account: the pad draws, "Type a word" types, the tiles drop graphics (`HeroToolDock.tsx`, `e2e/landing-demo.spec.ts`). "Realistic" is gone (R4 settled by removal). |
| "Start creating" + "Sign in with an email code. Your sketch comes with you." | Working | A visitor who drew or dropped a graphic hands it over (`handOffLandingDesign`, `landing-handoff.ts`); My Studio offers "Create from your landing design" (`e2e/landing-import.spec.ts`). |
| Proof row: "Front, back and both sleeves · Private until you publish · Runs in your browser" | Working | WA0008, WA0022. |
| Pad "Draw here — it lands on the front of the tee", five inks, Front/Back/Right sleeve/Left sleeve (the studio's names and order), "Live", "Drag to turn it", "Spin it in 3D" | Working | The pad writes strokes to the document the hero renders. |
| "Drop a graphic" (three marks), "Drag onto the tee or the pad" (touch: "Tap one to add it to the tee", 11 Dec) | Working | Curated SVGs, not AI. A drop lands where it is let go on the 3D tee or the pad. The hero's badge was removed on 18 Nov (founder feedback: it works), and the Features card's on 11 Dec; R1 still stands for the studio's panel. |
| "Type a word" (11 Dec): "It goes on the front, in the ink picked." (and each side) | Working | `setLandingWord` (`landing-demo.ts`): one word a side, up to 16 letters, in the ink picked, on the side in view; Start creating carries it into the studio (`visitorAdditions`). Pinned in `e2e/landing-demo.spec.ts`. The word stays in the page: no event carries it (`landing_demo_used` says only `word_typed`). |
| Strip "This is a taste. In the studio:" (11 Dec): "Brush, eraser and fill", "Fabrics, stripes and check", "Pockets and buttons", "N garments to start from", "Your own images", "Draw your own garment · In development", Start creating | Working | Each picture is a real capture of the editor (`e2e/landing-strip-captures.spec.ts`, `public/landing/studio-*.webp`). The count is the studio's own list (`listRailGarments`). Pockets and buttons show only where `VITE_FLP_TRIMS` is on, and Draw your own garment only where `VITE_FLP_SKETCH` is on (`studioStripItems`), both on for beta; Draw your own garment says "In development", as the studio does. |
| Poster image | Working | Baked from the live scene by `pnpm poster`; project-made. Since 11 Dec the demo starts calmer (`cross-flame-demo.ts`): a small crown on the chest and FLV at the back of the neck, in place of the cross, flames and FLV across the front. |

#### How it works (`#flow`), Features (`#features`), Voting (`#vote`)

| Claim | State | Evidence |
| --- | --- | --- |
| "How it works" clip (11 Dec): a 20 s recording of the studio, two lines and the word MAISON drawn on the flat front reaching the 3D tee, which then turns; "Recorded in the studio: …" | Working | Recorded by `e2e/demo-recording.spec.ts` (`RECORD=landing`) in the studio as it is, baked by `scripts/bake-landing-clip.mjs`. No sound track; it plays muted, only in view, and not under reduced motion until Play. |
| "From idea to garment to crowd." 01 Idea, 02 Garment, 03 Crowd ("Publish it to Vote and collect votes, or keep it to a private link.") | Working | Brush, eraser, fill, words, curated graphics and PNG/JPEG uploads; four panels; publishing with a page and link preview. Published to Vote ("Everyone") it has the share card and a vote button; link-only (the first-publish default since 9 Dec, `FIRST_PUBLISH_AUDIENCE`) has neither, and the publish review now says so ("Who can vote on it"). Until 10 Dec this row and the Voting and FAQ lines read "Publish a link. Collect votes" and "Each published design has a vote button", untrue for a link-only design (beta audit P0-2). |
| Words: text layers in a choice of type faces, exact position and size | Working | `text-faces.ts`, `TechInspector.tsx`. |
| Graphics: curated library or your own image | Working | The Concept preview badge was removed on 11 Dec, in the client feedback round: the feature works. R1 settled for the landing. |
| Layers: reorder, lock, mirror, snap, undo and redo | Working | `editor-store.ts`, `PaintToolbar.tsx`. |
| Live 3D: every side, solid/stripes/check, versions save as you go | Working | WA0003, autosave and `VersionRail.tsx`. |
| Voting section text and illustrated share card ("By you · version 1", a Vote button with **no** count) | Working; card labelled "Illustration" | WA0022, WA0028. "Vote counts come from real accounts, never seeded." The card's Vote button toggles locally and sends nothing. |

#### Honest alpha (`#alpha`), FAQ (`#faq`), final call (`#waitlist`)

| Claim | State | Evidence |
| --- | --- | --- |
| Private by default; No password; Yours to remove; "A design studio, not a shop" | Working | `DeleteAccount.tsx`, unpublish, `PUBLIC_PREVIEW_DISCLAIMER`. |
| Nine FAQ answers | Working | Each restates a row above; they are also the page's FAQPage structured data (`landing-seo.ts`). |
| "Your first design is one sketch away." + Start creating | Working | |
| Waitlist: "Leave your email to hear when there's news. There's no invite or date yet." | Working | Posts to `/api/waitlist`; wording unchanged (R2). |

Removed with the rebuild: the six-stage walkthrough (Select, Fit, Color, Design, Preview, Share), the flow overview and stage rail, the Coming soon section, and the "Fashion Technology People Impact" tag.

### Sign-in and its email (`src/routes/sign-in.tsx`, `supabase/templates/email-code.html`, `supabase/config.toml`)

| Claim | State | Evidence |
| --- | --- | --- |
| "We email you a one-time code. No password needed; new accounts are created on first sign-in." | Working | Email-only auth (hosted check `auth-providers`). |
| "a 6-digit code … works once and expires in 10 minutes" | Working | `otp_length = 6`, `otp_expiry = 600`; `brand-name.test.ts`. |
| Email subject and body: "Your Fashion Leader Vote sign-in code" | Working | `brand-name.test.ts`. |

### Shared design page (`src/routes/s.$slug.tsx`)

| Claim | State | Evidence |
| --- | --- | --- |
| "By {name} · version N · published {date}" | Working | The published version only (`e2e/journey.spec.ts`). |
| Vote button and count; "Sign in to vote" signed out | Working | One per account, retractable, and votes carry over a republish (`votes.integration.test.ts`, `e2e/claims.spec.ts`). |
| "Creator-supplied preview, not a certified fit or manufacturing render." "Shown on a fixed T-shirt template." | Working | `PUBLIC_PREVIEW_DISCLAIMER`. |
| "Report this design", Privacy, "Make your own", Copy link | Working | Report opens the alpha address (`docs/requests.md`). |

### Studio copy added with the client feedback, Phase 2 (11 Dec)

| Claim | State | Evidence |
| --- | --- | --- |
| Background: "Behind your garment on the stage, in your published pictures and on its share page." | Working | Saved in the design (`CanonicalDocument.background`); the stills are taken from the stage, which draws it; the share page reads it (`e2e/backgrounds.spec.ts`). Forest and Beach are drawn in-house, not photographs (`scripts/build-backgrounds.mjs`). |
| "Beta: still in development. Garments, tools and saved designs may change as we build." | Working | A plain statement of the alpha's state (`BETA_NOTE`, `BetaBadge.tsx`). |
| Fit map key: Tight, Snug, Easy, Relaxed, Loose | Working | The same words and thresholds as the fit summary, which stays labelled as an estimate (`fit-estimate.ts`). |
| "Printed size" and "Keep proportions" notes (the "i" buttons) | Working | They describe what the fields do (`TechInspector.tsx`); no fit or production claim. |

### Other pages

| Page | Claim | State | Evidence |
| --- | --- | --- | --- |
| `/vote`, `/look/*` | "Not part of this alpha … To vote, open a shared design's link and sign in." | Working | Corrected on 11 Nov (it said "Voting comes later."). Pinned in `claims.spec.ts`. |
| `/privacy` | What is stored, who sees it, removal, reporting | Working | Checked against the code for #195. |
| `/privacy` → "How the site is used" (only when `VITE_POSTHOG_KEY` is set) | Anonymous usage events to PostHog EU, a random per-visit ID held only in memory, no cookies or storage, never linked to an account, no words, images, colours or titles, replays with all text and inputs hidden, nothing with Do Not Track or GPC | Working | `apps/web/src/lib/analytics.ts` (`posthogOptions`, `cleanProperties`, `scrubEvent`, `prefersNoTracking`); `analytics.test.ts`; [analytics.md](analytics.md). |
| `/terms`, terms gate | Terms of use, version `TERMS_VERSION` | Working | The wording is a plain-language draft awaiting the owner's review (#347). |
| `/soon` | Redirects to `/#waitlist` | Working | |
| `/create`, Preview → Virtual shoot (only when `VITE_FLP_SHOOT=true`; FLV2-09 pilot) | "Virtual shoot", Concept preview badge; every shot, the contact sheet and the panel say "Virtual shoot. A render of the design, not a photo of a made garment"; "Set beside the flat artwork to judge the print, its colour and where it sits." | **Concept** | Renders of the studio's own 3D scene on a drawn backdrop (`lib/shoot/`), no AI and no photo. The caption is drawn into each PNG, so it travels with a download. No realism, fit, size or production claim: the copy is checked against `findForbiddenClaim` (`shoot-presets.test.ts`) and the panel carries `data-claim="concept"`. Pinned in `e2e/virtual-shoot.spec.ts`. Not the AI model shoot of WA0017. |

## Categories #199 calls out

| Category | Status |
| --- | --- |
| Counts | None on the landing. The only number is a shared design's live vote count, read from the database. |
| Rankings | `/ranking` ranks published designs by counted account votes only, never by a number we supply. The landing's sample "Top designs" is hidden. |
| Offers ("10K", free access) | Removed on 1 Nov, and pinned out by `claims.spec.ts`. |
| AI | No live AI on the site. The AI suggestion in Pattern exists behind owner flags and is off. When on, it sends a sketch or words to Anthropic's Claude and returns edits you preview and apply. It is never described as designing. Model shoot and video are hidden. Graphics are curated and called Graphics. |
| Vector conversion | Not claimed anywhere. |
| Avatar fit | Concept-labelled, "not production sizing". No measurements shown. |
| Production/manufacturing | Not claimed. Public pages say the opposite. |
| Commerce | None: no price, shop, checkout or payment copy. |

## Founder QA trackers

These older founder-QA trackers predate the PRD v1.1 baseline. They are linked for history and are **not** marked complete by this audit:

- #92 "[L8] Founder QA — would you hand someone a pencil?" (open)
- #106 "[L9] Founder QA — would you hand an investor this URL?" (open)

Each asks for an honest Pass or Fail from the founder on the live URL. This document provides neither.

## History

- **1 Nov:** first audit. Removed "10K+ Designers on the waitlist", the "6 months free access" offer and its terms, "Premium finish" and "Studio-ready". Added concept badges.
- **4 Nov:** safe defaults, owner to accept. One brand, Graphics in the studio, Gradient and non-tee shapes and sample sizes hidden, nav says Waitlist, waitlist offers news only, sample stills, board and creators hidden, cm sliders gone. Each was its own commit.
- **6 Nov:** UI overhaul. No new claims. The tee is no longer called oversized or drop-shouldered.
- **11 Nov:** this refresh. See below.

## Changed on 11 Dec 2026 (client feedback, Phase 7)

- The hero demo stays, and says more of what the studio does: "Type a word" in the dock, the strip "This is a taste. In the studio:" with real captures and its own Start creating, and a recorded clip in How it works. Each is a row above.
- The demo starts calmer (a small crown, FLV at the back), and the poster was baked again from it; its description says so.
- The Features Graphics card lost its Concept preview badge (R1, landing).

## Changed on 12 Nov 2026

- The landing was rebuilt around one story for aspiring designers (sketch → 3D → vote), with every word in `landing-copy.ts` and a prerendered copy for search engines and first paint. See "Landing" above for each claim. "Realistic" was dropped (R4).

## Changed on 11 Nov 2026

- `/vote` and `/look/*` said "Voting comes later." Account voting shipped in V1, so it now says where voting is.
- The Share stage sample called the tee "Oversized" in its title and tags, which the tee isn't. Its visibility offered Public / Private / Unlisted, which aren't the real model. It's now Private / Published by link.
- `claims.spec.ts` also reads visible field values, where the sample title sat unchecked. It now forbids "oversized" and "voting comes later", and checks `/vote`.
- `brand-name.test.ts` also pins the code's expiry in the email ("expires in 10 minutes") to the auth config.

## Settled questions

The eight questions from the first audit, as the code now stands:

1. **Brand:** Fashion Leader Vote everywhere, including the email. Owner decision (#198).
2. **"Try on & share" and "Publish to community":** gone. The rail says "Preview & share", and the stage says "Share a saved version".
3. **"Suggestions" in the studio:** now Graphics.
4. **Gradient:** hidden.
5. **Non-tee silhouettes:** hidden on the landing as in the studio.
6. **Nav "About":** now "Waitlist".
7. **Waitlist promise:** "There's no invite or date yet." Owner to accept: R2.
8. **Stills and graphics rights:** stills are hidden and pinned out. Graphics are still shown: R3.

## Still open for the owner

- **R1. Badges on working graphics.** The studio's Graphics panel carries a Concept preview badge, but it works. Keep it until the graphics rights are cleared (R3), then remove it? On the landing it is settled: the hero's badge went on 18 Nov and the Features card's on 11 Dec, in the client feedback round.
- **R2. Waitlist wording.** Accept "Leave your email to hear when there's news. There's no invite or date yet.", or give new wording.
- **R3. Rights to `public/graphics/*`** (#138). They are shown on the landing and in the studio.
- ~~**R4. "Realistic 3D garment"**~~ Settled 12 Nov by removal: the rebuilt landing never says "realistic".
- **R5. Material details.** Shows the chosen ids as a plain line ("solid · standard · matte") under a concept badge. Show proper names, or drop the line?
- **R6. Terms wording** (#347): plain-language draft awaiting review.
