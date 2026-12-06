# Moderated usability test: the studio

A 30-minute session with one person, on a laptop, run by one moderator (and one note-taker if you can). Five tasks cover the whole loop: make a tee, put a graphic on it, change what it's made of, share it, and vote. It replaces nothing in the older Guided/Pro test (`docs/usability-test.md`); this one is for non-designers.

## Before the session

- [ ] A fresh account for the tester, made with their own email at the start of the session (they sign in with a code, so they need their inbox open on their phone or laptop).
- [ ] The site open at the home page, in a private window, at full screen. Laptop: 1366×768 or larger. Mouse or trackpad, whichever they use every day.
- [ ] At least four published designs by other people on the Vote page, so Compare two has pairs to show. Check on the morning of the test.
- [ ] Screen and voice recording, with their consent (ask on the recording too).
- [ ] This page printed, or open on a second screen, with a timer.
- [ ] The SUS questionnaire ready (printed or as a form).

## What to say at the start

Read this out, in your own words:

> Thanks for helping. We're testing the website, not you: if something is hard, that's our problem to fix, and it's exactly what we need to see. Please think aloud: say what you're looking for, what you expect to happen, and what surprises you. I can't help you during the tasks, but I'll answer any questions at the end. You can stop at any time.

During the tasks, answer questions only with: "What would you expect?", "Where would you look?" or "What would you do if I weren't here?". Never point at the screen.

## Rules for each task

- Read the task aloud, exactly as written, and hand them the card if you printed one.
- Start the timer when you finish reading. Stop at success, when they say they would give up, or at **5 minutes**.
- Score each task: **Success** (on their own), **Assisted** (needed one hint), or **Fail** (gave up, ran out of time, or needed more than one hint).
- If they fail a task that a later task depends on, set it up for them (for example, put a graphic on the tee) and carry on.

## Task 1: Create a tee

> "You want to design your own T-shirt. Start a new one."

**Success:** the studio is open with a tee on screen (the address is `/create`), after signing in if asked.

**Observe**

- Where they click first on the home page. Do they find the way in without scrolling?
- Sign-in by email code: do they understand they need to check their email? Time from asking for a code to typing it.
- The terms screen: do they read it, skim it, or look for a way around it?
- First reaction to the studio: what do they say they see? Do they notice the 3D tee and the flat sides?

## Task 2: Add a graphic and make it bigger

> "Put a graphic on the front of the shirt, then make it bigger."

**Success:** a graphic sits on the Front panel and is visibly larger than when it was placed.

**Observe**

- Do they find **Graphics** in the rail on the left? Do they try Upload or Draw first?
- Where do they expect the graphic to land, and is that where it went?
- Resizing: do they drag a corner handle, use the size field, or try to pinch? Do they resize on the flat panel or on the 3D tee?
- Do they notice the selection bar and what's on it? Any accidental moves or deletes? Do they use Undo?

## Task 3: Change what the shirt is made of

> "Now change the colour and the fabric of the shirt."

**Success:** the base colour is different from the starting one **and** a fabric other than the default is applied (both under **Materials**).

**Observe**

- Do they look for **Materials** in the rail, or expect colour to be on the graphic?
- The Colour, Fabric and Surface tabs: do they find the Fabric tab without help?
- Do they look at the 3D tee to check the result? Do they turn it to see it from another side?
- Words they use for fabrics and finishes. Write them down verbatim.

## Task 4: Publish and share it

> "You're happy with it. Share it so a friend can vote on it, and copy the link you'd send them."

**Success:** the design is published, and the share link is copied (the button reads **Link copied**).

**Observe**

- Do they find **Publish** (top right, and in the rail)? Do they understand that publishing makes it public?
- The title and the review step: do they change the title? Anything they hesitate over?
- Do they understand the difference between saving (automatic) and publishing?
- Which share option do they reach for (Copy link, a social button, download)?
- Ask afterwards: "Who would you send this to?"

## Task 5: Vote with Compare two

> "Now have a look at other people's designs and vote for the ones you like, comparing two at a time."

**Success:** at least **three** picks made in Compare two on the Vote page.

**Observe**

- Do they find **Vote** in the top bar, then **Compare two**?
- Do they understand that they pick the one they would rather wear? How long does each pick take?
- After a vote on a single design, do they notice **Would you wear it?** and answer it?
- Do they look at the Ranking? Do they expect to see their own design there?

## After the tasks (5 minutes)

First, hand over the **SUS questionnaire** before talking, so your conversation doesn't colour it.

Then ask these, and write the answers down word for word:

- "What was the hardest part?"
- "What, if anything, surprised you?"
- "Would you use this again? What for?"
- "If you could change one thing, what would it be?"
- "Would you wear the shirt you made? Would you pay for it? Roughly how much?"

Last, thank them, and mention the **Feedback** tab on the right edge of every page in case they think of anything later.

## Note-taking sheet

Copy this table once per tester.

| Task | Result (Success / Assisted / Fail) | Time | First click | Wrong turns and quotes |
| --- | --- | --- | --- | --- |
| 1. Create a tee | | | | |
| 2. Graphic, bigger | | | | |
| 3. Colour and fabric | | | | |
| 4. Publish and share | | | | |
| 5. Compare two | | | | |

SUS score: ____ (see the SUS page for the sum).

## After all the sessions

- Count Success / Assisted / Fail per task across everyone. With five testers, a task that two or more fail is a real problem; fix it before adding anything.
- Group the wrong turns and quotes into themes (findability, words, 3D, publishing, trust). Each theme gets one sentence and the number of testers who hit it.
- Write the results and what you decided in `docs/decisions.md`, with the date.
- Check the in-app feedback from your testers in the admin, under **Validation → In-app feedback**.
