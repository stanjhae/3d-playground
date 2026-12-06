/**
 * The studio's seamless backdrop (`studioStageBackdrop`: a pale grey sweep,
 * top to bottom) as a Tailwind class, for the boxes a published or card
 * still sits in. A still has this gradient behind the garment, so wherever
 * its box is a different shape from the picture (a 4:3 card, the share
 * stage before the 3D view loads), the bars beside it match instead of
 * framing it in white or pink. Kept here, not in `landing-demo.ts`, so the
 * pages that show cards don't load the landing's module for one string.
 * `presentation-backdrop.test.ts` holds it to the studio's colours.
 */
export const STUDIO_BACKDROP_CLASS = 'bg-[linear-gradient(180deg,#efefef,#e1e1e0)]'
