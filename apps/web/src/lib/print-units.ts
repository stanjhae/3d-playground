import { create } from 'zustand'

import { CM_PER_INCH } from './print-resolution'

/**
 * The unit the studio shows real sizes in (expert audit P1-4): centimetres
 * or inches, one setting kept per browser. Sizes are still stored as shares
 * of the side; this only changes what is read out beside them.
 */

export type PrintUnit = 'cm' | 'in'

export const PRINT_UNIT_KEY = 'flv.studio.printUnit'

export function parsePrintUnit({ value }: { value: string | null | undefined }): PrintUnit {
  return value === 'in' ? 'in' : 'cm'
}

/** A length in `unit`, one decimal: "28.0 cm", "11.0 in". */
export function formatLength({ cm, unit }: { cm: number; unit: PrintUnit }) {
  const value = unit === 'in' ? cm / CM_PER_INCH : cm
  // −0.0 reads as a fault: a print on the centre line is at 0.
  const rounded = Math.round(value * 10) / 10
  return `${(rounded === 0 ? 0 : rounded).toFixed(1)} ${unit}`
}

/** Typed text as centimetres, in `unit` ("28", "28 cm", "11in"); null when it isn't a positive length. */
export function parseLength({ text, unit }: { text: string; unit: PrintUnit }): number | null {
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*(cm|in|")?\s*$/i.exec(text)

  if (!match) {
    return null
  }

  const value = Number(match[1]!.replace(',', '.'))
  const typed = match[2]?.toLowerCase()
  const inches = typed ? typed !== 'cm' : unit === 'in'
  return value > 0 ? (inches ? value * CM_PER_INCH : value) : null
}

function readStored(): PrintUnit {
  try {
    return parsePrintUnit({ value: globalThis.localStorage?.getItem(PRINT_UNIT_KEY) })
  } catch {
    return 'cm'
  }
}

export const usePrintUnit = create<{ unit: PrintUnit; setUnit: ({ unit }: { unit: PrintUnit }) => void }>((set) => ({
  unit: readStored(),
  setUnit: ({ unit }) => {
    try {
      globalThis.localStorage?.setItem(PRINT_UNIT_KEY, unit)
    } catch {
      // Blocked storage still switches for this visit.
    }

    set({ unit })
  },
}))
