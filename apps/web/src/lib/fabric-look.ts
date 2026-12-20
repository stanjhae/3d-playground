// Server code (og-page) reads this through `fabrics.ts`, so: type-only imports, with their extension.
import type { DetailId } from './fabric-detail.ts'
import type { BaseFabricId } from './fabrics.ts'

/**
 * How each base cloth looks on the garment: the one table (client, 17 Dec:
 * "many fabrics look almost the same"). Everything here is something
 * three.js's `MeshPhysicalMaterial` already draws, plus the two edge cues
 * `apply-ink.ts` adds to the cloth shader. `apply-overrides.ts` lays it on;
 * `fabrics.ts` gives it to a cloth's colourways too.
 *
 * The cloths are told apart at garment distance by three things, strongest
 * first: how light leaves them (a dry cloth, a soft halo, a streak, a hard
 * coat, see-through), their relief (`fabric-detail.ts`, or their own grain
 * map), and the mottle of their colour map.
 */
export type FabricLook = {
  roughness: number
  metalness: number
  /** Strength of the plain highlight, 0–1; three's 1 when unset. Dry cloth has next to none. */
  specularIntensity?: number
  /** Index of refraction: above 1.5 the highlight is stronger (silk, satin). three's 1.5 when unset. */
  ior?: number
  /** A highlight drawn out along the floats, 0–1: silk and satin. */
  anisotropy?: number
  /** Which way it is drawn out, radians from across the cloth. */
  anisotropyRotation?: number
  /** A halo of fibres at grazing angles, 0–1. */
  sheen?: number
  sheenRoughness?: number
  sheenColor?: string
  /** How much of the halo's colour is the cloth's own, 0–1: a dark velvet glows in its own colour, not grey. */
  sheenTint?: number
  clearcoat?: number
  clearcoatRoughness?: number
  /**
   * Sheer cloth (chiffon): below 1, the cloth is drawn see-through. Opacity,
   * not transmission: transmission reads a garment's own back faces, so
   * double-sided cloth would not show what is behind it.
   */
  opacity?: number
  /**
   * The thickness cue, 0–1. On opaque cloth, how far it darkens as it turns
   * out of view, so a heavy cloth rolls over its edges and a thin one ends
   * flat. On sheer cloth, how far it closes up there: a fold or a side seen
   * edge-on is more cloth to look through.
   */
  edge: number
  /** The surface relief this cloth carries by default (`fabric-detail.ts`). */
  detailId?: DetailId
  /** Normal-map strength for that relief; 1 when unset. */
  detailScale?: number
  /**
   * One stitch or yarn of its relief, mm, where this cloth's differs from
   * the detail's own (a wool knit is coarser than jersey). Every map is
   * laid at its real size (`fabric-scale.ts`): colour, roughness and grain
   * at `FABRIC_MAP_TILE_MM`, the relief at its stitch or yarn.
   */
  detailMm?: number
  /**
   * For a cloth without a `detailId`: the strength of its own grain normal
   * map (`fabric-maps.ts`, drawn by scripts/build-fabric-maps.mjs); 1 when
   * unset.
   */
  grainScale?: number
}

export const FABRIC_LOOKS: Record<BaseFabricId, FabricLook> = {
  // Dry, matte and even: the plain cloth the others are told from.
  cotton: { roughness: 0.95, metalness: 0, specularIntensity: 0.4, edge: 0.12, detailId: 'knit', detailScale: 0.5 },
  // Liquid: a close, bright streak down every fold.
  silk: {
    roughness: 0.27,
    metalness: 0.04,
    ior: 1.8,
    anisotropy: 0.65,
    sheen: 0.35,
    sheenRoughness: 0.3,
    sheenColor: '#fff6ea',
    sheenTint: 0.3,
    edge: 0,
    detailId: 'satin',
    detailScale: 0.5,
  },
  // A chunky knit in a soft halo of fibres.
  wool: {
    roughness: 1,
    metalness: 0,
    specularIntensity: 0.1,
    sheen: 0.8,
    sheenRoughness: 0.85,
    sheenColor: '#ffffff',
    sheenTint: 0.5,
    edge: 0.3,
    detailId: 'knit',
    detailScale: 1.7,
    detailMm: 1.6,
  },
  // Heavy and dry, its wales running across it.
  denim: { roughness: 0.94, metalness: 0, specularIntensity: 0.25, edge: 0.45, detailId: 'twill', detailScale: 1.5 },
  leather: {
    roughness: 0.46,
    metalness: 0,
    clearcoat: 0.35,
    clearcoatRoughness: 0.34,
    edge: 0.4,
    grainScale: 0.9,
  },
  // Crisp and dry, with thick and thin yarns (its colour map).
  linen: { roughness: 0.9, metalness: 0, specularIntensity: 0.35, edge: 0.06, detailId: 'canvas', detailScale: 0.6, detailMm: 0.6 },
  // Broad and glossy, one way only: the highlight runs across the folds.
  satin: {
    roughness: 0.43,
    metalness: 0.02,
    ior: 1.75,
    anisotropy: 0.85,
    anisotropyRotation: Math.PI / 2,
    sheen: 0.2,
    sheenRoughness: 0.35,
    sheenColor: '#fff8ec',
    sheenTint: 0.4,
    edge: 0.1,
    detailId: 'satin',
    detailScale: 0.12,
  },
  // A soft marl, a little downy.
  jersey: {
    roughness: 0.84,
    metalness: 0,
    specularIntensity: 0.5,
    sheen: 0.45,
    sheenRoughness: 0.6,
    sheenColor: '#ffffff',
    sheenTint: 0.3,
    edge: 0.08,
    detailId: 'knit',
    detailScale: 1,
  },
  chiffon: {
    roughness: 0.6,
    metalness: 0,
    sheen: 0.35,
    sheenRoughness: 0.5,
    sheenColor: '#ffffff',
    sheenTint: 0.2,
    opacity: 0.4,
    edge: 0.4,
    grainScale: 0.6,
  },
  // Stiff and dead matte, its coarse yarns standing up.
  canvas: { roughness: 1, metalness: 0, specularIntensity: 0.12, edge: 0.5, detailId: 'canvas', detailScale: 1.4, detailMm: 0.6 },
  // Dark where it faces you, bright where it turns away.
  velvet: {
    roughness: 0.96,
    metalness: 0,
    specularIntensity: 0.1,
    sheen: 1,
    sheenRoughness: 0.32,
    sheenColor: '#f3ece8',
    sheenTint: 0.55,
    edge: 0.35,
    grainScale: 0.9,
  },
  corduroy: {
    roughness: 0.97,
    metalness: 0,
    specularIntensity: 0.15,
    sheen: 0.5,
    sheenRoughness: 0.6,
    sheenColor: '#fff1e0',
    sheenTint: 0.6,
    edge: 0.4,
    grainScale: 1.2,
  },
  // Hairy yarn: a soft halo of fibres over a herringbone.
  tweed: {
    roughness: 1,
    metalness: 0,
    specularIntensity: 0.08,
    sheen: 0.3,
    sheenRoughness: 0.95,
    sheenColor: '#ffffff',
    sheenTint: 0.4,
    edge: 0.42,
    grainScale: 1,
  },
  // Crisper, glassier and more see-through than chiffon.
  organza: {
    roughness: 0.3,
    metalness: 0,
    ior: 1.7,
    sheen: 0.5,
    sheenRoughness: 0.25,
    sheenColor: '#ffffff',
    sheenTint: 0.1,
    opacity: 0.28,
    edge: 0.5,
    grainScale: 0.4,
  },
  crepe: {
    roughness: 0.8,
    metalness: 0,
    specularIntensity: 0.7,
    sheen: 0.2,
    sheenRoughness: 0.6,
    sheenColor: '#ffffff',
    sheenTint: 0.3,
    edge: 0.14,
    grainScale: 2.2,
  },
  // A hard, glossy coat over a smooth base.
  vinyl: { roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06, edge: 0.3, grainScale: 0.4 },
}
