import type { CanonicalDocument, Color } from './canonical-document'
import { contrastBetween } from './cloth-color'
import { clothColourOf, printColourOf } from './colourways'

/**
 * The cloth a new colourway starts on: a house colour no colourway uses
 * yet, so it looks new, and one the print still shows on (beta pass, 2 Dec:
 * a black print on the first unused colour, black, vanished). Falls back to
 * the unused colour the print stands out on most.
 */
export function newColourwayCloth({ document, choices }: { document: CanonicalDocument; choices: readonly Color[] }): Color {
  const used = new Set<Color>([clothColourOf({ base: document.base }), ...(document.colourways ?? []).flatMap((entry) => ('cloth' in entry && entry.cloth ? [entry.cloth] : []))])
  const print = printColourOf({ document })
  const unused = choices.filter((choice) => !used.has(choice))
  if (!print) {
    return unused[0] ?? choices[0]!
  }

  const contrast = (choice: Color) => contrastBetween({ a: choice, b: print })
  const shows = unused.find((choice) => contrast(choice) >= 2.5)
  // None clears the bar: the unused colour the print stands out on most.
  const best = [...unused].sort((a, b) => contrast(b) - contrast(a))[0]
  return shows ?? best ?? choices[0]!
}
