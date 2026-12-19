import {
  CREATE_STEP_IDS,
  MERGED_CREATE_STEPS,
  type CreateStepId,
} from './create-steps'
import { GARMENT_IDS, isUpcomingGarment, type GarmentId } from './design-schema'
import type { HemId, NeckId, SleeveId } from './design-document'

export type CreateSearch = {
  design?: string
  /** An owned cloud design (A05 #149). */
  cloud?: string
  step?: CreateStepId
  garment?: GarmentId
  color?: string
  neck?: NeckId
  hem?: HemId
  sleeve?: SleeveId
  /**
   * A design started from a garment tile (`design-start.ts`): a local draft
   * until its first real change, when the cloud design is made. `?fresh=1`.
   */
  fresh?: true
}

const NECK_IDS = ['crew', 'v'] as const
const HEM_IDS = ['crop', 'long'] as const
const SLEEVE_IDS = ['short', 'long'] as const

export function parseCreateStep({
  value,
}: {
  value: unknown
}): CreateStepId | undefined {
  if (typeof value !== 'string') {
    return undefined
  }

  // Own keys only: `?step=constructor` must not find Object.prototype.
  if (Object.hasOwn(MERGED_CREATE_STEPS, value)) {
    return MERGED_CREATE_STEPS[value]
  }

  return CREATE_STEP_IDS.find((step) => step === value)
}

function parseGarment({
  value,
}: {
  value: unknown
}): GarmentId | undefined {
  if (typeof value !== 'string') {
    return undefined
  }

  return (GARMENT_IDS as readonly string[]).includes(value) && !isUpcomingGarment({ garmentId: value })
    ? (value as GarmentId)
    : undefined
}

function parseHexColor({
  value,
}: {
  value: unknown
}): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }

  return /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : undefined
}

function parseNeck({
  value,
}: {
  value: unknown
}): NeckId | undefined {
  return typeof value === 'string' &&
    (NECK_IDS as readonly string[]).includes(value)
    ? (value as NeckId)
    : undefined
}

function parseHem({
  value,
}: {
  value: unknown
}): HemId | undefined {
  return typeof value === 'string' &&
    (HEM_IDS as readonly string[]).includes(value)
    ? (value as HemId)
    : undefined
}

function parseSleeve({
  value,
}: {
  value: unknown
}): SleeveId | undefined {
  return typeof value === 'string' &&
    (SLEEVE_IDS as readonly string[]).includes(value)
    ? (value as SleeveId)
    : undefined
}

export function parseCreateSearch({
  search,
}: {
  search: Record<string, unknown>
}): CreateSearch {
  // Every key is named, even when invalid: the router keeps raw query values
  // under keys this leaves out, so a bad `?step=garment` reached the studio
  // as-is and crashed it (third outside test pass).
  const next: CreateSearch = {
    design: undefined,
    cloud: undefined,
    step: undefined,
    garment: undefined,
    color: undefined,
    neck: undefined,
    hem: undefined,
    sleeve: undefined,
    fresh: undefined,
  }

  if (typeof search.design === 'string' && search.design.length > 0) {
    next.design = search.design
  }

  if (
    typeof search.cloud === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(search.cloud)
  ) {
    next.cloud = search.cloud
  }

  const step = parseCreateStep({ value: search.step })
  if (step) {
    next.step = step
  }

  const garment = parseGarment({ value: search.garment })
  if (garment) {
    next.garment = garment
  }

  const color = parseHexColor({ value: search.color })
  if (color) {
    next.color = color
  }

  const neck = parseNeck({ value: search.neck })
  if (neck) {
    next.neck = neck
  }

  const hem = parseHem({ value: search.hem })
  if (hem) {
    next.hem = hem
  }

  const sleeve = parseSleeve({ value: search.sleeve })
  if (sleeve) {
    next.sleeve = sleeve
  }

  // A fresh start is about a garment: alone, or beside a design, it means nothing.
  if ((search.fresh === 1 || search.fresh === '1' || search.fresh === true || search.fresh === 'true') && next.garment && !next.cloud && !next.design) {
    next.fresh = true
  }

  return next
}

export function createStudioSearch({
  step,
  design,
  garment,
  color,
  neck,
  hem,
  sleeve,
  fresh,
}: CreateSearch = {}): CreateSearch {
  return {
    ...(design ? { design } : {}),
    ...(step ? { step } : {}),
    ...(garment ? { garment } : {}),
    ...(color ? { color } : {}),
    ...(neck ? { neck } : {}),
    ...(hem ? { hem } : {}),
    ...(sleeve ? { sleeve } : {}),
    ...(fresh && garment ? { fresh } : {}),
  }
}

export function createStudioHref({
  step,
  design,
  garment,
  color,
  neck,
  hem,
  sleeve,
  fresh,
}: CreateSearch = {}) {
  const params = new URLSearchParams()
  const search = createStudioSearch({
    step,
    design,
    garment,
    color,
    neck,
    hem,
    sleeve,
    fresh,
  })

  if (search.step) {
    params.set('step', search.step)
  }

  if (search.design) {
    params.set('design', search.design)
  }

  if (search.garment) {
    params.set('garment', search.garment)
  }

  if (search.color) {
    params.set('color', search.color)
  }

  if (search.neck) {
    params.set('neck', search.neck)
  }

  if (search.hem) {
    params.set('hem', search.hem)
  }

  if (search.sleeve) {
    params.set('sleeve', search.sleeve)
  }

  if (search.fresh) {
    params.set('fresh', '1')
  }

  const query = params.toString()
  return query.length > 0 ? `/create?${query}` : '/create'
}
