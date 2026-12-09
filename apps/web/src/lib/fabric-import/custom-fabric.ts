// Server code (the API's validator) reads this file, so: imports with their extensions.
import { FABRIC_REPEAT_MM, PATTERN_FABRICS, type PatternFabric } from '../pattern/pattern-document.ts'

/**
 * An imported fabric in the canonical document (fabric import, 9 Dec):
 * `base.customFabric`, beside `base.fabric`. Optional and additive: a
 * design without one serializes and hashes exactly as before.
 *
 * - `maps` hold uploaded assets (`{ assetId }`, like an image fill's
 *   source, so the save check, the public scene, remix copies and backups
 *   all find them by the same key). At least one of colour, normal and
 *   roughness.
 * - `repeatMm` is one repeat of the maps, [width, height] in millimetres,
 *   from the U3M's physical size; the garment tiles them to scale.
 * - `drape` is the closest pattern cloth (`drape-map.ts`), and
 *   `base.fabric`, required beside it, the closest base preset: every
 *   path that can't draw the import draws that instead.
 * - `tone` is the colour map's average colour. The garment colour dyes the
 *   map relative to it, so with the colour the import set, the map shows
 *   exactly as scanned (`customFabricTint`).
 * - The rest is the cloth's own description, kept for the tech pack and
 *   the picker: weight, thickness, composition and the finish constants.
 */
export type CustomFabricMap = { assetId: string }

export type CanonicalCustomFabric = {
  name: string
  maps: { color?: CustomFabricMap; normal?: CustomFabricMap; roughness?: CustomFabricMap }
  repeatMm: [number, number]
  drape: PatternFabric
  tone?: `#${string}`
  roughness?: number
  metalness?: number
  sheen?: number
  weightGsm?: number
  thicknessMm?: number
  composition?: string
}

export const CUSTOM_FABRIC_LIMITS = {
  nameLength: 80,
  compositionLength: 120,
  minRepeatMm: 1,
  maxRepeatMm: 10_000,
  maxWeightGsm: 3000,
  maxThicknessMm: 50,
} as const

export const CUSTOM_FABRIC_MAP_SLOTS = ['color', 'normal', 'roughness'] as const

// An upload's id. The app's own library art (`asset_lib_*`, `library-assets.ts`)
// is never a fabric's map: it has no owner, and no fabric scan.
const ASSET_ID_PATTERN = /^asset_(?!lib_)[A-Za-z0-9_-]{8,64}$/
const COLOR_PATTERN = /^#[0-9a-f]{6}$/
const FIELDS = ['name', 'maps', 'repeatMm', 'drape', 'tone', 'roughness', 'metalness', 'sheen', 'weightGsm', 'thicknessMm', 'composition'] as const
const REQUIRED = ['name', 'maps', 'repeatMm', 'drape'] as const

type Report = (path: string, message: string) => void

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype

function isCleanText({ value, max }: { value: unknown; max: number }) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= max &&
    value.trim() === value &&
    // eslint-disable-next-line no-control-regex -- refusing control characters is the point
    !/[\u0000-\u001f\u007f]/.test(value)
  )
}

function checkNumber({ value, path, min, max, minExclusive = false, report }: { value: unknown; path: string; min: number; max: number; minExclusive?: boolean; report: Report }) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    report(path, 'expected a finite number')
    return
  }

  if ((minExclusive ? value <= min : value < min) || value > max) {
    report(path, `out of range ${minExclusive ? '(' : '['}${min}, ${max}]`)
  }
}

/** The validator for `base.customFabric`, in the style of `checkPattern`. */
export function checkCustomFabric({ value, path, report }: { value: unknown; path: string; report: Report }) {
  if (!isRecord(value)) {
    report(path, 'expected an object')
    return
  }

  for (const key of Object.keys(value)) {
    if (!(FIELDS as readonly string[]).includes(key)) report(`${path}.${key}`, 'unknown field')
  }

  for (const key of REQUIRED) {
    if (!(key in value)) report(`${path}.${key}`, 'required')
  }

  if ('name' in value && !isCleanText({ value: value.name, max: CUSTOM_FABRIC_LIMITS.nameLength })) {
    report(`${path}.name`, `expected 1–${CUSTOM_FABRIC_LIMITS.nameLength} characters, trimmed`)
  }

  if ('maps' in value) {
    const maps = value.maps

    if (!isRecord(maps)) {
      report(`${path}.maps`, 'expected an object')
    } else {
      const slots = Object.keys(maps)

      if (slots.length === 0) {
        report(`${path}.maps`, 'expected at least one map')
      }

      for (const slot of slots) {
        const at = `${path}.maps.${slot}`
        const map = maps[slot]

        if (!(CUSTOM_FABRIC_MAP_SLOTS as readonly string[]).includes(slot)) {
          report(at, 'unknown field')
        } else if (!isRecord(map) || Object.keys(map).length !== 1 || typeof map.assetId !== 'string' || !ASSET_ID_PATTERN.test(map.assetId)) {
          report(`${at}.assetId`, 'expected an asset id')
        }
      }

      // The tone is the colour map's; without one there is nothing to dye against.
      if ('tone' in value !== 'color' in maps) {
        report(`${path}.tone`, 'color' in maps ? 'required with a colour map' : 'only with a colour map')
      }
    }
  }

  if ('repeatMm' in value) {
    const repeat = value.repeatMm

    if (!Array.isArray(repeat) || repeat.length !== 2) {
      report(`${path}.repeatMm`, 'expected [width, height]')
    } else {
      repeat.forEach((side, index) =>
        checkNumber({ value: side, path: `${path}.repeatMm[${index}]`, min: CUSTOM_FABRIC_LIMITS.minRepeatMm, max: CUSTOM_FABRIC_LIMITS.maxRepeatMm, report }),
      )
    }
  }

  if ('drape' in value && (typeof value.drape !== 'string' || !(PATTERN_FABRICS as readonly string[]).includes(value.drape))) {
    report(`${path}.drape`, `expected one of ${PATTERN_FABRICS.join(', ')}`)
  }

  if ('tone' in value && (typeof value.tone !== 'string' || !COLOR_PATTERN.test(value.tone))) {
    report(`${path}.tone`, 'expected lowercase #rrggbb')
  }

  for (const key of ['roughness', 'metalness'] as const) {
    if (key in value) checkNumber({ value: value[key], path: `${path}.${key}`, min: 0, max: 1, report })
  }

  // Zero is no sheen: left out, so one look has one form.
  if ('sheen' in value) checkNumber({ value: value.sheen, path: `${path}.sheen`, min: 0, max: 1, minExclusive: true, report })
  if ('weightGsm' in value) checkNumber({ value: value.weightGsm, path: `${path}.weightGsm`, min: 0, max: CUSTOM_FABRIC_LIMITS.maxWeightGsm, minExclusive: true, report })
  if ('thicknessMm' in value) checkNumber({ value: value.thicknessMm, path: `${path}.thicknessMm`, min: 0, max: CUSTOM_FABRIC_LIMITS.maxThicknessMm, minExclusive: true, report })

  if ('composition' in value && !isCleanText({ value: value.composition, max: CUSTOM_FABRIC_LIMITS.compositionLength })) {
    report(`${path}.composition`, `expected 1–${CUSTOM_FABRIC_LIMITS.compositionLength} characters, trimmed`)
  }
}

/** The uploaded assets an imported fabric draws, with the path of each use. */
export function customFabricAssetReferences({ customFabric, path = '$.base.customFabric' }: { customFabric: CanonicalCustomFabric | undefined; path?: string }) {
  if (!customFabric) {
    return []
  }

  return CUSTOM_FABRIC_MAP_SLOTS.flatMap((slot) => {
    const assetId = customFabric.maps[slot]?.assetId
    return assetId ? [{ assetId, path: `${path}.maps.${slot}.assetId` }] : []
  })
}

/** The same, on stored JSON that hasn't been validated (the public scene, remix). */
export function storedCustomFabricAssetIds({ base }: { base: unknown }): string[] {
  const maps = isRecord(base) && isRecord(base.customFabric) && isRecord(base.customFabric.maps) ? base.customFabric.maps : null

  if (!maps) {
    return []
  }

  return CUSTOM_FABRIC_MAP_SLOTS.flatMap((slot) => {
    const map = maps[slot]
    return isRecord(map) && typeof map.assetId === 'string' ? [map.assetId] : []
  })
}

/** Stored JSON with each map's asset id swapped through `copies` (a remix's own copies). */
export function withCopiedFabricMaps({ base, copies }: { base: unknown; copies: ReadonlyMap<string, string> }): unknown {
  if (!isRecord(base) || !isRecord(base.customFabric) || !isRecord(base.customFabric.maps)) {
    return base
  }

  const maps = Object.fromEntries(
    Object.entries(base.customFabric.maps).map(([slot, map]) =>
      isRecord(map) && typeof map.assetId === 'string' && copies.has(map.assetId) ? [slot, { ...map, assetId: copies.get(map.assetId) }] : [slot, map],
    ),
  )

  return { ...base, customFabric: { ...base.customFabric, maps } }
}

/** The name a stranger sees for an imported fabric: the owner's own name for it is theirs. */
export const PUBLIC_CUSTOM_FABRIC_NAME = 'Imported fabric'

/**
 * Stored JSON as a stranger may see it (the public scene, and so a remix):
 * the imported fabric's name and composition are the owner's notes, like
 * layer names, so the name becomes a neutral one (it is required) and the
 * composition goes. Its maps, repeat and finish are what the garment
 * shows, so they stay.
 */
export function withPublicCustomFabric({ base }: { base: unknown }): unknown {
  if (!isRecord(base) || !isRecord(base.customFabric)) {
    return base
  }

  const { name: _name, composition: _composition, ...kept } = base.customFabric
  return { ...base, customFabric: { ...kept, name: PUBLIC_CUSTOM_FABRIC_NAME } }
}

const channel = (hex: string, at: number) => Number.parseInt(hex.slice(at, at + 2), 16)

/**
 * The colour a garment's imported colour map is multiplied by, so the
 * garment colour dyes it: each channel is the garment's over the map's own
 * average (`tone`), at most 1. With the tone itself (what an import sets),
 * that is white and the map shows exactly as scanned; a darker or other
 * colour shifts it toward that colour. A multiply can only darken, so a
 * colour lighter than the cloth leaves that channel as scanned.
 */
export function customFabricTint({ color, tone }: { color: string; tone: string }): `#${string}` {
  const hex = [1, 3, 5]
    .map((at) => {
      const base = channel(color, at)
      const own = channel(tone, at)
      const ratio = own === 0 ? 1 : Math.min(1, base / own)
      return Math.round(ratio * 255).toString(16).padStart(2, '0')
    })
    .join('')
  return `#${hex}`
}

/**
 * How often one repeat fits across a unit of fabric UV. Pattern mode lays
 * fabric UVs at `FABRIC_REPEAT_MM` a unit (`pattern-scene.ts`); the seated
 * models' UVs carry no unit, and are read the same way, so a 100 mm repeat
 * tiles 4 times a unit, like the presets' `mapRepeat`. Kept within 0.25–64
 * so a mistyped size can't make one smear or a moiré.
 */
export function customFabricRepeat({ repeatMm }: { repeatMm: readonly [number, number] }): [number, number] {
  const clamp = (value: number) => Math.min(64, Math.max(0.25, value))
  return [clamp(FABRIC_REPEAT_MM / repeatMm[0]), clamp(FABRIC_REPEAT_MM / repeatMm[1])]
}
