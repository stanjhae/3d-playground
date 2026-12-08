# MVP pass, 8 Dec 2026: landing, site chrome and sign-in

Checked at 1440×900, 768×1024 and 375×812 with beta's flags (`VITE_FLP_REQUIRE_AUTH=true`, `VITE_FLP_CONCEPT=false`), using the keyboard only and an axe scan (WCAG 2.2 A/AA) at desktop and phone width. `before/` and `after/` hold the screens that changed; `report.json` in each lists page titles, sideways overflow, console errors and axe results per page and width.

## Fixed

| What | Before | After |
| --- | --- | --- |
| The phone landing scrolled 16px sideways: the vote card's glow reached past the screen edge | `before/landing-phone.jpg` (391px wide) | `after/landing-phone.jpg` |
| The vote illustration's "Back" card was the front image mirrored, so "FLV" read backwards | `before/landing-vote-card-desktop.jpg` | `after/landing-vote-card-desktop.jpg` (a close-up instead) |
| Sign-in errors showed at the bottom of the page, under the secondary actions, far from the field | `before/sign-in-wrong-code-phone.jpg` | `after/sign-in-wrong-code-phone.jpg` |
| Sign-in's "SEND A NEW CODE" / "USE A DIFFERENT EMAIL" used the old uppercase style, on two rows | same | same (sentence case, one row) |
| 404 offered only Home and Sign in | `before/404-*.jpg` | `after/404-*.jpg` (adds "See designs to vote on", labelled Error 404) |
| Privacy and terms were set at small-print size (14px) for long reading; links were muted | `before/privacy-phone.jpg`, `before/terms-phone.jpg` | `after/…` (16px, ink links with hover) |
| "T-shirts" broke across lines at the hyphen in the terms | `before/terms-phone.jpg` | `after/terms-phone.jpg` |
| "Spin it in 3D" was a second red button just under Start creating on phones | `before/landing-phone.jpg` | `after/landing-hero-spin-phone.jpg` (white, secondary) |
| `/vote`, `/ranking`, `/sign-in` and the 404 shell shared a relative `og:image`, which link previews ignore | – | prerender makes them absolute; `og:image:width/height/alt` and `twitter:image:alt` added |
| The waitlist status line was `display:none` while empty, so its first message could go unannounced | – | kept in the accessibility tree (`empty:sr-only`) |

## The one button style

`components/ui/Button.tsx` is the one button: rounded pill, sentence case, at least 44px. It keeps its API and adds a `danger` variant (red outline, for unpublish or delete), `size: 'lg'` (56px) for a page's main call to action, and pressed and disabled states on every variant. The landing, sign-in, 404, account-deleted, terms gate and `ConfirmDialog` now use it. Files in other areas still hand-roll buttons; they're listed in the shared notes (`landing-auth-buttons.md`).
