import type { SelfCollisionMode } from './self-collision.ts'

/**
 * How hard the cloth worker tries to keep cloth off cloth on this device.
 * Full on every device for now. The light mode (a collision pass every
 * other substep, at a wider reach) was meant for phone-class CPUs, but in
 * Chromium at 4× CPU throttle it wasn't faster in wall time: the drapes it
 * makes take longer to settle, which eats the saving per step (PR table).
 * `?cloth=light` or `?cloth=full` in the address picks one, for measuring.
 * `LIGHT_ON_LOW_END` turns the device check back on once light pays off.
 */
const LIGHT_ON_LOW_END = false


export function collisionModeFor({ cores, memoryGb, override }: { cores?: number; memoryGb?: number; override?: string | null }): Exclude<SelfCollisionMode, 'off'> {
  if (override === 'light' || override === 'full') {
    return override
  }

  if (!LIGHT_ON_LOW_END) {
    return 'full'
  }

  // Unknown counts are taken as a capable device: a desktop browser that hides them is rarely slow.
  return (cores !== undefined && cores <= 4) || (memoryGb !== undefined && memoryGb <= 2) ? 'light' : 'full'
}

/** This browser's mode. */
export function deviceCollisionMode(): Exclude<SelfCollisionMode, 'off'> {
  if (typeof navigator === 'undefined') {
    return 'full'
  }

  let override: string | null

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
