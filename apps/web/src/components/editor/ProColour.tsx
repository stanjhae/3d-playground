import { ColourChoice } from './ColourChoice'

/**
 * Any colour, for a place with no house colours of its own (the mood board,
 * a colourway): the one colour control (`ColourChoice`) without the house
 * swatches. The colour in use, recent ones, any colour, the eyedropper and
 * the hex code work as everywhere else. `onChange` gets `#rrggbb`.
 */
export function ProColour({
  label,
  value,
  onChange,
}: {
  /** What the colour is for, e.g. "Board colour". */
  label: string
  value: string
  onChange: ({ color }: { color: string }) => void
}) {
  return <ColourChoice label={label} value={value} presets={[]} onChange={onChange} />
}
