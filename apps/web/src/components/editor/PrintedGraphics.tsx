import { useId } from 'react'

import { PRINTED_GRAPHICS } from '../../lib/printed-graphics'
import { chromeKickerClass, chromeMutedClass } from '../../lib/studio-chrome'
import { GraphicTiles, useAddGraphic } from './GraphicTiles'

/**
 * "Printed 2D" (client review, 19 Dec): pockets, buttons and zips as flat
 * prints, in the Sewing pattern & pockets step under the sewn ones, with its
 * own title. They are not in the Graphics library
 * (`PRINTED_GRAPHICS_IN_LIBRARY`, lib/printed-graphics.ts).
 */
export function PrintedGraphics() {
  const titleId = useId()
  const { add, message, error } = useAddGraphic({ next: 'Open Graphics to move or resize it.' })

  return (
    <section aria-labelledby={titleId} data-testid="printed-graphics" className="flex flex-col gap-3 border-t border-flv-line pt-3">
      <h2 id={titleId} className={chromeKickerClass()}>
        Printed 2D
      </h2>
      <p className={chromeMutedClass()}>Pockets, buttons and zips printed flat on the cloth, not sewn on.</p>
      {message ? (
        <p role="status" className="font-body text-sm text-flv-ink">
          {message}
        </p>
      ) : null}
      {error ? (
        <p role="status" className="font-body text-sm text-flv-accent">
          {error}
        </p>
      ) : null}
      <GraphicTiles
        label="Printed pockets, buttons and zips"
        assets={PRINTED_GRAPHICS}
        onAdd={add}
        className="grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))]"
      />
    </section>
  )
}
