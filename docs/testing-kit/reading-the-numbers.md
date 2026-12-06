# How to read the numbers

The admin's **Validation** tab answers one question: *do the people who try the beta make something, share it, and come back?* Everything there comes straight from the database, so it's exact, but it only covers people with an account. Visits, sharing and where people get stuck are in **PostHog** (linked from the admin's Overview), and are anonymous.

Every card has its own **dates** and its own **Download CSV** (it opens in Excel, Numbers or Google Sheets). The dates are whole days in UTC, both ends included.

## The funnel

Accounts that **signed up in the dates you picked**, and how many of them ever:

1. **Created a design**: they saved at least one design.
2. **Published a design**: they made one public.
3. **Got a vote from someone else**: another account voted for one of their designs.

**Of sign-ups** is each step as a share of everyone who signed up. **Of the step before** is how many got through from the previous step: the step with the lowest share is marked as the **biggest drop**, and that's the place to look first.

**Beside the funnel** shows things that aren't steps in order: voting on someone else's design, answering "Would you wear it?", and sending in-app feedback.

**Sharing** isn't in the database (people copy a link or tap a share button, and nothing is stored). In PostHog, build a funnel of `share_link_copied` or `shared`, then a page view of `/s/:slug`, then `make_your_own_clicked`, then `design_created`. Each visitor in PostHog is one page load, so read those steps as counts side by side, not as one person's path.

Admin accounts are left out of the funnel and the cohorts, so the team's own testing doesn't count.

### What good looks like (rough guides for a beta, not targets)

| Step | Worry below | Healthy above |
| --- | --- | --- |
| Created a design, of sign-ups | 50% | 70% |
| Published, of those who created | 15% | 30% |
| Got a vote, of those who published | 30% | 60% |

A low **created** share means the way into the studio is the problem (sign-in, the terms screen, the first screen of the studio). A low **published** share means people make something but don't think it's worth showing, or can't find Publish. A low **got a vote** share means published designs aren't reaching voters: that's acquisition, not the studio.

## Weekly cohorts and retention

Each row is the people who signed up in one week (UTC, Monday to Sunday). **Came back in 7 days** counts the people who did something again, such as saving a design, voting, picking in Compare two, answering, commenting or sending feedback, on a **later day** within 7 days of signing up. Just opening the site without doing anything doesn't count.

- A week marked **Still filling in** is less than two weeks old, so some of its people haven't had their 7 days yet. Don't compare it with older weeks.
- Look at the trend down the column, not one week: with a handful of sign-ups a week, one person moves the share a lot.
- After a change ships, compare the weeks after it with the weeks before.

## "Would you wear it?"

After someone votes on a shared design, they can answer **Would you wear it?** (Yes or No), pick tags (Fit, Colour, Graphic, Fabric), and leave a note. One answer per person per published version.

- **The big number** is the share of answers that were Yes, across every design in the dates.
- **Per design** shows which designs people would actually wear, not just like. A design with many votes but few Yes answers is admired, not wanted.
- **What people pointed at** splits each tag by Yes and No. A tag that comes mostly with No (for example Fit) is a reason people wouldn't wear the designs. Mostly with Yes, it's what they liked.
- **Latest notes** are the voters' own words: read them all, they're short.

## In-app feedback

The **Feedback** tab sits halfway down the right edge of every page of the site. It asks "How's it going?" (1 to 5) and "What would make it better?", and records the page, the garment open in the studio, and the window size, but nothing personal except the account (if signed in). People can tick **Email me back**; only then does the admin show their email.

- The **average** and the **spread** show the mood. Read the 1s and 2s first, and look at the page they came from.
- One person can send at most five in an hour, so a flood is unlikely; signed-out feedback is limited for everyone together.

## A weekly routine (15 minutes)

1. **Funnel**, last 7 days and last 30 days: has the biggest drop moved?
2. **Cohorts**: the newest complete week's "came back" share, against the weeks before.
3. **Would you wear it?**: the Yes share, and read every new note.
4. **In-app feedback**: read everything new; reply to anyone who ticked Email me back.
5. **PostHog**: the sharing funnel above, and the friction board (rage clicks, errors, idle steps) for the page with the biggest drop.
6. Write down three things: what changed, what you think caused it, and what to try next.
