# Changelog

## Unreleased

### Fixed (22 Dec: a word nudged on the flat front jumped off the chest)
- **Dragging a word or graphic on a side snaps it to the body's centre line,** where the studio places it, not the side's middle. A garment's front wraps round to the side seams, so on the T-shirt the body's middle is 60% of the way across it; a word dragged near it used to snap to 50%, 6 cm to the wearer's right.

### Fixed (client, 21 Dec: the T-shirt's sleeves didn't match the body)
- **A pattern on the T-shirt's sleeves meets the body's** at the top of each shoulder, in the same scale: new T-shirts get T-shirt @8, whose sleeves are measured from the body. Round the armhole a sleeve now reads within 2.6 cm of the body cloth it is sewn to, against about 50 cm before. A two-colour blend runs on from the body into each sleeve instead of each sleeve taking an estimated colour.
- **Saved T-shirts keep their look** until moved: the studio offers "Use the new 3D T-shirt". Pictures: `docs/evidence/tee-sleeves-2026-12-21/`.

### Fixed (client, 19 Dec: the shorts suit's print)
- **Stripes and fills cover the whole shorts suit:** new designs get Shorts suit @2, printed right round the jacket, the top, both sleeves and the shorts, lapels and belt loops too. Seen from all round, 97.4%, 99.3% and 99.8% of it prints, against 91.0% of the body, 73.8% of the left sleeve and 87.4% of the right (`scripts/print-coverage.mjs`). Still plain: the jacket's lining, where it hangs open and at the neck, cuffs and hem, and the buttons.
- **The sleeves' pattern meets the body's** at the top of each shoulder, in the same scale.
- **Saved designs keep their look** until moved: the studio offers the new version. Pictures: `docs/evidence/shorts-suit-2026-12-20/`.

### Fixed (client, 19 Dec: the hoodie's print)
- **Stripes and fills cover the whole hoodie:** new hoodies get Hoodie @2, printed right round the body, both sleeves and the hood, and on the neckband, cuffs and hem band, which no print reached before. All of the outside prints, against 73% of the body, 54% and 57% of the sleeves and 77–79% of the hood (by area, as seen from outside: `scripts/print-coverage.mjs`). The inside of the hood, neck and cuffs stays plain.
- **The sleeves' pattern meets the body's** at the top of each shoulder, in the same scale, and a check runs on across the hood's two halves.
- **Saved hoodies keep their look** until moved: the studio offers "Use the new Hoodie". Pictures: `docs/evidence/hoodie-2026-12-20/`.

### Fixed (client, 19 Dec: the shirt and skirt's print)
- **Stripes and fills cover the whole shirt and skirt:** new designs get Shirt and skirt @2, printed right round the shirt, both sleeves and the skirt, which print as one front and one back, so a stripe runs on from shirt to skirt. Seen from all round, 97.0%, 99.6% and 98.2% of it prints, against 93.2% of the shirt and skirt, 67.7% of the left sleeve and 61.9% of the right (`scripts/print-coverage.mjs`). Still plain: the inside of the collar, the cuffs, the open front and the skirt, and the buttons.
- **The sleeves' pattern meets the body's** at the top of each shoulder, in the same scale.
- **Saved designs keep their look** until moved: the studio offers the new version. Pictures: `docs/evidence/shirt-and-skirt-2026-12-20/`.

### Fixed (client, 19 Dec: the trouser suit's print)
- **Stripes and fills cover the whole trouser suit:** new designs get Trouser suit @2, printed right round the jacket, the waistcoat, the shirt and tie, both sleeves and the trousers, lapels too. Seen from all round, 98.8%, 99.6% and 99.7% of it prints, against 94.9% of the body, 85.8% of the left sleeve and 89.0% of the right (`scripts/print-coverage.mjs`). Still plain: the linings at the neck, the cuffs, the hems and the jacket's front edge, and the buttons.
- **The sleeves' pattern meets the body's** at the top of each shoulder, in the same scale.
- **Saved designs keep their look** until moved: the studio offers the new version. Pictures: `docs/evidence/trouser-suit-2026-12-20/`.

### Fixed (client review, 19 Dec: flat sides shown as rectangles)
- **Pattern mode and sketched garments** show each flat side in the shape of its own pieces, cut-outs included. Every side was a plain rectangle once the garment had draped. Downloaded sheets use the same shapes.
- **The small pictures of the sides** under the side being worked on are the garment's shape too; they were always rectangles.
- **No rectangle while loading:** a side shows a plain neutral until its shape is known, which is now almost at once, and keeps its shape if the 3D model fails to load.
- **The flat and 3D views point at each other:** pointing at a side or its small picture outlines it on the garment, and a tap on the garment brings that side forward. Before and after pictures: `docs/evidence/flat-shapes-2026-12-19/`.

### Fixed (client, 19 Dec: the zip jacket)
- **Stripes and fills cover the whole zip jacket:** a stripe or fill left uncoloured patches on the sleeves, under the arms, at the sides and on the hem band, cuffs and collar, because the jacket printed flat views from the front, back and sides. New zip jacket designs get Zip jacket @2, printed right round the body and each sleeve: every piece of its cloth prints, against about half of each sleeve before (measured by `scripts/print-coverage.mjs`).
- **The sleeves' pattern meets the body's:** a stripe or check on the sleeves is now the body's, in the same scale, and meets it at the top of the shoulder, where each sleeve is sewn on. Before, each sleeve's pattern was measured from its own middle.
- **Pattern mode sews a zip jacket:** the zip jacket's sewing pattern was a long-sleeved V-neck shirt, and the back's inside showed through the V. It is now two fronts on a centre-front zip, a back, a funnel collar round the whole neck, sleeves with cuffs and a hem band, cut to the jacket's length and width, so the neck is closed. Grading, the pattern downloads and importing them back all handle the two fronts and the collar.
- **Saved zip jackets keep their look** until moved: the studio offers "Use the new Zip jacket"; each mark keeps its height, its distance from the middle and its size on the cloth, and a base stripe or check then wraps round and meets at the shoulders. Undo takes it back. Every other garment, and designs on the first zip jacket, draw exactly as before. Before and after pictures: `docs/evidence/zip-jacket-2026-12-19/`.
- **The offer of a newer garment fits the page:** on a desktop it ran on one line past the right edge, pushed Publish off screen and hid the save status. It wraps now.
- **The Pattern switch still warns on the zip jacket:** Pattern mode drapes cloth alone, so the model's zip, drawcords and pockets go, and it asks first.

### Changed (rough edges in 3D, 15 Dec: Trousers @2)
- **Trousers have a seat and thighs:** the ready-made Trousers were a flat sheet from the side (13 cm deep at the seat) and their waistband stood off the figure at the back. New designs get Trousers @2: the same pattern, draped on a form with a seat and thighs that taper to the knee, about 23 cm deep at the seat and 20 cm at the thigh, with a waist as round as the figure's, so the waistband sits on both figures.
- **Prints land where they did:** @2 keeps @1's pattern, print layout and flat sides; only the 3D shape changes. Belt loops sit on its waistband as on @1.
- **Saved designs keep their Trousers** until moved: the studio offers "Use the new Trousers", naming the trousers rather than the T-shirt, with marks keeping their size and place; Undo takes it back.
- The Trouser suit and the Shorts suit already have depth at the seat (about 20 and 28 cm) and are unchanged. Before and after pictures: `docs/evidence/trousers-depth-2026-12-15/`.

### Added (client feedback, 15 Dec: the trims "next in line")
- **Patches:** Pockets & buttons has a Sewn-on patches group (apart from the pocket picker’s Patch, which is a patch pocket). A sewn-on patch is closed all round in its own cloth, with a stitched border and a little thickness, as a rectangle, a circle or a shield, 2.5 to 16 cm. It carries a few words (up to 24 characters) or a graphic from the library, in a thread colour. Add it with a tap on the garment or a side, or from the keyboard; drag it, resize it by its corners on the side or in 3D, duplicate or mirror it, as a pocket.
- **Rivets and snaps:** a Rivets & snaps group. Both are small metal studs in nickel, brass, antique brass, gunmetal, copper or black. A rivet is 6 to 14 mm, a snap (a press stud, in place of a button) 9 to 22 mm. They're placed, dragged and resized as buttons are.
- **Ribbed cuffs and a ribbed hem band:** switched on in a Ribbed cuffs & hem group, 2 to 12 cm deep, in the garment's colour or their own. They're knitted onto the sleeve ends and the hem: on the tee (cuffs and hem band), the crop top (cuffs) and any drawn garment with sleeves or a hem (in the Pattern editor, without draping it again). Garments finished all round, such as the hoodie and coat, say why they can't take them.
- All of these save, publish and undo with the design, show on the share page and in Virtual shoot, and are listed on the spec sheet and in version history. Close-ups: `docs/evidence/more-trims-2026-12-15/`.

### Added (15 Dec: more ready-made jackets)
- **Bomber jacket:** a new outerwear garment in the picker, after the zip jacket: rib collar, cuffs and hem band, a blouson body, a sleeve pocket and slash pockets. The model is "Bomber Jacket" by cahendricks (CC BY 4.0, credited on the garment as the hoodie's maker is), its sleeves bent down to the figure's arms and its painted colour taken off, so it takes any colour, fabric, pattern and print; its folds stay. Front, back and both sleeves print and draw, wrapped round the body to the sides.
- **A new bomber design starts with its front zip** as an ordinary trim (where trims are on, as on beta): recolour, move or remove it like any other. Other garments start bare, as before.
- **Trucker jacket:** a denim jacket in the picker after the bomber. A chest yoke over the front, the front cut into a centre panel and two side panels (the vertical seams), a waistband and cuffs, boxy to the hip. A new trucker design starts with a pointed collar, a copper-coloured button front, two buttoned flap pockets hanging from the yoke seam and a buttoned tab on the waistband near each side. Front, back and both sleeves print and draw; the yoke, panels and band are all part of the front, so a print runs on across their seams. Baked from our own pattern.
- **Pattern files of a garment with a yoke or panels:** the exported pattern names every piece a chained seam runs over, the size chart measures the front as the whole it was cut from, grading keeps the yoke and panels growing as one front, and importing our own DXF or SVG of it sews it back up as it was.
- **Not yet on the bomber or trucker:** the Shape sliders (length, width, sleeves), which need the sleeves told apart from the body on a one-piece baked model. The trucker's chest pockets and tabs are flat trims on the cloth, not cut pieces.

### Fixed (rough edges in 3D, 15 Dec)
- **Belt loops sit on the waistband:** the Trousers' loops (the one garment that takes them) started about 8 mm above the cloth's top edge, their tops clamped onto it, so they stood out above the waistband. They now start under the edge, on both figures and on the garment alone. The waist was read through the 3D surface's seam snap, which reaches past a free edge; the waist is now found where the cloth itself ends, under every loop.
- **Free resize on the 3D garment, as on the flat side:** a selected word or image has a square handle on each side that stretches that side only, the side across staying put, and Shift on a corner sets width and height apart. A pocket's corner takes Shift the same way; a button and a print pattern keep their proportions. Each drag is one undo. Side handles show only where there is room for a 44 px target clear of the corners, so a small item keeps its corner handles; a pinch on the garment still zooms.
- **Handles on a drawn garment:** a word or image picked on a drawn (pattern) garment has its corner and side handles in 3D, as on a ready-made one. A pocket or button picked in the Pattern editor has corner handles on the drape: a pocket's corner resizes it, width and height apart, the corner across staying put, as on the editor's sheet; a button grows or shrinks about its centre. The drape changes once, when the handle is let go, as one pattern edit and one undo.

### Added (client mockups, 11 Dec: text styles)
- **Bold, Italic, Underline and line alignment for text:** a row of toggles under Style in the Text panel and in the selected item's panel, one undo step each, and ⌘B / ⌘I / ⌘U on a desktop. Set with nothing picked, they apply to the next word added. They are saved with the design and show the same on the flat side, the 3D garment, the share page, Virtual shoot, the exported sheet and the tech pack's spec.
- **Each font's own bold and italic** where it has one (Serif, Sans, Slab and Condensed have a heavier weight; Serif and Mono a true italic). Sans, Slab and Condensed lean their letters for italic. Mono is already at its heaviest, and Script, Marker and Gothic come in one weight and style, so those buttons are off for them, with the reason beside them.
- **Words on more than one line:** Shift + Enter (Return on a phone) starts a new line, up to four, in the Text box, the selected item's Text box and when editing on the garment. Left, centre and right line the lines up; arcs and letter spacing work with every line and style.
- Designs saved before keep their look exactly: nothing about a word changes until a style is set.

### Fixed (rough edges before the reply to the client, 15 Dec)
- **The garment fills a short phone's stage, the same size on every tool:** the Flat view / 3D view switch moved from over the top of the stage to the head of the tool panel, and the camera views now show under the stage on Garment and Colour & fabric too. At 392 x 850 the tee went from 70% of the stage's height on Draw (90% on Garment) to 90% on every tool; at 360 x 640 from 67% to 90%.
- **The Draw and Tap to place notes never cover the garment:** on a phone the Draw note is a line under the Flat / 3D switch at the head of the tool panel (Tap to place's is already in the Text panel); at laptop width both sit in the camera bar's own space, so the garment is framed clear of them.
- **Next walks every tool in the bar's order, Upload included:** Graphics, then Upload, then Pockets & buttons. With no picture to hand, Upload says "No picture to hand? Press Next to go on."
- **The Publish panel has the same bold title as every other panel.**
- **Pick the pocket type before Add pocket (client mockup):** Patch, Chest, Cargo with flap and Woven label, as small pictures in the shared choice style; Add pocket adds the one chosen (Add label for the woven label). They replace the "Ready-made" row under Add pocket.
- **Edit sketch and Pattern are two buttons under the garment on the Garment step (client mockup):** Edit sketch only for a garment drawn as a sketch, Pattern only where the garment has pattern pieces. Each does what its entry point further down already does: Edit sketch opens the sketch, Pattern turns Pattern on (asking first where the garment is rebuilt) and shows the editor.
- Before and after at 392 x 850, 360 x 640 and 1366 wide: `docs/evidence/panel-rough-edges/`.

### Changed (Vote's largest paint on a slow phone, 15 Dec)
- **Vote's first picture shows sooner on a phone:** the page asks for the designs and the top picture while its code is still downloading, not after. On a local production build with a beta-like 700 ms feed, Vote's LCP on a throttled phone went from 2.67 s to 1.69 s (median of 5), and from 2.17 s to 1.78 s with the local API as is. Signed-in visitors and Compare two load as before. Nothing new is read or stored: it is the same anonymous request the page made already. Beta's number is measured after deploy (`docs/evidence/vote-lcp-2026-12-15.md`).

### Fixed (review of the round drape, 15 Dec)
- **A drawn skirt's, dress's, shorts' or trousers' hem no longer drops to a point at the side seam:** the hem is curved to meet each seam square, as a pattern cutter would, so it hangs level all round. Only new drawings change; a saved design keeps its pattern.
- **A boxy tee's side seam no longer shows as a hard line down the side,** and a shorts leg hangs round rather than as a flat slab pointed at its seams, on the round body: the cloth bends across a seam as it does either side of it.

### Changed (client feedback, 11 Dec, item 6.4: the figure's joints and body shape)
- **The studio figures read as bodies from the side:** both are drawn at their full front-to-back depth again, not 14% shallower, so chest, back, waist and seat have their shape in profile instead of a flat board.
- **Rounder shoulders:** the corner on top of each shoulder where the arm meets it (the male figure's most of all) and the dip under it are gone; the shoulder now rounds over into the arm.
- **A relaxed stance:** elbows bend slightly forward (not in a long sleeve, where the forearm keeps the sleeve's line), knees ease a little off locked, and the feet stand flat on the floor, toes turned slightly out, instead of tipping with the leg.
- **No toes through a floor-length gown:** a foot mostly under a hem is hidden whole, as a hand in a long cuff is.
- **Upright from the side:** each ankle stands under its hip, so the figure no longer leans back on its feet.
- **Softer armpits and shaped ankles:** the crease at the front and back of each armpit is eased, and the lower leg narrows above the heel.
- **Clean edges at hems and waistbands:** no white notches below a vest's or tee's hem, and no jagged skin above the trousers' waistband.
- Garments sit as before on both figures from every side (13 garments checked); the Ghost view is unchanged. Before and after pictures: `docs/evidence/avatars-2026-12-14/`.

### Changed (client feedback, 11 Dec clip 11: drawn garments look flat from the side)
- **Garments made from a pattern drape on a rounder body by default:** Draw a garment, Pattern build and the pattern templates hang on a dress form with a 20 cm deep chest, 22 cm deep hips and a 71 cm waist between, instead of a body 12 cm deep, so they have depth from the side. `VITE_FLP_ROUND_DRAPE=false` goes back to the flat body.
- **Existing designs look as they did:** a design keeps the drape it was stored with until it is draped again (an edit). Publish, the share page and every download work with either.
- **A boxy tee's side seam no longer shows as a scalloped line of light:** where a seam folds sharply its two sides keep their own shading.
- **Drawn shorts and trousers hang with their legs down** on the round body, rather than held out round the seat. The Trousers and Shorts starters are 2 mm wider each side at the hip.

### Checked (14 Dec: four events missing from PostHog)
- **`landing_demo_used`, `landing_cta_clicked`, `draw_on_orbit` and `sketch_refused` are sent:** reproduced on beta and on a production build, each leaves in PostHog's batch with its property, and PostHog accepts it. No code change: they shipped on 12 Dec, and no visitor had done these things since. `e2e/posthog-delivery.spec.ts` checks what a production build sends (opt-in, with every PostHog request intercepted), and `docs/analytics.md` notes that posthog-js sends nothing from an automated browser.

### Changed (client feedback, 13 Dec: Vote loads faster on a phone)
- **Vote's pictures come from Vercel's edge:** a listed design's pictures are kept at the edge for up to 5 minutes instead of being fetched from the server every time, so the first tile shows sooner. Unpublishing, republishing, switching to link-only, deleting the design or the account takes them off the edge at once; whatever is not purged is gone within 5 minutes. Link-only and private designs' pictures are never cached, and a viewer's browser keeps no copy it may reuse. On a local production build with beta-like server times, the Vote page's LCP on a throttled phone went from 2.77 s to 2.38 s (median of 5).
- **A picture replaced in storage behind the app** is still never shown: a cached copy is the checked original until it expires, at most 5 minutes later, and any request the cache can't answer is refused at once. The hosted check now tests both (it failed on beta after the edge cache came in, because the cached original answered its request).

### Changed (client feedback, 13 Dec: the garment on a short phone)
- **The 3D garment fills a phone's stage:** it is framed by its own outline with a small margin, and on a short screen the tool panel rests a little lower, so the stage keeps about 300 px. At 392 × 740 the tee on Draw went from a fifth of the stage's width to a third, the same on every design tool. Laptops and tablets are unchanged.

### Fixed (beta check, 13 Dec)
- **Pick a pocket, button, label or fitting on the 3D garment:** with Pockets & buttons open, a tap or click on one picks it, as on its flat side, so its corner handles and settings show and screen readers hear "Pocket 1 selected." A tap on bare cloth or off the garment lets go. Only a tap picks (it lifts within 6 px and 700 ms): a drag that starts on a trim still turns the garment and moves nothing, and a pinch still zooms. By finger a small trim such as a button or belt loop answers within a 44 px target; where trims overlap, the nearest to the camera, then the smaller (a button on its pocket). With other tools a tap on a trim does nothing, as before: trims are picked in their own tool, where the Trims list and the flat side's keys are the way without a pointer.
- **My Studio no longer ranks a design with no votes:** a design in Vote with no counted vote and no matchup said "Tied 4th · 0 votes" while Ranking listed it as waiting. Its card now says "Waiting for its first vote or matchup", by the rule Ranking uses, and ranked designs are numbered among the ranked only, as on Ranking. Link-only designs show no place, as before.

### Changed (client feedback, Phase 3: a guided first run)
- **Next at the foot of every panel** walks a design in order: Garment, Colour & fabric, Draw, Text, Graphics, Pockets & buttons, Publish. It opens the next tool as the rail does, and on a phone the bottom bar scrolls to it.
- **One line under each panel's title** says what the tool is for, and Draw, Text, Graphics, Upload and Pockets & buttons say what to do first while nothing of theirs is on.
- **Hints are one short tip per tool,** shown in full on phones and never naming a key on touch.
- **Usage insight:** `tool_next_pressed` (from which tool to which).

### Added (client feedback, 12 Dec: more trims in 3D)
- **Drawstrings, zips and belt loops** in Pockets & buttons, under "Drawstrings, zips & loops". A **drawstring** is two metal eyelets with cords hanging in a slight bow, ending in metal tips; cord colour, length and the eyelets' gap are yours. A **zip** is a stitched tape with metal teeth (or teeth in the tape's colour), stops, a slider and its pull; it runs down (a front zip) or across (a pocket zip), and its length changes. **Belt loops** are a set evenly spaced across a waist, standing off the cloth with bar tacks, 2 to 8 of them, in the garment's cloth or their own colour.
- Each is tapped on (a drawstring or belt loops go to the top of that side's cloth, centred: a hoodie's neckline, a trouser waist), dragged to move, resized by its corner on a flat side or in 3D, or with **Smaller** / **Larger** and its size fields. Offered where they make sense: drawstrings on the hoodie and trousers, belt loops on the trousers, a zip on anything (the shorts suit's waist is under its jacket, so not yet there).
- They save with the design (`trims.fittings`, left out when there are none, so older designs read as before), show on Vote and the share page, go into the GLB download, captures and the spec sheet, and the pattern download marks a drawstring's eyelets.

### Fixed (review of the 11 Dec feedback round, #556)
- **3D corner handles always work:** a pocket near the side seam in the 3/4 view, or an item whose centre is off the cloth, showed handles that did nothing when pressed. A drag now measures from its fixed corner wherever it is, and a handle is shown only when it can resize.
- **Virtual shoot follows the Background:** picking Forest under Background on Publish is the shoot's backdrop too, also when the page opens on Publish before the design loads, until a backdrop is picked in the shoot itself.
- **Tap to place on a phone:** a tap that slides a few pixels or rests a moment still places the word (a finger gets more room than a mouse). A press that places nothing keeps the word waiting and says why on the stage and to screen readers.
- **Yours on Vote:** a design whose pictures are still being made shows "Pictures are being made" instead of a broken picture, and its picture once they are, without a reload.
- **`sketch_refused`** is sent only once the drawing has been still for 2.5 s, not while a slow outline is drawn; "too few points" only if the drawing closes on it.
- **A pinch that starts on a 3D corner handle** zooms the garment, as any pinch does, instead of turning it; the resize it began is dropped, with nothing to undo.
- **Info notes ("i")** stay inside the screen and the tool panel; in the wide layout the Keep proportions note was cut off at the panel's left edge.
- **When a design joins Ranking** is said the same everywhere: its first counted vote or matchup. Yours on Vote says "In Vote and Ranking" for a design ranked by a matchup alone.
- **The 3D stage** follows the studio's wide layout from state, so the camera never keeps a phone's seat once the studio turns wide.
- **`text_place_abandoned`** counts a word once even after a tab switch; **`draw_on_orbit`** counts only drags that start on the garment, not on the empty stage.

### Changed (client feedback, phone clips of 11 Dec)
- **Landing tee:** a picked logo drags at once under a finger and keeps following past the tee. Remove has its own place, apart from Smaller / Larger.
- **Draw on the 3D garment:** choosing Draw on Orbit turns to the nearest fixed view. By touch, one finger draws and two fingers turn. A line on the stage says so.
- **Text:** Add text is the main button and says where the word went. Tap to place shows "Tap the garment where the text goes" on the stage, and places on a tap, not on a swipe.
- **One placement rule on touch:** tap to add, drag to move, worded the same everywhere. The artwork note no longer covers the Flat / 3D switch.
- **No keyboard shortcuts on touch:** no key badges, and no Keyboard shortcuts entry or button.
- **Smaller text:** words go down to 1.5%, with an Extra small preset. A note shows when letters would print under 1 cm, and Printed size is true for small words.
- **Your designs on Vote:** a Yours row lists your live designs, marked and not votable, saying whether each is in Vote, waiting for Ranking or link-only. Needs the `20261211120000_flp_vote_yours.sql` migration.
- **Ranking** lists designs without a counted vote at the foot, as "Waiting for its first vote".
- **It's live!** says the design is in Vote and under Yours, and that it joins Ranking with its first counted vote.
- **Landing demo:** "Type a word" in the demo's tools puts your word on the side in view. Under the tools, "This is a taste. In the studio:" shows real pictures of what the studio adds, with its own Start creating. How it works has a short silent clip of the studio, still under reduced motion until Play. The demo starts calmer, with a small crown, and the Graphics card no longer says Concept preview.
- **Usage insight:** anonymous events for a refused garment drawing (`sketch_refused`, by reason), a draw attempt on Orbit, a word left unplaced with Tap to place, a background picked, and the landing demo. Never the words or drawings. The dashboards to build are in `docs/analytics.md`.

### Added
- **The overall dress's sides print** (`overall@2`, client): front and back wrap round the body to the side seams as the tee's do, so a stroke, fill or pattern carries round the side instead of being squeezed or left bare there. Designs on `@1` keep their look until upgraded.
- **Plain shapes** in the Shapes graphics (star, globe, sparkle, checker, flower, ring, flame, burst, chevrons): solid black, so one swatch recolours each to any ink.
- **The slip's and gown's sides print too** (`slip@2`, `gown@2`). On all three, the outline that measures the wrap is smoothed so gathered skirts keep art at its true size. The dress, vest and trousers already printed all their sides (they are baked from flat pattern pieces), so they are unchanged.

### Fixed
- **The studio header fits a phone** (client's Android, 392 px): Save no longer sits on top of Undo and Redo. Below 640 px the Beta badge is left to the Garment panel's note, the save state is said to screen readers rather than shown, and the Save button shows it as an icon (a tick when saved, a spinner while saving, a warning in red when a save has a problem; a press sends what is waiting, as Retry did). The way out is a full 44 px target. Save, Undo, Redo and Publish fit one row at 360 px; at 320 px history and Publish wrap below the name instead of overlapping. Wider screens are unchanged.
- **Checks meet at the side seams on lined garments**: a garment's second cloth layer kept its own heights when the print space was measured, so a pattern no longer steps at the seams (slip `@1` included).

### Changed
- **Colour only inside the garment** (client, red dress): the flat sides, Download image's sheet, the tech pack and the virtual shoot's flats clip cloth colour, pattern and prints to each side's shape, with a plain neutral outside instead of a veil over a filled box. A stroke drawn off the edge shows as a faint grey shadow while drawing and goes when it ends. Every side's outline is now stored per template (`public/panel-outlines.json`), so a sheet clips even before the model loads.

### Changed (client feedback, Phase 2: clarity and less at once)
- **Grouped options:** each tool panel has one bold title and a few groups that open and close, one open at first; a closed group shows its current choice. Text: Your text, Font, Size, Colour. Draw: Brush, Colour, Size and edge. Pattern settings: Ground, Pattern, Size and angle. Pockets & buttons: Pockets, Buttons, Collar types. Publish: Avatar, Size & fit, Mannequin, Background. The selected item: Size, Printed size, Rotate, Text shape and more. Groups you open stay open.
- **"i" notes** explain Printed size and Keep proportions, by tap or hover.
- **Things you can click look clickable:** one bordered, lightly filled choice style; the chosen one is solid red. Tabs, fonts, sizes, trims, sketch tools, garment cut and fit sizes all use it.
- **One colour control** for cloth, ground, pattern, brush and words: smaller swatches, recent colours in the same grid, a clear ring on the one in use, the eyedropper as its own button, the hex code behind a toggle with the colour's name.
- **Pockets & buttons:** "Collar types" in bold, with a small picture of each; "Collar height (mm)".
- **Header:** a Save button beside the save state, then "Saved ✓"; larger undo and redo arrows; a small Beta badge.
- **Garment step on a saved design:** the garment it is, its details, one "Start a new design" link and a Beta note; no locked tiles.
- **Every new design opens on Garment** with no tool picked, whatever the last design was left on.
- **Real garment pictures** in the garment pickers (`pnpm garment-thumbs`).
- **Background:** Black, White, Grey, Forest or Beach, on the Publish step and on phones. It changes the stage at once, is saved with the design, and shows on the share page and in the Virtual shoot. Forest and Beach are drawn in-house (`pnpm backgrounds`).
- **Publish and Save privately** sit below the Publish step's options; the header's Publish stays.
- **Fit map key** in proportion to the fit, with Tight, Snug, Easy, Relaxed and Loose under it.
- **Compare two** on Vote in the orange accent; fabrics as picture rows; My Studio cards show Private, Link only or Published as a chip.

### Changed (client feedback, Phase 3: studio layout)
- **Phone bar:** every tool in the order a design is made (Garment, Colour, Draw, Text, Graphics, Upload, Pockets, Publish), scrolling sideways with a faded edge and an arrow where more is out of sight. The current tool scrolls into view. More keeps only Search and Feedback.
- **Phone tool panel:** rests at about 42% of the screen in every tool, so the garment keeps its size from tool to tool; the grip still resizes it. Remove, Duplicate and the rest for what is picked head the panel instead of covering the garment.
- **Tablets and phones on their side** (768 px and up) get the wide layout: rail and panel at the left, garment at the right. Below 1280 px the flat sides start folded away, with Show flat sides over the stage.
- **Wide rail:** the current entry is tinted, with a bar at its edge.
- **Phones get the avatar and fit choices** in the Publish panel.
- All of it is behind `VITE_FLP_STUDIO_LAYOUT`, on unless set to `false`, which brings back the old phone bar and the single split at 1024 px.

### Added (client feedback, Phase 6)
- **Corner handles on the 3D garment:** a selected graphic, word, upload, pocket or button shows four finger-sized handles at its corners on the 3D view; dragging one resizes it, proportions kept, as one undo step. They hide when that side faces away and never turn the garment. A picked logo on the landing tee has them too. Pinch, sliders and size buttons stay. A word stops at its smallest legible size.
- **Pockets and buttons look made:** a pocket casts a soft shadow on the cloth and into its mouth, has a thicker topstitch in a contrast thread and a fuller lip, and can take its own cloth colour. A button has a bevelled rim, deeper holes and a shadow; buttons start at 20 mm and go from 8 to 50 mm.
- **Ready-made trims:** Chest pocket, Cargo pocket (flap, button and box pleat) and Woven label, placed like Add pocket. Any pocket can have a flap or a pleat. The flat sides, the pattern and the tech pack show them.

### Changed
- Resizing a pocket by its corner on a flat side keeps its proportions; hold Shift to change them freely.

## 0.9.0-rc.7: alpha release candidate (11 Nov 2026)

The studio depth and trust candidate. Faster painting, keyboard editing, snapping, restacking and Pro colour; flips, pencil pressure and locks saved in designs; account votes; terms, self-serve account deletion and takedowns; error tracking, a health check and nightly backups. Delivered by #322–#354.

**Rollback floor:** designs saved on this build can store flips, pen pressure and locks, which rc.6 and earlier refuse. rc.7 is the new floor; never promote a deployment below it (`docs/release.md`).

### Added
- **Flip** left to right or upside down for words and images, in the inspector, each one undo step (#338).
- **Pencil pressure is kept:** a stroke whose pressure varies stores it per point, so its taper survives the pen lifting. Mouse strokes are stored exactly as before (#341).
- **Locks:** lock an item from the layer list, the inspector or ⌘/Ctrl+L. A locked item can't be picked on the panel or the tee, moved, edited or deleted until it's unlocked (#352).
- **Keyboard editing:** ⌘/Ctrl+D duplicates with a small step aside, ⌘/Ctrl+C and V copy and paste within the session, B, E, T and G pick a tool, and Esc drops the stroke being drawn. Keyboard help shows in Guided too (#332).
- **Snapping and align:** a dragged item pulls to the centre line, the chest line and other items' centres, with guide lines; rotation pulls to quarter turns; Alt places freely. Centre and On chest in the inspector (#336).
- **Restacking:** drag a layer by its grip, To front and To back in Pro, and ⌘/Ctrl+[ and ] (#342).
- **Pro colour:** a full picker, hex entry, the eyedropper where the browser has one, and the last 8 colours. Guided keeps the 8 named colours (#342).
- **Account votes on shared designs:** one vote per account, with a Vote / Voted button and the count. Signed out it says Sign in to vote. Votes carry over a republish. Guest voting is retired (#340).
- **My Studio:** real thumbnails, search, sort and Duplicate. First-run hints outline the control they're about (#346).
- **Terms of use** at `/terms`, accepted once before My Studio or the studio (#347, #349).
- **Delete account** at the bottom of My Studio, confirmed by typing the account's email (#347).
- **Takedowns:** an operator can take a shared design down with `scripts/moderation.mjs`, which also stops it being published again until the hold is cleared (#343).
- **Error pages:** a branded error page and 404, with Try again and a way home (#323).
- **Operations:** error reports through `/api/errors` (off until `SENTRY_DSN` is set), `/api/health`, a scheduled check of beta four times an hour (#337), and nightly backups of the database and stored files with a restore check (#347, #351).

### Changed
- **Painting is much faster:** a live stroke draws over a cached design instead of redrawing it for every point. Atlas work per frame went from 84–87 ms to 2.5–3.6 ms at 512 px, with identical pixels (#329).
- **A new brush stroke stays on top** of words and images, as it looked while drawing. Before, it dropped beneath them on release (#325).
- **Publish and share:** publishing, unpublishing and Copy link are announced and keep focus. The share page tells an outage from an unpublished design, offers Try again and "Make your own" (#328).
- **Navigation and accessibility:** a phone menu, a site footer with Privacy and Terms, page titles, a skip link, focus on route change and after rename or delete, arrow keys in every choice group, and a text description of the 3D view (#328).
- **Plain words:** no raw error codes, Sign in everywhere, and a Report link that's never missing (#328).
- **Shared and public request limits** count in the database instead of each server's memory, and public reads have their own limits (#343).
- **Beta** is served at `beta.fashionleadervote.com` (#330), and only master deploys (#327).

### Fixed
- **A palm on the screen** no longer ends or disturbs a pen stroke, on the panels or on the tee (#323).
- **A batch over a limit part way through** now says which limit, instead of failing silently (#323).
- **Republishing a version overwrote its stored pictures.** Stored views are now written once, and renders record their template and compiler version (#335, closes the #179 part).
- **Publish checks the drawn content** by hash, not only the document's revision (#334, #164).
- **Image colour swatches that did nothing** are gone (#332).
- **"Start from an example" could make two copies** after a lost response (#346).
- **Sign-in:** the code step survives a reload, and an ended session is explained (#328).
- **The demo reset failed** once the terms gate arrived, because it never accepted the terms for the demo account (#354).

### Known limits for the alpha
- **The browser journey was not run on staging for this candidate.** The hosted check passed its other 15 checks, including terms, votes, takedowns and account deletion (`docs/evidence/hosted-2026-11-11.md`), but the run can't read sign-in codes.
- **Real iPad and Pencil** haven't been tried with this candidate: pressure, palm handling and frame times were proven with simulated events only.
- **Error tracking is off** until `SENTRY_DSN` is set in Vercel (`docs/alerts.md`).
- **The terms wording** is a plain-language draft awaiting the owner's review.
- **Drawing after placing a word or image adds a paint layer,** so the 40-layer panel limit arrives sooner.
- **Marks near a side seam read narrower,** and brush dabs and base patterns draw in atlas proportions, as on rc.6.
- **After sign-out,** a direct database read with the old access token can still work until it expires, at most an hour (`docs/decisions.md`, 3 Nov).
- **The first request after a sign-in can fail on the local stack** ("JWT issued at future", PGRST303), as on rc.6.
- **WebKit stands in for recent Safari.** Real iPhone Safari and Android aren't tested.
- **Owner items:** rights (#138), brand and product decisions (#198), the claims questions (#199), branch protection (#192), the operator for alerts (#193), and validation and pitch work (#196, #197, #200, #201).

## 0.9.0-rc.6: alpha release candidate (9 Nov 2026)

The studio overhaul candidate. Four steps instead of six, Guided by default with a Pro tools switch, a white 3D stage, a new look across the site, and clearer sign-in failures. Delivered by #310–#318 and #320.

### Changed
- **Selected item is a properties panel:** Size and angle, then Colour, then, in Pro, Exact placement with position, opacity and Mirror to other side.
- **My Studio** shows designs as cards with a garment tile, the title, and Private or Published with an icon, three to a row on a laptop. The public name form and delete dialog match the new look.
- **New look, first step:** heavy sans headlines, a brighter red-to-orange brand on near-white, sentence-case controls and a new site header. Words on a garment keep their fonts.
- **Login on the landing goes to sign-in.** It used to jump to the waitlist.
- **Four steps instead of six:** Garment, Color & Pattern, Design, Preview & Publish, with a numbered stepper. Fit had nothing for the tee, and Preview and Publish are now one step. Old links to `?step=fit` and `?step=preview` still open the right step.
- **One main button per step, in the same place**: Use this garment, Continue, and Skip on the optional colour step. Back sits beside it.
- **Tools sit left of the panels on Design and right of the garment on every other step,** in one column that scrolls on its own, so nothing is cut off at laptop height. The camera views float over the bottom of the stage.
- **Try-on is opt-in.** Choosing a figure on Preview & Publish puts the tee on it, and choosing it again takes it off. Publishing takes the figure off first, so published pictures always show the tee alone. On phones and narrow tablets the try-on panel is hidden to keep publishing on screen, and the tee comes off the figure. A publish that stops short puts the figure back.
- **The studio's "Design / The house" switch** shows only in guest builds.
- **Guided by default, with a Pro tools switch.** Guided opens a new design on Garment, keeps one way to set the brush (Fine, Line, Bold), lets you drag, size and rotate a piece, and shows one hint at a time. Pro opens on Design and adds brush size, opacity and hardness, numeric position, mirroring to the other side, layer rename and duplicate, named checkpoints, Save this look and keyboard help, and turns the hints off. The switch is remembered on the device and never changes the design.
- **A tool rail replaces Draw / Tech:** Draw, Text, Graphics and Upload, each with its own panel; picking one changes only the panel shown. Selected item and Layers stay below.
- **Landing hero laid out as the mockup:** a three-line uppercase headline beside the live Draw, 3D and Graphics cards, one concept label for the cards, and a value strip with icons. Section headings are uppercase and the stage chips sentence case.
- **Every brand button** across the landing, My Studio, sign-in, the look page and the studio is sentence case and centred.
- **Each step says what it's for** in a heading and one line, as the mockups open each screen.
- **Garment step tells the truth:** a crew-neck, short-sleeve tee with four print areas, with named colours instead of hex codes. The tee is no longer called oversized or drop-shouldered, which its shape isn't.
- **Color & Pattern:** named colour swatches, the chosen colour shown by name and value, and pattern tiles that show their pattern.
- **Publishing** says Private or Published with an icon, and uses the shared buttons.
- **Pencil and palm:** once a pen has drawn, a resting hand no longer draws on the panels or on the tee. Pen pressure already reached both the panels and the tee.
- **Plain words:** Right sleeve and Left sleeve (named as worn), Selected item, Position, Rotate, Mirror to other side, Upload image, Layers, Serif, Medium and Large, Your text and Tap to place.
- **The 3D stage is a white studio, as in the mockups.** A white backdrop that greys slightly toward the floor, and a soft shadow, replace the dark stage, the tee fills about 70% of the frame instead of 37%, and the cloth has a project-made surface texture. The template is unchanged. Newly published pictures get the new look; stored ones stay as they were.

### Added
- **View buttons under the 3D on Design:** Front, 3/4, Back, both sleeves and Orbit, to check a side while designing.
- **Guides on the front and back panels:** a faint chest line, a centre line, and the collar band marked as not printing, measured on the template so they show where marks really land. Display only, never in the design or its pictures.
- **Shared UI parts** for buttons, tools, choices, swatches, sliders, panels and steps, with Lucide icons. The studio panels move onto them as they're rebuilt.

### Fixed
- **A shared design's first picture was over its 3 s budget on slow connections,** waiting behind the page's scripts. It now loads first; the page's controls follow a little later.
- **The Pro tools switch** no longer hides the P of its own label, and its knob stays inside the track.
- **On phones the tools covered the bottom of the tee.** The 3D stage now ends where the tools begin on every step, so the whole tee shows above them, and the tools scroll when a short screen leaves little room.
- **Moving between steps restarted the 3D preview,** replaying its intro and telling Publish the preview would be "back" when nothing was wrong. The canvas now stays mounted across steps, and while it starts Publish says so in muted text.
- **A page behind sign-in stayed blank when the sign-in service couldn't be reached.** It now says it's opening and, after 6 seconds, that it's still connecting, with Try again. It keeps waiting rather than sending a signed-in person to sign in.
- **A sign-in email that failed to send told people to check their connection.** It now says the code couldn't be sent, and an outage of the sign-in service no longer blames the connection either (#145).
- **The email limit for the hour said to wait a minute.** The message now says to try again in an hour if it keeps appearing (#145).

### Known limits for the alpha
- **The browser journey was not run on staging for this candidate.** The hosted check passed its other 11 checks with none failed, but the run had no way to read sign-in codes, so sign-in and the journey on staging were last proven on rc.5 (4 Nov). The studio overhaul has not been through them there.
- **First-image time on staging was not re-measured for this candidate.** The local production build gives 1.42 to 1.45 s on Fast 3G.
- **The first request after a sign-in can fail on the local stack.** When the database API has been quiet for 30 seconds or more, it can refuse a token issued moments earlier ("JWT issued at future", PGRST303), and that request returns a server error. In the demo walk the list retried and My Studio showed every design a second later. Not seen in any test failure, and not known whether staging does the same.
- **Marks near a side seam read narrower:** the torso is an oval, so shapes are true across the central half.
- **Brush dabs and base patterns draw in atlas proportions:** on a sleeve a dab looks about 1.7:1 tall, and a check's cells aren't square.
- **A very large design** may not fit the copy made as the page goes away, so an instant reload can still lose its last stroke.
- **After a full page navigation straight after a rename,** My Studio can briefly show the old name.
- **After sign-out,** a direct database read with the old access token can still work until it expires, at most an hour (`docs/decisions.md`, 3 Nov).
- **The remaining decisions** keep these differences from the PRD: the input limits, no reset camera, pruned autosaves, a manual takedown, two pattern colours from ground and brush, no confirmation on unpublish, and the thin side-on view (`docs/decisions.md`, 2 Nov).
- **Stored renders** don't carry a template or compiler revision, which needs a migration (part of #179).
- **WebKit stands in for recent Safari.** Real iPhone Safari and Android aren't tested, and editing on phones isn't claimed (#191).
- **Local draft restore** re-imports on `@1`, so it loses the true-shape drawing. Cloud designs and their recovery aren't affected.
- **Owner items:** rights (#138), brand and product decisions (#198), the claims questions (#199), branch protection (#192), the operator for alerts (#193), and validation and pitch work (#196, #197, #200, #201).

## 0.9.0-rc.5: alpha release candidate (4 Nov 2026)

The freeze candidate. Closes the requirements audit's proof gaps, runs sign-in and the browser journey on staging for the first time, and fixes what that work found.

### Added
- **Description field** on a design (#304).
- **Off-panel note** when under 30% of a layer is on its panel. A layer's centre always stays on the panel, so none is ever fully off (#304).
- **Tool hints and an example design,** which opens as a private copy using only paint and text (#214, #304).
- **The 3D preview says when it isn't the whole design,** and publishing waits for it (#164, #302).
- **`pnpm demo:preflight`** checks everything the demo needs and says what to fix (#307).
- **Third-party notices,** linked from the privacy page (#303).
- **Proof tests** for the audit's remaining rows (#293 to #297, #306).

### Changed
- **Images and words keep their shape** on the 2D panel and on the tee, on new template `@3`. The panels take each region's real shape. Designs on older templates keep their look (#298).
- **One name:** Fashion Leader Vote, including the sign-in email (#303).
- **Only what the alpha can do is shown:** Gradient, non-tee shapes, sample stills, the sample board, cm sliders and sample sizes are hidden or gone unless concepts are on (#303).
- **Waitlist wording** offers news, with no invite or date (#303).
- **API functions run in Dublin,** next to the database. On staging, first public image went from 3.72 s to under 1.8 s (#306).
- **CI** splits the browser tests into two jobs, and keeps Supabase's ports free (#300, #307).

### Fixed
- **A drag on the tee outside the Design step painted on the saved design** instead of turning the view (#296).
- **A stroke followed at once by a reload was lost.** It's now offered back (#301).
- **A word still waiting for its font could be missing from a published picture** (#302).
- **Every refused upload said "This image cannot be used".** Each now gives its reason (#294).
- **A design that couldn't open still showed panels to draw on,** and those strokes went nowhere (#301).
- **The server stored template versions no app can open** (#301).
- **Enter in the word box did nothing** (#305).
- **The privacy page said three pictures,** and didn't mention pages already open (#293).

### Known limits for the alpha
- **Marks near a side seam read narrower:** the torso is an oval, so shapes are true across the central half.
- **Brush dabs and base patterns draw in atlas proportions:** on a sleeve a dab looks about 1.7:1 tall, and a check's cells aren't square.
- **A very large design** may not fit the copy made as the page goes away, so an instant reload can still lose its last stroke.
- **After a full page navigation straight after a rename,** My Studio can briefly show the old name.
- **After sign-out,** a direct database read with the old access token can still work until it expires, at most an hour (`docs/decisions.md`, 3 Nov).
- **The remaining decisions** keep these differences from the PRD: the input limits, no reset camera, pruned autosaves, a manual takedown, two pattern colours from ground and brush, no confirmation on unpublish, and the thin side-on view (`docs/decisions.md`, 2 Nov).
- **Stored renders** don't carry a template or compiler revision, which needs a migration (part of #179).
- **WebKit stands in for recent Safari.** Real iPhone Safari and Android aren't tested, and editing on phones isn't claimed (#191).
- **Local draft restore** re-imports on `@1`, so it loses the true-shape drawing. Cloud designs and their recovery aren't affected.
- **Owner items:** rights (#138), brand and product decisions (#198), the claims questions (#199), branch protection (#192), the operator for alerts (#193), and validation and pitch work (#196, #197, #200, #201).

## 0.9.0-rc.4: alpha release candidate (3 Nov 2026)

Fixes from the rc.3 demo walk and the first hosted check, plus proof for the risky gaps in the requirements audit (`docs/evidence/requirements-rc.md`). No new migrations since rc.3.

### Added
- **Staging:** the Vercel Production environment is now staging, on its own Supabase project. A first hosted check is recorded in `docs/evidence/hosted-2026-11-03.md` (#287).
- **Proof tests** for access and accounts (#284), saving and data (#285), and the right public version (#288). The audit's Gap (proof) rows went from 65 to 42. The rest were judged lower risk and stay open.

### Fixed
- **API functions crashed on deploy** with a missing module, because their shared code wasn't included. rc.3 has this bug on Vercel; the local demo isn't affected (#286).
- **The steps over the dark 3D scene were hard to read.** The step labels, Continue and the design title were dark text on the dark scene. The header now has a solid background and the scene starts below it. Published images are unchanged (#289).
- **The Preview step's sleeve buttons were swapped** and framed the sleeve behind the page's controls. Published images weren't affected (#283).

### Known limits for the alpha
- Staging has no custom email (SMTP) yet, so sign-in can't work there: the Free tier refuses the code email template. The browser journey and real-inbox sign-in are unproven on staging, and the demo stays local (#186, `docs/decisions.md`, 3 Nov).
- After sign-out, the refresh token stops working and the app's API refuses the session straight away, but a direct database read with the old access token can still work until that token expires, at most an hour (`docs/decisions.md`, 3 Nov).
- The audit's ten decisions keep these differences from the PRD: the input limits, no reset camera, no off-panel warning, no stale preview state, pruned autosaves, a manual takedown, two pattern colours from ground and brush, no confirmation on unpublish, and the thin side-on view (`docs/decisions.md`, 2 Nov).
- WebKit stands in for recent Safari. Real iPhone Safari and Android aren't tested, and editing on phones isn't claimed (#191).
- A stroke can be lost if the page reloads immediately after it, with no recovery prompt. With a gap of 100 ms or more, the prompt appeared and the stroke was kept (found in the rc.3 checklist).
- Deferred past the freeze: a revision-tagged atlas (#164).
- Owner items: rights (#138), the contact email (#195), branch protection (#192), the operator for alerts (#193), the claims-audit questions (#199), and validation and pitch work (#196–#201).

## 0.9.0-rc.3: alpha release candidate (2 Nov 2026)

Fixes and decisions from the requirements audit (`docs/evidence/requirements-rc.md`, `docs/decisions.md`, 2 Nov). One new migration since rc.2.

### Added
- **Left and right cameras:** the preview's camera bar now offers wearer's right and wearer's left, alongside front, three-quarter, back and orbit (#281).
- **History says what it keeps:** the 100 latest autosaves, plus every checkpoint, restore and published version (#281).
- **Requirements audit:** every PRD acceptance statement, with what proves it (#279).

### Fixed
- **Clearing your public name now takes it off live pages.** The studio already said so, but publications kept their own copy. A new name still waits for the next publish (migration `20261106090000_flp_clear_public_name`, #281).
- **A design with an image that hasn't loaded can't be published,** because the image would go public as a placeholder (#280).
- Public pages and images carry `noindex` (#280).
- The "not available" page's title no longer repeats the site name (#280).
- The pattern picker follows the design through undo, redo and reopening (#279).

### Known limits for the alpha
- Not hosted yet: staging and production need a hosted Supabase project (#186). The hosted checks are listed on that issue.
- The audit's ten decisions keep these differences from the PRD: the input limits, no reset camera, no off-panel warning, no stale preview state, pruned autosaves, a manual takedown, two pattern colours from ground and brush, no confirmation on unpublish, and the thin side-on view (`docs/decisions.md`, 2 Nov).
- WebKit stands in for recent Safari. Real iPhone Safari and Android aren't tested, and editing on phones isn't claimed (#191).
- Found after the tag: the Preview step's two new sleeve buttons are swapped and frame the sleeve behind the page's controls. Published images aren't affected. Fixed for the next candidate.
- A stroke can be lost if the page reloads immediately after it, with no recovery prompt. With a gap of 100 ms or more, the prompt appeared and the stroke was kept (found in the rc.3 checklist).
- Deferred past the freeze: a revision-tagged atlas (#164).
- Owner items: rights (#138), the contact email (#195), branch protection (#192), the operator for alerts (#193), the claims-audit questions (#199), and validation and pitch work (#196–#201).

## 0.9.0-rc.2: alpha release candidate (1 Nov 2026)

Demo polish before the 12 Nov freeze (`docs/decisions.md`, 1 Nov), plus the visual matrix review and the last local P0 proofs. No new migrations since rc.1.

### Added
- **Sleeve views on the public page:** publishing captures five views (front, three-quarter, back, wearer's right and left sleeves). Designs published with three views stay public with those three (#179, #263).
- **Numeric transforms:** X, Y, size and turn fields in the Tech inspector. Typing, Enter or arrow keys (Shift for steps of 10) make one undo step each, and invalid values are refused with a message (#156, #262).
- **Import preview:** a design brought from the landing page shows before and after, with what changed, and is created only when you choose. Its images are uploaded to your account. A failed upload stops before anything is saved and offers to try again or create the design without that image (#141, #261).
- **Glyph validation** for the bundled text faces, plus restore fixtures for both template versions (#155, #165, #260).
- **Timing telemetry:** sampled save-acknowledgement and edit-to-render timings go through `/api/events`, name-only, with proposed alert thresholds documented (#193, #265).
- **Backup and restore rehearsal:** `scripts/backup.mjs` and `scripts/restore-check.mjs` dump the database and storage, restore them into a separate database and check sources, render hashes, revocations and deletions; the rollback runbook is in `docs/backup-restore.md` (#194, #266).
- **Proof tests** for independent panels through restore and publish, Clear and erase isolation, retryable account deletion, and the guest board closed on the server (#153, #159, #151, #144, #273).
- **Visual and browser matrix** (`VISUAL_MATRIX=1`): four tees, six camera angles and the public page at 390 px in Chromium and WebKit, reviewed and approved by the owner (#166, #191, #268).

### Changed
- **On-demand 3D rendering:** an idle studio draws nothing, so it uses far less CPU and battery. Two open tabs no longer slow each other down (#264).
- **Sleeve camera seats:** the wearer's left and right views look at the sleeve from behind and to the side, so the print reads (#269).
- **Base stripes and checks** use the picked colour at full strength instead of a 55% tint. Designs imported from the prototype keep their look (#271).
- **Landing claims:** the waitlist count, the free-access offer, "Premium finish" and "Studio-ready" are removed; fit, materials and the sample ranking are labelled as concepts. The audit is in `docs/claims-audit.md` (#199, #272).

### Fixed
- **The eraser only erases its own layer.** On a fully opaque paint layer it used to cut through the words, graphics, base pattern and paint beneath. The live preview while dragging now matches what is committed (#159).
- Landing designs' images could never upload, because the security policy blocks `fetch` on data URLs; they're now decoded directly (#261).
- The in-place word editor was as narrow as the word's frame, so a short word in large type scrolled inside it (found in the rc.2 demo dry run, #276).
- "Publish…" sometimes ignored the first click: a status line under the button disappeared as the 3D view loaded and moved the button mid-click (#270).

### Known limits for the alpha
- Not hosted yet: staging and production need a hosted Supabase project (#186). The hosted checks are listed on that issue.
- The tee reads very thin from exactly side-on; front, back, three-quarter and sleeve views are credible (owner review, #166).
- WebKit stands in for recent Safari. Real iPhone Safari and Android aren't tested, and editing on phones isn't claimed (#191).
- Deferred past the freeze: a revision-tagged atlas (#164).
- The "not available" page's title repeats the site name ("Fashion Leader Vote — Fashion Leader Vote"); cosmetic.
- Owner items: rights (#138), the contact email (#195), branch protection (#192), the operator for alerts (#193), the claims-audit questions (#199), and validation and pitch work (#196–#201).

## 0.9.0-rc.1: alpha release candidate (1 Nov 2026)

The first release candidate of the FLP PRD v1.1 alpha: an owned, signed-in T-shirt studio with cloud saving, history, and revocable public sharing. Everything below is verified against local Supabase and in CI. The hosted environment and the hosted checks are still to come (#186, checklist on that issue). Scope decisions and deferrals are in `docs/decisions.md`.

### Accounts and the studio
- Email-code sign-in with account-scoped sessions. A session the server rejects is refreshed once, otherwise ended (#221, #235).
- My Studio lists your designs, with rename, delete (with confirmation) and a public name (#229, #237).
- Owner isolation is enforced by row-level security and owner-checked write functions; another account gets a plain 404 (#222).
- Deleting an account removes its designs, history, publications and stored files (#231, #258, `scripts/delete-account.mjs`).
- In the alpha, the guest board and vote paths are retired and refuse writes on the server (#237, #249).
- Reads retry a brief server or network failure. A failed profile read no longer shows your public name as blank (found in the rc.1 demo dry run).

### Editing the T-shirt
- One canonical v2 document (`docs/canonical-document.md`) for the front, the back and both sleeves, named from the wearer's side. Draw and Refine share it, with one undo history (#216, #217, #223, #226, #227).
- Fixed: back prints read mirrored from behind (template `@2`); the Draw layout overlapped; sleeves were mislabelled (#239).
- Images upload privately and are validated on the server (PNG/JPEG only, no SVG or HTML, decompression bombs refused, metadata stripped) (#228).
- Limits are shown before a save could fail, and grouped undo/redo goes back at least 50 steps (#243).
- Keyboard: a layer list with move, hide and delete, arrow-key nudges, and undo shortcuts (#248).
- Clear asks first and clears only the panel you're drawing on. Words are never cut short. Uploaded images select by their real shape (#249, #250).
- Older designs open through an explicit import adapter, which explains what it changed (#219, #250).

### Saving, history and recovery
- Autosave after 2 s of quiet. One request at a time, one key per revision, conflicts shown as "Changed elsewhere" with a choice (#229).
- Save acknowledgement p95 is 110–255 ms locally (`docs/baseline.md`) (#252).
- History with named checkpoints, preview, and restore as a new version (#233).
- Local recovery per account, design and tab. One tab's save never drops another's unsaved copy, and a design opens even when browser storage is slow (#234, #255).
- Quotas (20 designs, 100 named checkpoints, 100 MB of uploads), autosave retention, and per-account rate limits with a paused-and-retrying save state (#241).

### Publishing and the public page
- Publish an exact saved version after reviewing it. Republishing keeps the link, and unpublishing or deleting a design ends it at once (#232).
- Public pages and images are never cached. The published title stays as published until you publish again (#249, #250).
- Open Graph link previews, with publication race tests (#236).
- The public page shows its first image in about 2.1 s on slow 3G (was 4.1–4.6 s) and works without WebGL (#257).
- Public images are served only if their bytes match the hash recorded at upload (#258).
- The disclaimer reads "Creator-supplied preview, not a certified fit or manufacturing render." (#250).

### Rendering
- Render parity for collar trim, brush and layer opacity, stripe and check spacing, and still framing; missing images show a placeholder (#254).
- If WebGL is lost or missing, the 2D panels keep working, and publishing explains why it can't capture views (#242).
- The Preview tee sits correctly on the fit mannequin (#240).

### Security, privacy and operations
- Content-Security-Policy and security headers on every route, cross-origin writes refused, and HTML-injection fixture tests (#253).
- A privacy page, "Report this design", and aggregate usage counts with no identifiers (#244).
- Runbooks:
  - deploy (`docs/deploy.md`, #246);
  - demo (`docs/demo.md`, `scripts/demo-reset.mjs`, a recorded fallback, #256);
  - orphan and account cleanup (#241, #258).

### Quality gates
- CI runs the typecheck, build, unit tests, a bundle-size budget, database (pgTAP) tests, API integration tests and the Playwright browser suite on every PR (#238, #242, #245).
- Coverage includes:
  - the failure-injection matrix (offline, 429, 500, reload races, two tabs, full storage, session expiry) and the route-by-route isolation table (#251);
  - an accessibility scan and overflow checks (#245, #258).

### Known limits for the alpha
- Not hosted yet: staging and production need a hosted Supabase project (#186).
- Deferred past the freeze: a revision-tagged atlas (#164), sleeve and four-view public renders (#179), and numeric transform inputs (#156).
- Owner items: rights confirmations (#138), the contact email (#195), branch protection (#192), the re-estimate (#137), and validation and pitch work (#196–#201).
