import { BODY_LANDMARKS } from '../cloth/colliders.ts'
import { resolveTemplate } from '../template-manifest.ts'
import { type BandSpec, type BodiceSpec, type PatternFrame, type SleeveSpec, type TrouserSpec, bodice, cuffs, cutPiece, hemBand, hood, layoutFrames, runLength, skirt, sleeves, trousers } from './families.ts'
import type { CanonicalPattern, PatternFabric, PatternPiece, PatternSeam } from './pattern-document.ts'

/**
 * Pattern templates: each garment template version's starting pattern
 * and its panels' print frames. A design in Pattern mode records the one
 * it started from in `pattern.basis`.
 *
 * Built from the families on demand. A shipped `patternVersion` must never
 * change its output (designs and stored meshes depend on it), so
 * `templates.test.ts` pins every one by hash. A change means a new
 * `patternVersion`, with the old one kept.
 */
export type PatternTemplate = {
  pattern: CanonicalPattern
  frames: Record<string, PatternFrame>
  /**
   * Where each panel's print lies in its frame (millimetres, origin
   * bottom-left), when it isn't the whole frame. A frame is the editor's
   * room for the pieces; a garment model prints at its own physical scale.
   * For a downloaded model the two differ, so a pattern drape printed
   * through the frame showed a design about 1.4 times too big and cut off
   * at the side seams (beta, 4 Dec). Only the drape's print UVs read this;
   * frames, origins and their hashes are untouched.
   */
  printFrames?: Record<string, PrintFrame>
}

export type PrintFrame = { x: number; y: number; width: number; height: number }

/**
 * The tee @7 model's print, measured on its own pattern draped on the
 * mannequin (`pattern-print-fit.test.ts` holds it there). Front and back are
 * fitted point for point: the model's front centre sits at u 0.557 and the
 * back's at 0.51, 470 and 440 mm across, 694 and 696 mm up. The sleeves are
 * the model's own measure, 374 mm round the arm with its outside at the
 * middle, and 279 mm from cuff to cap: nearest points on a sleeve snap to
 * whichever side is closer, so a point fit there is biased.
 */
const TEE_7_PRINT_FRAMES: Record<string, PrintFrame> = {
  front: { x: 97.2, y: 58.5, width: 470, height: 693.5 },
  back: { x: 132.4, y: 86.5, width: 440.3, height: 695.9 },
  right: { x: 86, y: 44, width: 374, height: 279 },
  left: { x: 86, y: 44, width: 374, height: 279 },
}

const PRINT_FRAMES: Record<string, Record<string, PrintFrame>> = {
  'tee-crew-short@7': TEE_7_PRINT_FRAMES,
  // @7's model and print UVs: the same frames.
  'tee-crew-short@8': TEE_7_PRINT_FRAMES,
}

type Built = { pieces: PatternPiece[]; seams: PatternSeam[] }

type Recipe = {
  patternVersion: number
  build: () => Built
  /**
   * Other starting patterns on the same template (a length, say), laid in
   * the template's own frames. The pieces and seams keep the template's
   * ids, so a preset is only a different pattern a design may start from.
   */
  presets?: Record<string, { label: string; build: () => Built }>
  /**
   * An earlier recipe whose frames this one keeps: its pieces are laid in
   * those frames top-aligned, as a preset's are. A design saved on the
   * earlier pattern keeps its own pieces and looks its frames up by
   * template version, so its prints stay exactly where they were.
   */
  framesFrom?: Recipe
  /**
   * How the bake (`scripts/bake-pattern-glb.mjs`) finishes the drape beyond
   * the shared steps: pieces knitted as rib (ridged), and seams that show
   * as sewn lines rather than shading as one surface. The pattern and its
   * hash are untouched; a recipe without it bakes as before.
   */
  finish?: PatternFinish
  /** Millimetres between a panel's stacked pieces in its frame (`layoutFrames`' `gap`); left out, the usual margin. */
  stackGap?: number
  /** Groups of pieces cut from one, each laid in its frame as cut (`layoutFrames`' `assemble`). */
  assemble?: readonly (readonly string[])[]
  /** Print panels named otherwise than their first piece (the trucker's front, cut into panels, is "Front"). */
  panelLabels?: Readonly<Record<string, string>>
}

export type PatternFinish = {
  /** Piece ids (mirrored ones included) ridged as rib. */
  ribs?: readonly string[]
  /** Pairs of piece ids whose seams show as sewn lines. */
  creases?: readonly (readonly [string, string])[]
  /** How deep a creased seam line sinks, mm; left out, 1.2 (a rib's seam). Denim's topstitched seams show deeper. */
  creaseDepthMm?: number
}

const SHIRT_NECK = { neck: 'round', armholeIn: 18 } as const

function upper({ spec, sleeve, fabric, lift }: { spec: BodiceSpec; sleeve?: SleeveSpec; fabric?: PatternFabric; lift?: number }) {
  const body = bodice({ spec, fabric, lift })
  const [front, back] = body.pieces as [PatternPiece, PatternPiece]
  const arms = sleeve ? sleeves({ spec: sleeve, front, back, fabric }) : { pieces: [], seams: [] }
  return { front, back, pieces: [...body.pieces, ...arms.pieces], seams: [...body.seams, ...arms.seams] }
}

const teeRecipe: Recipe = {
  patternVersion: 1,
  build: () =>
    upper({
      spec: { hemHalf: 255, armpitHalf: 255, armpitY: 440, shoulderHalf: 175, shoulderY: 640, neckHalf: 78, neckY: 680, frontNeckDip: 90, backNeckDip: 25, ...SHIRT_NECK },
      sleeve: { length: 245, cuffHalf: 175, capHeight: 65 },
      fabric: 'jersey',
    }),
}

/**
 * The tee drafted as a block (pattern-maker audit, 10 Dec): curved
 * armholes, square to the shoulder at the top and to the side seam at the
 * underarm, the front's 12 mm deeper than the back's; a sleeve cap drafted
 * from them, each half eased 3% longer than its own armhole, the front
 * half hollower. The cap stands 75 mm, about a third of the 200 mm armhole
 * depth (at the rule's upper end: the taller caps measured least strain at
 * the shoulder). The body, neck, hem and sleeve length are the first
 * tee's; so are every point id and the frames, so a design saved on the
 * first pattern is untouched.
 */
const teeBlockRecipe: Recipe = {
  patternVersion: 2,
  build: () =>
    upper({
      spec: {
        hemHalf: 255,
        armpitHalf: 255,
        armpitY: 440,
        shoulderHalf: 175,
        shoulderY: 640,
        neckHalf: 78,
        neckY: 680,
        frontNeckDip: 90,
        backNeckDip: 25,
        ...SHIRT_NECK,
        armhole: { inset: 12, frontScoop: 12 },
      },
      sleeve: { length: 245, cuffHalf: 175, capHeight: 75, drafted: { ease: 0.03 } },
      fabric: 'jersey',
    }),
  framesFrom: teeRecipe,
}

const TROUSER_SPEC: TrouserSpec = { length: 900, waistHalf: 165, hipHalf: 220, hipY: 810, crotchY: 660, cuffOuter: 205, cuffInner: 15, waistAt: 0.99 }
/** The trousers cut above the knee: the same waist, hip and seams. */
const SHORTS_SPEC: TrouserSpec = { ...TROUSER_SPEC, length: 420, hipY: 330, crotchY: 180, cuffOuter: 245, cuffInner: 20 }

/** A bodice ending at the waist, sewn there to a flared skirt. */
function waistedDress(): Built {
  const waistHalf = 175
  const top = upper({
    spec: { hemHalf: waistHalf, armpitHalf: 230, armpitY: 280, shoulderHalf: 150, shoulderY: 480, neckHalf: 80, neckY: 520, frontNeckDip: 110, backNeckDip: 30, ...SHIRT_NECK, armholeIn: 15 },
    fabric: 'woven',
  })
  const lower = skirt({ spec: { length: 600, waistHalf, hipHalf: 260, hipY: 520, hemHalf: 440, waistAt: 0.99 }, fabric: 'satin' })

  // The bodice's hem is the waist seam: hem edits (lengthen, flare, curve) and widening act on the skirt.
  for (const piece of [top.front, top.back]) {
    const { hem, side, ...roles } = piece.roles ?? {}
    piece.roles = { ...roles, waist: hem ?? [] }
    void side
  }

  return {
    pieces: [...top.pieces, ...lower.pieces],
    seams: [
      ...top.seams,
      ...lower.seams,
      { id: 'waistFront', kind: 'sew', a: { piece: top.front.id, from: 'hemL', to: 'hemR' }, b: { piece: 'skirtFront', from: 'waistR', to: 'waistL' } },
      { id: 'waistBack', kind: 'sew', a: { piece: top.back.id, from: 'hemL', to: 'hemR' }, b: { piece: 'skirtBack', from: 'waistR', to: 'waistL' } },
    ],
  }
}

const slipRecipe: Recipe = {
  patternVersion: 1,
  build: () =>
    upper({
      spec: {
        hemHalf: 330,
        waist: { half: 180, y: 760 },
        armpitHalf: 210,
        armpitY: 990,
        shoulderHalf: 95,
        shoulderY: 1210,
        neckHalf: 70,
        neckY: 1220,
        frontNeckDip: 220,
        backNeckDip: 200,
        neck: 'v',
        backNeck: 'v',
        armholeIn: 10,
      },
      fabric: 'satin',
    }),
}

const gownRecipe: Recipe = {
  patternVersion: 1,
  build: () =>
    upper({
      spec: {
        hemHalf: 650,
        waist: { half: 170, y: 920 },
        armpitHalf: 230,
        armpitY: 1160,
        shoulderHalf: 150,
        shoulderY: 1380,
        neckHalf: 85,
        neckY: 1420,
        frontNeckDip: 120,
        backNeckDip: 30,
        neck: 'round',
        armholeIn: 15,
      },
      fabric: 'satin',
    }),
}

const overallRecipe: Recipe = {
  patternVersion: 1,
  build: () =>
    upper({
      spec: {
        hemHalf: 330,
        waist: { half: 210, y: 430 },
        armpitHalf: 230,
        armpitY: 560,
        shoulderHalf: 140,
        shoulderY: 860,
        neckHalf: 100,
        neckY: 880,
        frontNeckDip: 220,
        backNeckDip: 220,
        neck: 'square',
        armholeIn: 10,
      },
      fabric: 'denim',
    }),
}

/**
 * A jacket with rib bands: its body gathered into a band at the hem and
 * its sleeves into rib cuffs (the bomber).
 */
function banded({ spec, sleeve, band, cuff, fabric, ribFabric }: { spec: BodiceSpec; sleeve: SleeveSpec; band: BandSpec; cuff: BandSpec; fabric: PatternFabric; ribFabric: PatternFabric }): Built {
  const top = upper({ spec, sleeve, fabric })
  const sleeveR = top.pieces.find((entry) => entry.id === 'sleeveR')!
  const hem = hemBand({ spec: band, front: top.front, back: top.back, shoulderY: spec.shoulderY, fabric: ribFabric })
  const ends = cuffs({ spec: cuff, sleeve: { piece: sleeveR, length: sleeve.length }, fabric: ribFabric })
  return { pieces: [...top.pieces, ...hem.pieces, ...ends.pieces], seams: [...top.seams, ...hem.seams, ...ends.seams] }
}

/**
 * The bomber (11 Dec mockups): a blouson body, wider than its rib hem band
 * and gathered into it, a slightly dropped shoulder, full sleeves gathered
 * into rib cuffs, and a high round neck for its rib collar.
 */
const bomberRecipe: Recipe = {
  patternVersion: 1,
  stackGap: 0,
  build: () =>
    banded({
      spec: { hemHalf: 320, armpitHalf: 300, armpitY: 255, shoulderHalf: 215, shoulderY: 465, neckHalf: 88, neckY: 500, frontNeckDip: 75, backNeckDip: 22, ...SHIRT_NECK, armholeIn: 12 },
      sleeve: { length: 540, cuffHalf: 140, capHeight: 70 },
      band: { half: 215, height: 65 },
      cuff: { half: 100, height: 70 },
      fabric: 'woven',
      ribFabric: 'jersey',
    }),
  finish: {
    ribs: ['bandFront', 'bandBack', 'cuffBandR', 'cuffBandL'],
    creases: [
      ['front', 'bandFront'],
      ['back', 'bandBack'],
      ['sleeveR', 'cuffBandR'],
      ['sleeveL', 'cuffBandL'],
    ],
  },
}

/** The trucker's body: boxy, to the waistband at the hip bone, with a set-in shoulder. */
const TRUCKER_SPEC: BodiceSpec = { hemHalf: 290, armpitHalf: 290, armpitY: 250, shoulderHalf: 210, shoulderY: 460, neckHalf: 80, neckY: 495, frontNeckDip: 70, backNeckDip: 20, ...SHIRT_NECK, armholeIn: 12 }
/** Where the chest yoke is cut: through the armhole's middle points, so the cut crosses no curve. */
const TRUCKER_YOKE_Y = (TRUCKER_SPEC.armpitY + TRUCKER_SPEC.shoulderY) / 2
/** The front's two seams down from the yoke, each this far off the centre front. */
const TRUCKER_PANEL_X = 95

/**
 * The trucker (11 Dec mockups): a denim jacket with a pointed collar, a
 * button front, a chest yoke over three front panels (its two vertical
 * seams), a straight waistband and buttoned cuffs. The collar, buttons,
 * flap pockets and the waistband's side tabs are start trims
 * (`garment-start-trims.ts`); the cloth's seams are cut here.
 */
const truckerRecipe: Recipe = {
  patternVersion: 1,
  stackGap: 0,
  assemble: [['frontYoke', 'frontSideR', 'frontCentre', 'frontSideL']],
  panelLabels: { front: 'Front' },
  build: () => {
    const cut = banded({
      spec: TRUCKER_SPEC,
      sleeve: { length: 560, cuffHalf: 130, capHeight: 75 },
      // Eased onto the body by 6 mm a side, as a waistband is.
      band: { half: 284, height: 55 },
      cuff: { half: 115, height: 60 },
      fabric: 'denim',
      ribFabric: 'denim',
    })
    const yoke = cutPiece({ ...cut, cut: { piece: 'front', axis: 'y', at: TRUCKER_YOKE_Y, ids: ['yokeR', 'yokeL'], low: { id: 'frontLower', label: 'Front' }, high: { id: 'frontYoke', label: 'Front chest yoke' } } })
    const right = cutPiece({ ...yoke, cut: { piece: 'frontLower', axis: 'x', at: -TRUCKER_PANEL_X, ids: ['panelRB', 'panelRT'], low: { id: 'frontSideR', label: 'Front side panel, right' }, high: { id: 'frontRest', label: 'Front' } } })
    return cutPiece({ ...right, cut: { piece: 'frontRest', axis: 'x', at: TRUCKER_PANEL_X, ids: ['panelLB', 'panelLT'], low: { id: 'frontCentre', label: 'Front centre panel' }, high: { id: 'frontSideL', label: 'Front side panel, left' } } })
  },
  finish: {
    creases: [
      ['frontYoke', 'frontSideR'],
      ['frontYoke', 'frontCentre'],
      ['frontYoke', 'frontSideL'],
      ['frontSideR', 'frontCentre'],
      ['frontCentre', 'frontSideL'],
      ['frontSideR', 'bandFront'],
      ['frontCentre', 'bandFront'],
      ['frontSideL', 'bandFront'],
      ['back', 'bandBack'],
      ['sleeveR', 'cuffBandR'],
      ['sleeveL', 'cuffBandL'],
    ],
    creaseDepthMm: 3,
  },
}

/**
 * The zip jacket's body (coat model @2, measured on `public/models/coat.glb`):
 * shoulder to hem 540 mm with its band (the model's hem sits at 0.90 m, the
 * shoulder at 1.44 m), 600 mm across, a high round neck for the collar.
 */
const ZIP_JACKET_SPEC: BodiceSpec = { hemHalf: 300, armpitHalf: 300, armpitY: 230, shoulderHalf: 225, shoulderY: 460, neckHalf: 85, neckY: 495, frontNeckDip: 70, backNeckDip: 22, ...SHIRT_NECK, armholeIn: 12 }
/** The funnel collar: how high it stands, and how far each top corner leans in so it hugs the neck. */
const ZIP_JACKET_COLLAR = { heightMm: 80, leanMm: 8 } as const

/**
 * A funnel collar sewn round the whole neckline in one chained seam, from
 * the centre front on the wearer's right, round the back, to the centre
 * front on the left: the zip runs on up it. Placed as a cloth collar is
 * (`collar-cloth.ts`): its foot level with the neckline's sides, its middle
 * turned to the centre back.
 */
function funnelCollar({ pieces, seams }: Built): Built {
  const outlineOf = (id: string) => pieces.find((piece) => piece.id === id)!.outline!
  const chain = [
    { piece: 'frontR', from: 'neckC', to: 'neckL' },
    { piece: 'back', from: 'neckR', to: 'neckL' },
    { piece: 'frontL', from: 'neckR', to: 'neckC' },
  ]
  const neckMm = chain.reduce((sum, run) => sum + runLength(outlineOf(run.piece), run.from, run.to), 0)
  const half = Math.round(neckMm / 2)
  const { heightMm, leanMm } = ZIP_JACKET_COLLAR
  const side = outlineOf('frontL').find((point) => point.id === 'neckR')!
  const footY = BODY_LANDMARKS.shoulderY * 1000 - ZIP_JACKET_SPEC.shoulderY + side.y
  const collar: PatternPiece = {
    id: 'collar',
    panel: 'front',
    label: 'Funnel collar',
    panelOrigin: [0, 0],
    outline: [
      { id: 'footL', x: -half, y: 0 },
      { id: 'footR', x: half, y: 0 },
      { id: 'topR', x: half - leanMm, y: heightMm },
      { id: 'topL', x: -half + leanMm, y: heightMm },
    ],
    // Its free edge is its hem, as a band's is (`hemBand`): grading fits it as a band, to the neckline it is sewn to.
    roles: { hem: ['topR', 'topL'] },
    place: { anchor: 'neck', wrap: 'cylinder', offset: [half, Math.round(footY - BODY_LANDMARKS.neckY * 1000), 12], rot: 0 },
    fabric: 'firm',
  }
  const [first, ...rest] = chain
  const neck: PatternSeam = { id: 'collarNeck', kind: 'sew', a: { piece: 'collar', from: 'footL', to: 'footR' }, b: first!, chain: rest }
  // Its two ends meet at the centre front, the zip's top.
  const zip: PatternSeam = { id: 'collarZip', kind: 'sew', a: { piece: 'collar', from: 'footR', to: 'topR' }, b: { piece: 'collar', from: 'topL', to: 'footL' } }
  return { pieces: [collar, ...pieces], seams: [...seams, neck, zip] }
}

/**
 * The zip jacket (client, 19 Dec): the coat model is a zip-front jacket, so
 * its pattern is one, not the long-sleeve V-neck shirt `coat@1` cut. Two
 * fronts on a centre-front zip (sewn shut, as the model is worn), a back, a
 * funnel collar round the whole neck, set-in sleeves into cuffs, and a hem
 * band. All in the jacket's firm shell fabric; the zip and
 * pockets are the model's trims.
 */
const zipJacketRecipe: Recipe = {
  patternVersion: 1,
  stackGap: 0,
  assemble: [['frontR', 'frontL']],
  panelLabels: { front: 'Front' },
  build: () => {
    const body = banded({
      spec: ZIP_JACKET_SPEC,
      sleeve: { length: 520, cuffHalf: 140, capHeight: 60 },
      band: { half: 300, height: 80 },
      cuff: { half: 110, height: 70 },
      fabric: 'firm',
      ribFabric: 'firm',
    })
    // The fronts' +x is the wearer's left. The band stays whole under both, as the trucker's waistband does.
    return funnelCollar(cutPiece({ ...body, cut: { piece: 'front', axis: 'x', at: 0, ids: ['hemC', 'neckC'], low: { id: 'frontR', label: 'Front, right' }, high: { id: 'frontL', label: 'Front, left' } } }))
  },
  finish: {
    creases: [
      ['frontR', 'frontL'],
      ['collar', 'frontR'],
      ['collar', 'frontL'],
      ['collar', 'back'],
      ['frontR', 'bandFront'],
      ['frontL', 'bandFront'],
      ['back', 'bandBack'],
      ['sleeveR', 'cuffBandR'],
      ['sleeveL', 'cuffBandL'],
    ],
  },
}

/** The shorts suit: a long-sleeved jacket over trousers. Hidden in the app (`pattern-fit.ts`): the model wears shorts. */
const shortsSuitRecipe: Recipe = {
  patternVersion: 1,
  build: () => {
    const jacket = upper({
      spec: { hemHalf: 290, armpitHalf: 285, armpitY: 430, shoulderHalf: 195, shoulderY: 640, neckHalf: 85, neckY: 680, frontNeckDip: 300, backNeckDip: 25, neck: 'v', backNeck: 'round', armholeIn: 20 },
      sleeve: { length: 600, cuffHalf: 125, capHeight: 90 },
      fabric: 'woven',
    })
    const legs = trousers({
      spec: { length: 840, waistHalf: 155, hipHalf: 215, hipY: 690, crotchY: 560, cuffOuter: 225, cuffInner: 12, waistAt: 0.94 },
      fabric: 'woven',
    })
    return { pieces: [...jacket.pieces, ...legs.pieces], seams: [...jacket.seams, ...legs.seams] }
  },
}

/** The hoodie: a round-necked fleece top with long sleeves and a hood sewn round its neck. */
const hoodieRecipe: Recipe = {
  patternVersion: 1,
  build: () => {
    const top = upper({
      spec: { hemHalf: 270, armpitHalf: 275, armpitY: 400, shoulderHalf: 190, shoulderY: 600, neckHalf: 100, neckY: 640, frontNeckDip: 90, backNeckDip: 30, ...SHIRT_NECK, armholeIn: 20 },
      sleeve: { length: 600, cuffHalf: 120, capHeight: 80 },
      fabric: 'fleece',
    })
    const head = hood({ front: top.front, back: top.back, height: 360 })
    return { pieces: [...top.pieces, ...head.pieces], seams: [...top.seams, ...head.seams] }
  },
}

/** The shirt and skirt: a long-sleeved shirt over a satin skirt, each hung from its own seams. */
const shirtAndSkirtRecipe: Recipe = {
  patternVersion: 1,
  build: () => {
    const shirt = upper({
      spec: { hemHalf: 255, armpitHalf: 250, armpitY: 420, shoulderHalf: 180, shoulderY: 620, neckHalf: 75, neckY: 660, frontNeckDip: 80, backNeckDip: 25, ...SHIRT_NECK },
      sleeve: { length: 580, cuffHalf: 110, capHeight: 80 },
      fabric: 'woven',
    })
    const lower = skirt({ spec: { length: 800, waistHalf: 150, hipHalf: 255, hipY: 640, hemHalf: 400, waistAt: 0.92 }, fabric: 'satin' })
    return { pieces: [...shirt.pieces, ...lower.pieces], seams: [...shirt.seams, ...lower.seams] }
  },
}

/** The trouser suit as one long coat (@1). */
const tailoredRecipe: Recipe = {
  patternVersion: 1,
  build: () =>
    upper({
      spec: {
        hemHalf: 380,
        waist: { half: 250, y: 920 },
        armpitHalf: 280,
        armpitY: 1130,
        shoulderHalf: 195,
        shoulderY: 1340,
        neckHalf: 88,
        neckY: 1380,
        frontNeckDip: 380,
        backNeckDip: 25,
        neck: 'v',
        backNeck: 'round',
        armholeIn: 20,
      },
      sleeve: { length: 620, cuffHalf: 130, capHeight: 90 },
      fabric: 'woven',
    }),
}

/** A suit: a deep-necked jacket, its hem at 0 and this long to the neck, over trousers cut their own length. */
function jacketOver({ neckY, hemHalf, armpitHalf, frontNeckDip, legs }: { neckY: number; hemHalf: number; armpitHalf: number; frontNeckDip: number; legs: TrouserSpec }): Built {
  const jacket = upper({
    spec: { hemHalf, armpitHalf, armpitY: neckY - 250, shoulderHalf: 195, shoulderY: neckY - 40, neckHalf: 85, neckY, frontNeckDip, backNeckDip: 25, neck: 'v', backNeck: 'round', armholeIn: 20 },
    sleeve: { length: 600, cuffHalf: 125, capHeight: 90 },
    fabric: 'woven',
  })
  const lower = trousers({ spec: legs, fabric: 'woven' })
  return { pieces: [...jacket.pieces, ...lower.pieces], seams: [...jacket.seams, ...lower.seams] }
}

const RECIPES: Record<string, Recipe> = {
  'tee-crew-short@4': teeRecipe,
  // The same tee, its sleeve panels wrapped all round: wider sleeve frames.
  'tee-crew-short@5': teeRecipe,
  // The same tee, its front and back wrapped round to the side seams (seam gaps, 17 Nov): wider body frames.
  'tee-crew-short@6': teeRecipe,
  // The same tee, both sleeves printing all round and laid out as mirror images (round 2): equal sleeve frames.
  // New pattern designs start from the drafted block (pattern version 2); saved ones keep their own pieces.
  'tee-crew-short@7': teeBlockRecipe,
  // @7's model, its sleeves' print phased from the body (client, 21 Dec): the same pieces and frames.
  'tee-crew-short@8': teeBlockRecipe,

  'hoodie@1': hoodieRecipe,
  // The same pieces on the model printed all round: wider frames, so a print keeps its size.
  'hoodie@2': hoodieRecipe,

  'coat@1': {
    patternVersion: 1,
    build: () =>
      upper({
        spec: { hemHalf: 330, armpitHalf: 300, armpitY: 480, shoulderHalf: 200, shoulderY: 700, neckHalf: 90, neckY: 740, frontNeckDip: 260, backNeckDip: 30, neck: 'v', backNeck: 'round', armholeIn: 22 },
        sleeve: { length: 620, cuffHalf: 140, capHeight: 90 },
        fabric: 'firm',
      }),
  },
  // A zip jacket's own pattern (client, 19 Dec): @1's was a V-neck shirt.
  'coat@2': zipJacketRecipe,

  'suit@1': shortsSuitRecipe,
  // Its own pieces (20 Dec): a jacket to mid-thigh over shorts to the knee, as the model wears. @1's add full trousers.
  'suit@2': { patternVersion: 1, build: () => jacketOver({ neckY: 800, hemHalf: 290, armpitHalf: 285, frontNeckDip: 420, legs: { ...TROUSER_SPEC, length: 550, hipY: 460, crotchY: 310, cuffOuter: 240, cuffInner: 20 } }) },

  'tailored@1': tailoredRecipe,
  // Its own pieces (20 Dec): a hip-length jacket over trousers, as the model wears. @1's are one long coat.
  'tailored@2': { patternVersion: 1, build: () => jacketOver({ neckY: 760, hemHalf: 275, armpitHalf: 280, frontNeckDip: 420, legs: TROUSER_SPEC }) },

  'mixed@1': shirtAndSkirtRecipe,
  // The same pieces on the model printed all round: wider frames, so a print keeps its size.
  'mixed@2': shirtAndSkirtRecipe,

  'slip@1': slipRecipe,
  // The same slip, its front and back wrapped round to the side seams: wider body frames.
  'slip@2': slipRecipe,

  'overall@1': overallRecipe,
  // The same overall, its front and back wrapped round to the side seams (client, overall dress photo): wider body frames.
  'overall@2': overallRecipe,

  'gown@1': gownRecipe,
  // The same gown, its front and back wrapped round to the side seams: wider body frames.
  'gown@2': gownRecipe,

  // Roadmap D1: garments whose GLBs are baked from these recipes
  // (scripts/bake-pattern-glb.mjs), with no downloaded model.

  // Sleeveless, cut deep under the arm, with a V front.
  'vest@1': {
    patternVersion: 1,
    build: () =>
      upper({
        spec: { hemHalf: 265, armpitHalf: 245, armpitY: 330, shoulderHalf: 150, shoulderY: 600, neckHalf: 85, neckY: 640, frontNeckDip: 270, backNeckDip: 25, neck: 'v', backNeck: 'round', armholeIn: 30 },
        fabric: 'woven',
      }),
  },

  // Short sleeves, the hem about 80 mm above the waist.
  'crop@1': {
    patternVersion: 1,
    build: () =>
      upper({
        spec: { hemHalf: 245, armpitHalf: 250, armpitY: 195, shoulderHalf: 170, shoulderY: 395, neckHalf: 78, neckY: 435, frontNeckDip: 85, backNeckDip: 25, ...SHIRT_NECK },
        sleeve: { length: 200, cuffHalf: 170, capHeight: 60 },
        fabric: 'jersey',
      }),
  },

  // A bodice to the waist, sewn to a flared skirt.
  'dress@1': {
    patternVersion: 1,
    build: () => waistedDress(),
  },

  // Outerwear baked from its recipe (11 Dec mockups).
  'bomber@1': bomberRecipe,
  'trucker@1': truckerRecipe,

  // Full length; shorts are a length preset (`PATTERN_PRESETS`).
  'trousers@1': {
    patternVersion: 1,
    build: () => trousers({ spec: TROUSER_SPEC, fabric: 'woven' }),
    presets: {
      shorts: { label: 'Shorts', build: () => trousers({ spec: SHORTS_SPEC, fabric: 'woven' }) },
    },
  },

  // The same pattern baked again on the deep dress form (15 Dec): @1 was
  // baked on the shallow one and stood 13 cm deep, a flat tube from the side.
  'trousers@2': {
    patternVersion: 1,
    build: () => trousers({ spec: TROUSER_SPEC, fabric: 'woven' }),
    presets: {
      shorts: { label: 'Shorts', build: () => trousers({ spec: SHORTS_SPEC, fabric: 'woven' }) },
    },
  },
}

/**
 * Each piece placed where its namesake in `to` is, top-aligned (a waist or
 * shoulder stays where the other's is, so a print there stays put).
 */
function alignTops({ pieces, to, what = 'A pattern' }: { pieces: PatternPiece[]; to: PatternPiece[]; what?: string }) {
  const top = (piece: PatternPiece, among: PatternPiece[]) => {
    const outline = piece.outline ?? among.find((candidate) => candidate.id === piece.mirrorOf)?.outline ?? []
    return Math.max(...outline.map((point) => point.y))
  }

  for (const piece of pieces) {
    const base = to.find((candidate) => candidate.id === piece.id)

    if (!base) {
      throw new Error(`${what} has a piece (${piece.id}) its template lacks`)
    }

    piece.panelOrigin = [base.panelOrigin[0], base.panelOrigin[1] + top(base, to) - top(piece, pieces)]
  }
}

const cache = new Map<string, PatternTemplate>()

/** The pattern template for a garment template version, if it has one. */
export function patternTemplateFor({ templateId, templateVersion }: { templateId: string; templateVersion: number }): PatternTemplate | null {
  const key = `${templateId}@${templateVersion}`
  const recipe = RECIPES[key]

  if (!recipe) {
    return null
  }

  const hit = cache.get(key)

  if (hit) {
    return structuredClone(hit)
  }

  const resolved = resolveTemplate({ id: templateId, version: templateVersion })
  const { pieces, seams } = recipe.build()
  const aspects: Record<string, number> = {}

  if (resolved.ok) {
    for (const [panel, region] of Object.entries(resolved.manifest.regions)) {
      if (region.surface?.panelAspect) {
        aspects[panel] = region.surface.panelAspect
      }
    }
  }

  const earlier = recipe.framesFrom?.build().pieces
  const frames = layoutFrames({ pieces: earlier ?? pieces, aspects, ...(recipe.stackGap === undefined ? {} : { gap: recipe.stackGap }), ...(recipe.assemble ? { assemble: recipe.assemble } : {}) })

  if (earlier) {
    // `layoutFrames` placed the earlier pieces; these go top-aligned where those went.
    alignTops({ pieces, to: earlier })
  }

  const printFrames = PRINT_FRAMES[key]
  const template: PatternTemplate = {
    pattern: { v: 1, basis: { templateId, templateVersion, patternVersion: recipe.patternVersion }, pieces, seams },
    frames,
    ...(printFrames ? { printFrames } : {}),
  }
  cache.set(key, template)
  return structuredClone(template)
}

/** How the bake finishes a template version's drape (`Recipe.finish`); empty for most. */
/** A print panel's name where its first piece's would be wrong: a front cut into panels is still "Front". */
export function patternPanelLabelsFor({ templateId, templateVersion }: { templateId: string; templateVersion: number }): Readonly<Record<string, string>> {
  return RECIPES[`${templateId}@${templateVersion}`]?.panelLabels ?? {}
}

export function patternFinishFor({ templateId, templateVersion }: { templateId: string; templateVersion: number }): PatternFinish {
  return RECIPES[`${templateId}@${templateVersion}`]?.finish ?? {}
}

export function templateHasPattern({ templateId, templateVersion }: { templateId: string; templateVersion: number }) {
  return `${templateId}@${templateVersion}` in RECIPES
}

/** Every garment template version that has a pattern, as `id@version`. */
export const PATTERN_TEMPLATE_KEYS = Object.freeze(Object.keys(RECIPES))

export type PatternPreset = { id: string; label: string }

/**
 * The other starting patterns a template version offers (the trousers'
 * shorts), by id and label. Empty for most templates.
 */
export function patternPresetsFor({ templateId, templateVersion }: { templateId: string; templateVersion: number }): PatternPreset[] {
  const presets = RECIPES[`${templateId}@${templateVersion}`]?.presets ?? {}
  return Object.entries(presets).map(([id, preset]) => ({ id, label: preset.label }))
}

/**
 * A preset's pattern: the template's own basis and frames, with the preset's
 * pieces laid in those frames top-aligned to the template's pieces (a waist
 * stays where the template's waist is, so a print there stays put). Null when
 * the template has no such preset.
 */
export function patternPresetFor({ templateId, templateVersion, preset }: { templateId: string; templateVersion: number; preset: string }): PatternTemplate | null {
  const build = RECIPES[`${templateId}@${templateVersion}`]?.presets?.[preset]?.build
  const template = build ? patternTemplateFor({ templateId, templateVersion }) : null

  if (!build || !template) {
    return null
  }

  const { pieces, seams } = build()
  alignTops({ pieces, to: template.pattern.pieces, what: `Preset ${preset}` })
  return { pattern: { ...template.pattern, pieces, seams }, frames: template.frames, ...(template.printFrames ? { printFrames: template.printFrames } : {}) }
}
