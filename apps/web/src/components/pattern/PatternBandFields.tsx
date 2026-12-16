import { cn } from '../../lib/cn'
import { type CanonicalPattern, PATTERN_TRIM_LIMITS } from '../../lib/pattern/pattern-document'
import { useTrimView } from '../../lib/pattern/trim-view'
import { setBand } from '../../lib/pattern/trims'
import { chromeMutedClass, chromeTextClass } from '../../lib/studio-chrome'
import { BAND_NAMES, DEFAULT_BAND_MM } from '../../lib/trims/garment-trims'
import { MmField, trimButtonClass } from '../trims/trim-fields'

/**
 * Ribbed cuffs and a ribbed hem band in the Pattern editor (client
 * feedback, 15 Dec): switched on like the rib collar, then given a depth
 * and, if wanted, their own colour. They're knitted onto the drape's sleeve
 * ends and hem without draping it again.
 */
export function PatternBandFields({ pattern, onCommit }: { pattern: CanonicalPattern; onCommit: (next: CanonicalPattern, what: string) => boolean }) {
  const view = useTrimView()
  const refusal = { cuffs: view.cuffsRefusal, hem: view.hemRefusal }

  return (
    <div className="flex flex-col gap-2" data-testid="pattern-band-fields">
      {(['cuffs', 'hem'] as const).map((kind) => {
        const band = pattern.trims?.[kind]
        const name = BAND_NAMES[kind]

        return (
          <div key={kind} className="flex flex-col gap-1.5">
            <label className={cn('flex min-h-11 items-center gap-2 border border-flv-line px-3 text-flv-ink', chromeTextClass())}>
              <input
                type="checkbox"
                role="switch"
                name={`pattern-${kind}`}
                checked={Boolean(band)}
                aria-checked={Boolean(band)}
                disabled={Boolean(refusal[kind]) && !band}
                onChange={(event) => onCommit(setBand({ pattern, band: kind, value: event.target.checked ? { height: DEFAULT_BAND_MM[kind] } : null }), event.target.checked ? `${name} on` : `${name} off`)}
                className="accent-flv-accent"
              />
              {name}
            </label>
            {refusal[kind] ? (
              <p className={chromeMutedClass()} data-testid={`pattern-${kind}-refusal`}>
                {refusal[kind]}
              </p>
            ) : null}
            {band ? (
              <div className="flex flex-wrap items-end gap-2">
                <MmField name={`pattern-${kind}-height`} label="Depth, mm" value={band.height} limits={PATTERN_TRIM_LIMITS.bandMm} apply={(height) => onCommit(setBand({ pattern, band: kind, value: { ...band, height } }), `${name} ${height} mm deep`)} />
                <label className="flex flex-col gap-1">
                  <span className={chromeMutedClass()}>Colour</span>
                  <span className="flex min-h-11 items-center gap-2">
                    <input
                      type="color"
                      name={`pattern-${kind}-colour`}
                      value={band.color ?? '#f3efe6'}
                      onChange={(event) => onCommit(setBand({ pattern, band: kind, value: { ...band, color: event.target.value as `#${string}` } }), `${name} colour changed`)}
                      className="size-11 border border-flv-line bg-flv-paper"
                    />
                    {band.color ? (
                      <button type="button" onClick={() => onCommit(setBand({ pattern, band: kind, value: { height: band.height } }), `${name} matches the garment`)} className={trimButtonClass}>
                        Match garment
                      </button>
                    ) : (
                      <span className={chromeMutedClass()}>Matches the garment</span>
                    )}
                  </span>
                </label>
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
