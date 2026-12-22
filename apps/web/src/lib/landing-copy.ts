import { listRailGarments } from './garments.ts'

/** "Gown, Tee and Hoodie" from the names the studio actually offers. */
function englishList({ items }: { items: readonly string[] }) {
  if (items.length <= 1) {
    return items[0] ?? ''
  }

  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

const STUDIO_GARMENTS = englishList({ items: listRailGarments().map((garment) => garment.label) })
const STUDIO_GARMENT_COUNT = listRailGarments().length

/**
 * Every word on the landing page, in one place (docs/claims-audit.md). The
 * sections, the prerendered HTML, the FAQ structured data and the claims
 * test all read from here, so what search engines read and what people see
 * can't drift apart. `claim` mirrors the audit: `working` is in the alpha
 * today; `concept` must be shown with a Concept preview badge.
 */

export type ClaimState = 'working' | 'concept'

export type LandingFaqItem = { question: string; answer: string }

export const LANDING_SEO = {
  title: 'Design garments in 3D · Fashion Leader Vote',
  /** The landing's tab label; `pageTitle` adds the brand. */
  label: 'Design garments in 3D',
  description:
    'Design garments in 3D in your browser: colour, fabric, patterns, drawing, words and graphics. Publish to Vote and see what people pick.',
  imageAlt: 'Fashion Leader Vote: sketch it, see it in 3D, put it to the vote.',
} as const

export const LANDING_NAV = [
  { href: '#flow', label: 'How it works' },
  { href: '#features', label: 'Features' },
  { href: '#vote', label: 'Voting' },
  { href: '#faq', label: 'FAQ' },
] as const

export const LANDING_COPY = {
  header: {
    /** The email sign-up (`/sign-in`): a one-time code, the account made on first sign-in. */
    signUp: 'Sign up',
  },
  hero: {
    eyebrow: '3D garment studio · Early alpha',
    lines: ['Sketch it.', 'See it in 3D.'],
    accent: 'Put it to the vote.',
    lead:
      'Pick a garment, colour it, draw on it, add words and graphics, and watch it change in 3D as you go. No pattern-making, nothing to install.',
    /** The interactive demo's lead (`VITE_FLP_LANDING_DEMO`): the old hero, kept behind the flag. */
    demoLead:
      'Draw, type or add a graphic on a T-shirt and watch it change in 3D as you go. No pattern-making, nothing to install.',
    tryIt: 'Try it right here, no sign-up.',
    cta: 'Start creating',
    ctaNote: 'Open the studio with no account. Sign up when you want to save or publish.',
    /** With the interactive demo on: the hero sketch is carried into the studio. */
    demoCtaNote: 'Open the studio with no account. Sign in when you save or publish. Your sketch comes with you.',
    secondary: 'See how it works',
    proof: ['Front, back and both sleeves', 'Private until you publish', 'Runs in your browser'],
    padLabel: 'Draw here',
    /** Where the pad's ink lands, by the side picked below it. */
    padHint: {
      front: 'It lands on the front of the tee.',
      back: 'It lands on the back of the tee.',
      left: 'It lands on the left sleeve.',
      right: 'It lands on the right sleeve.',
    },
    graphicsHint: 'Click one, or drag it onto the tee.',
    /** On touch: tap to add, drag to move (client clip 4, 11 Dec). */
    graphicsHintTouch: 'Tap one to add it to the tee.',
    /** Shown under the graphics, not only as a tooltip. */
    graphicsCaption: 'Drag onto the tee or the pad',
    graphicsCaptionTouch: 'Tap one to add it to the tee',
    inkLabel: 'Ink',
    /** The dock's word field: the word goes on the side in view, in the ink picked. */
    wordLabel: 'Type a word',
    wordPlaceholder: 'Your word',
    wordHint: {
      front: 'It goes on the front, in the ink picked.',
      back: 'It goes on the back, in the ink picked.',
      left: 'It goes on the left sleeve, in the ink picked.',
      right: 'It goes on the right sleeve, in the ink picked.',
    },
    graphicsLabel: 'Add a graphic',
    viewsLabel: 'Turn it',
    /** What a drag on the 3D tee does. */
    surfaceLabel: 'On the tee',
    surfaceTurn: 'Turn',
    surfaceDraw: 'Draw',
    /** What one and two fingers do, by mode (touch screens). */
    surfaceTouchHint: {
      turn: 'Swipe sideways to turn it. Tap a logo, then drag it.',
      draw: 'One finger draws. Two fingers turn it.',
    },
    logoSelected: 'Logo selected',
    logoSmaller: 'Smaller',
    logoLarger: 'Larger',
    logoRemove: 'Remove',
    /** Shown under "Logo selected" (client clip 1, 11 Dec: the hint was only a tooltip). */
    logoHint: 'Tap a logo, then drag it.',
    live: 'Live',
    spin: 'Spin it in 3D',
    drag: 'Drag to turn it',
    loading: 'Loading 3D…',
    posterAlt: 'A white T-shirt with a small gold crown printed on the chest',
    noWebgl: 'This browser can’t show 3D. You can still sketch, and the studio explains what it needs.',
    sceneFailed: 'The 3D preview couldn’t start here. Your sketch still works, and Start creating opens the full studio.',
    sceneSlow: 'The 3D preview took too long to load, so here’s the still picture. Your sketch still works, and Start creating opens the full studio.',
  },
  /**
   * Under the hero's dock: what the studio adds to this demo, each with a
   * real capture of the editor (`pnpm e2e landing-strip-captures`). `flag`
   * items show only where that feature is on (`studioStripItems`).
   */
  strip: {
    title: 'This is a taste. In the studio:',
    cta: 'Start creating',
    /** One picture per thing the studio does, in design order. */
    items: [
      { id: 'garments', label: `${STUDIO_GARMENT_COUNT} garments to start from` },
      { id: 'colour', label: 'Any colour' },
      { id: 'fabric', label: 'Cotton, denim, silk and more' },
      { id: 'patterns', label: 'Stripes, check and prints' },
      { id: 'draw', label: 'Brush, eraser and fill' },
      { id: 'text', label: 'Words in many type faces' },
      { id: 'graphics', label: 'Graphics, or your own images' },
      { id: 'trims', label: 'Pockets and buttons', flag: 'trims' },
      { id: 'shape', label: 'Shape it point by point' },
      { id: 'sketch', label: 'Redraw its outline', flag: 'sketch' },
      { id: 'shoot', label: 'On a model, in a setting' },
    ] as ReadonlyArray<{ id: string; label: string; note?: string; flag?: 'trims' | 'sketch' }>,
  },
  /**
   * The hero's trailer: a recording of the studio, cut to a few seconds a
   * step (e2e/demo-recording.spec.ts, scripts/bake-landing-clip.mjs). One
   * caption per cut, keyed by the cut's id in `trailer-cut.json`.
   */
  trailer: {
    label:
      'A 30-second recording of the studio: a finished design, then how it was made. A garment is picked, coloured, given a fabric and a pattern, drawn on, given words, graphics, pockets and buttons, turned in 3D, shown on a model in a setting, published and voted on.',
    play: 'Play',
    pause: 'Pause',
    captions: {
      finished: 'Made in the studio',
      garment: 'Pick a garment',
      colour: 'Choose its colour',
      fabric: 'Pick a fabric',
      gradient: 'Blend two colours',
      pattern: 'Add a pattern',
      draw: 'Draw on it',
      text: 'Add your words',
      graphics: 'Add graphics',
      trims: 'Pockets and buttons',
      turn: 'Turn it in 3D',
      shoot: 'On a model, in a setting',
      publish: 'Publish it',
      vote: 'Let people vote',
    } as Record<string, string>,
  },
  /** "Made in the studio": finished designs under the hero, each with its page. */
  showcase: {
    eyebrow: 'Made in the studio',
    title: 'Designs to start from.',
    lead: 'Each one was made in the studio with the same tools you get. Open one to see it in 3D, or remix it into a design of your own.',
    open: 'Open',
    remix: 'Remix this design',
    /** Where a design isn't published on this site yet: the studio instead. */
    start: 'Start your own',
    by: 'Made in the studio',
  },
  steps: {
    eyebrow: 'How it works',
    title: 'From idea to garment to crowd.',
    lead: 'Three moves. No design degree required.',
    items: [
      {
        number: '01',
        name: 'Idea',
        title: 'Draw, type or add a graphic.',
        body: 'Brush, eraser and fill. Your own words. Curated graphics, or your own PNG or JPEG.',
      },
      {
        number: '02',
        name: 'Garment',
        title: 'See it on the tee, live.',
        body: 'Every stroke lands on a 3D T-shirt as you make it. Turn it around and design the front, back and both sleeves.',
      },
      {
        number: '03',
        name: 'Crowd',
        title: 'Publish it. Collect votes.',
        body: 'When a version feels right, publish it to Vote and collect votes, or keep it to a private link. Either way it gets its own page to share.',
      },
    ],
  },
  features: {
    eyebrow: 'The studio',
    title: 'Everything you need to design a tee.',
    titleAccent: 'Nothing you need to learn.',
    lead: 'One screen, four tools, and the garment right beside you the whole time.',
    items: [
      {
        id: 'words',
        claim: 'working' as ClaimState,
        name: 'Words',
        title: 'Type it, place it, own it.',
        body: 'Text layers in a choice of type faces, placed exactly where you want them, at exactly the size you want.',
      },
      {
        id: 'graphics',
        // Working: the curated library and uploads are in the studio and on the hero (R1, settled 11 Dec).
        claim: 'working' as ClaimState,
        name: 'Graphics',
        title: 'Start from a mark.',
        body: 'A curated library of crosses, flames and shapes, or upload your own image.',
      },
      {
        id: 'layers',
        claim: 'working' as ClaimState,
        name: 'Layers',
        title: 'Stack, lock, flip, snap.',
        body: 'Reorder layers, lock what’s finished, mirror and snap to the panel. Undo and redo as you go.',
      },
      {
        id: 'live',
        claim: 'working' as ClaimState,
        name: 'Live 3D',
        title: 'Turn it around before anyone sees it.',
        body: 'Every side previews on the tee while you work, in a solid colour, stripes or check. Versions save as you go.',
      },
    ],
  },
  vote: {
    boardLink: 'See the rankings',
    eyebrow: 'Voting',
    title: 'Make something.',
    titleAccent: 'Let people vote on it.',
    body:
      'Publishing turns a saved version into a page of its own: front, back and sleeve views, and a preview for chats and socials. Publish it to Vote and it gets a vote button: signed-in people vote once each, and can take it back. Or keep it to a private link, just to show people. Unpublish whenever you like.',
    points: ['Its own page and link', 'A share card for chats and socials', 'One vote per account'],
    cardLabel: 'Illustration',
    cardTitle: 'Your design',
    cardByline: 'By you · version 1',
    cardVote: 'Vote',
    fine: 'Vote counts come from real accounts, never seeded.',
  },
  alpha: {
    eyebrow: 'Honest alpha',
    title: 'An early alpha, built in the open.',
    items: [
      { title: 'Private by default.', body: 'Only you see your designs until you publish a saved version.' },
      { title: 'No password.', body: 'Sign in with a one-time code sent to your email.' },
      { title: 'Yours to remove.', body: 'Unpublish a design or delete your account at any time.' },
      {
        title: 'A design studio, not a shop.',
        body: 'FLV doesn’t print, sell or ship garments. The 3D view is a preview, not a fit or manufacturing render.',
      },
    ],
  },
  faq: {
    eyebrow: 'FAQ',
    title: 'Questions, answered.',
    items: [
      {
        question: 'Do I need design or pattern-making skills?',
        answer:
          'No. You pick a ready-made garment, then draw, type and place graphics on it and see the result in 3D straight away.',
      },
      {
        question: 'What can I design right now?',
        answer: `In the studio: ${STUDIO_GARMENTS}. Choose a colour, a fabric and a pattern, then draw, add words, curated graphics and your own images, front, back and sleeves.`,
      },
      {
        question: 'Do I need to install anything?',
        answer:
          'No. It runs in a modern browser. The 3D preview needs WebGL; without it you can still sketch, but publishing needs the preview.',
      },
      {
        question: 'Why do I need to sign in?',
        answer:
          'To save designs to your account and publish them. Enter your email and type the code we send. There is no password, and a new account is created the first time you sign in.',
      },
      {
        question: 'Who can see my designs?',
        answer:
          'Only you, until you publish a saved version. A published design can be seen by anyone with its link. Shared pages are kept out of search engines.',
      },
      {
        question: 'How does voting work?',
        answer:
          'A design published to Vote has a vote button. Signed-in people get one vote per design and can take it back. Votes stay when you publish a new version. A design kept to a private link can be looked at, not voted on.',
      },
      {
        question: 'Can I get my design printed?',
        answer:
          'Not with FLV. There’s no printing, ordering or shipping, and the 3D preview isn’t a manufacturing file.',
      },
      {
        question: 'Can I delete my data?',
        answer:
          'Yes. Unpublish any design, or delete your account from My Studio. The Privacy page explains what is stored.',
      },
      {
        question: 'How do I hear about news?',
        answer: 'Leave your email to hear when there’s news. There’s no invite or date yet.',
      },
    ] satisfies LandingFaqItem[],
  },
  final: {
    title: 'Your first design is',
    titleAccent: 'one sketch away.',
    cta: 'Start creating',
    note: 'No account to start. Sign in when you save or publish.',
    waitlistLabel: 'Not ready yet? Get news by email.',
    waitlistLead: 'Leave your email to hear when there’s news. There’s no invite or date yet.',
    waitlistField: 'Email',
    waitlistPlaceholder: 'you@example.com',
    waitlistButton: 'Get updates',
  },
  footer: {
    tagline: 'Sketch it. See it in 3D. Put it to the vote.',
    alpha: 'Fashion Leader Vote is an early alpha.',
    product: 'Product',
    studio: 'Studio',
    legal: 'Legal',
    credits: 'Credits',
  },
} as const

/** The strip's pictures, for the features this build has on. */
export function studioStripItems({ trims, sketch }: { trims: boolean; sketch: boolean }) {
  const on = { trims, sketch }
  return LANDING_COPY.strip.items.filter((item) => !item.flag || on[item.flag])
}

/** Every visible string, for the claims test and the prerender guard. */
export function allLandingStrings(): string[] {
  const out: string[] = []

  function walk(value: unknown) {
    if (typeof value === 'string') {
      out.push(value)
    } else if (Array.isArray(value)) {
      value.forEach(walk)
    } else if (value && typeof value === 'object') {
      Object.values(value).forEach(walk)
    }
  }

  walk(LANDING_SEO)
  walk(LANDING_NAV)
  walk(LANDING_COPY)
  return out
}
