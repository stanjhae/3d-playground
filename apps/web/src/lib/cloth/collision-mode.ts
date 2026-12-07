import type { SelfCollisionMode } from './self-collision.ts'

/**
 * How hard the cloth worker tries to keep cloth off cloth on this device.
 * Full everywhere that can afford it; the light mode (a collision pass
 * every other substep) on a phone-class CPU, where a coat would otherwise
 * take noticeably longer to drape. `?cloth=light` or `?cloth=full` in the
 * address overrides it, for measuring and for support.
 */
export function collisionModeFor({ cores, memoryGb, override }: { cores?: number; memoryGb?: number; override?: string | null }): Exclude<SelfCollisionMode, 'off'> {
  if (override === 'light' || override === 'full') {
    return override
  }

  // Unknown counts are taken as a capable device: a desktop browser that hides them is rarely slow.
  return (cores !== undefined && cores <= 4) || (memoryGb !== undefined && memoryGb <= 2) ? 'light' : 'full'
}

/** This browser's mode. */
export function deviceCollisionMode(): Exclude<SelfCollisionMode, 'off'> {
  if (typeof navigator === 'undefined') {
    return 'full'
  }

  let override: string | null = null

  try {
    override = new URLSearchParams(globalThis.location?.search ?? '').get('cloth')
  } catch {
    override = null
  }

  return collisionModeFor({
    cores: navigator.hardwareConcurrency || undefined,
    memoryGb: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
    override,
  })
}
