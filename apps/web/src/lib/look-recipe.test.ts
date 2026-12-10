import { describe, expect, test } from 'vitest'

import { createEmptyDesign } from './design-schema'
import {
  lookRecipe,
  lookShareLine,
  pickSoonLooks,
  SHARE_LINE_MAX,
} from './look-recipe'

describe('lookRecipe', () => {
  test('names only cloth that lives on the form', () => {
    const design = {
      ...createEmptyDesign({ id: 'look-midnight-silk' }),
      garmentId: 'column' as const,
      overrides: [
        {
          meshName: 'body',
          color: '#1a1c22',
          mapId: 'cotton-weave',
        },
        {
          meshName: 'collar',
          color: '#c4a15a',
          mapId: 'silk-shine',
        },
        {
          meshName: 'lining',
          color: '#e8c4b8',
          mapId: 'silk-shine',
        },
        {
          meshName: 'hardware',
          color: '#6b1d2a',
          mapId: 'leather-grain',
        },
      ],
    }

    expect(lookRecipe({ design })).toBe('Gown · Ink Cotton')
  })

  test('reads cotton and leather on shirt and skirt', () => {
    const design = {
      ...createEmptyDesign({ id: 'look-mixed' }),
      garmentId: 'mixed' as const,
      overrides: [
        {
          meshName: 'body',
          color: '#f3efe6',
          mapId: 'cotton-weave',
        },
        {
          meshName: 'skirt',
          color: '#4a2f22',
          mapId: 'leather-grain',
        },
      ],
    }

    expect(lookRecipe({ design })).toBe('Shirt & skirt · Cotton and Leather')
  })

  test('keeps jacket lining and collar in the line', () => {
    const design = {
      ...createEmptyDesign({ id: 'look-jacket' }),
      garmentId: 'jacket' as const,
      overrides: [
        {
          meshName: 'body',
          color: '#f4ead4',
          mapId: 'silk-shine',
        },
        {
          meshName: 'lining',
          color: '#e8c4b8',
          mapId: 'silk-shine',
        },
        {
          meshName: 'collar',
          color: '#f6e7d8',
          mapId: 'silk-shine',
        },
      ],
    }

    expect(lookRecipe({ design })).toBe('Jacket · Ivory Silk, Blush Silk and Silk')
  })

  test('keeps the last cloth on a part', () => {
    const design = {
      ...createEmptyDesign({ id: 'look-last-cloth' }),
      garmentId: 'gown' as const,
      overrides: [
        {
          meshName: 'body',
          color: '#f3efe6',
          mapId: 'cotton-weave',
        },
        {
          meshName: 'body',
          color: '#f6e7d8',
          mapId: 'silk-shine',
        },
      ],
    }

    expect(lookRecipe({ design })).toBe('Gown · Silk')
  })

  test('names ink on a painted tee', () => {
    expect(
      lookRecipe({
        design: {
          ...createEmptyDesign({ id: 'look-ink' }),
          garmentId: 'tee',
          overrides: [
            {
              meshName: 'body',
              color: '#f6e7d8',
              mapId: 'silk-shine',
            },
          ],
          artMap: 'data:image/png;base64,abc',
        },
      }),
      ).toBe('Tee · Silk · Ink')
  })

  test('names the cut on a painted house tee', () => {
    expect(
      lookRecipe({
        design: {
          ...createEmptyDesign({ id: 'look-house-ink' }),
          garmentId: 'tee',
          structural: { neck: 'v', hem: 'crop', sleeve: 'long' },
          overrides: [
            {
              meshName: 'body',
              color: '#f6e7d8',
              mapId: 'silk-shine',
            },
          ],
          artMap: 'data:image/png;base64,abc',
        },
      }),
    ).toBe('Tee · V · Crop · Long sleeve · Silk · Ink')
  })

  test('names a long hem without calling the sleeve Short', () => {
    expect(
      lookRecipe({
        design: {
          ...createEmptyDesign({ id: 'look-long-hem' }),
          garmentId: 'tee',
          structural: { hem: 'long', sleeve: 'short' },
          overrides: [
            {
              meshName: 'body',
              color: '#f6e7d8',
              mapId: 'silk-shine',
            },
          ],
        },
      }),
    ).toBe('Tee · Long hem · Silk')
  })


  test('is the form alone when no cloth is applied', () => {
    expect(
      lookRecipe({
        design: createEmptyDesign({ id: 'look-plain' }),
      }),
    ).toBe('Gown')
  })
})

describe('pickSoonLooks', () => {
  test('keeps the house leader, then fills with painted looks', () => {
    const painted = {
      ...createEmptyDesign({ id: 'look-ink' }),
      garmentId: 'tee' as const,
      title: 'Ink 01',
      votes: 1,
      artMap: 'data:image/png;base64,abc',
    }
    const paintedTwo = {
      ...createEmptyDesign({ id: 'look-ink-2' }),
      garmentId: 'tee' as const,
      title: 'Ink 02',
      votes: 2,
      artMap: 'data:image/png;base64,def',
    }
    const paintedThree = {
      ...createEmptyDesign({ id: 'look-ink-3' }),
      garmentId: 'tee' as const,
      title: 'Ink 03',
      votes: 3,
      artMap: 'data:image/png;base64,ghi',
    }
    const gown = {
      ...createEmptyDesign({ id: 'look-gown' }),
      title: 'Silk 01',
      votes: 8,
    }

    expect(
      pickSoonLooks({
        designs: [painted, paintedTwo, paintedThree, gown],
      }).map((look) => look.id),
    ).toEqual(['look-gown', 'look-ink-3', 'look-ink-2'])
  })
})

describe('lookShareLine', () => {
  test('without an author it says what the site is, with one full stop (benchmark P2-4)', () => {
    expect(lookShareLine({ recipe: '', author: '' })).toBe('Design garments in 3D and put them to the vote.')
    expect(lookShareLine({ recipe: '', author: '', credit: 'Gown by Style3D CG, CC BY 4.0' })).toBe(
      'Design garments in 3D and put them to the vote. Gown by Style3D CG, CC BY 4.0',
    )
  })

  test('puts the recipe before the author', () => {
    expect(
      lookShareLine({
        recipe: 'Gown · Ink Cotton',
        author: 'Elise Moreau',
      }),
    ).toBe('Gown · Ink Cotton. By Elise Moreau')
  })

  test('keeps a garment credit within the share cut', () => {
    const line = lookShareLine({
      recipe: `Tailored suit · ${'Ink Cotton, '.repeat(20)}`,
      author: 'Elise Moreau',
      credit: 'Tailored suit by Style3D CG (modified), CC BY 4.0',
    })

    expect(line.length).toBeLessThanOrEqual(SHARE_LINE_MAX)
    expect(line.endsWith(
      'By Elise Moreau. Tailored suit by Style3D CG (modified), CC BY 4.0',
    )).toBe(true)
    expect(line.startsWith('Tailored suit · Ink Cotton')).toBe(true)
  })

  test('leaves short lines untouched with a credit', () => {
    expect(
      lookShareLine({
        recipe: 'Hoodie',
        author: 'Ada Voss',
        credit: 'Hoodie by Style3D CG, CC BY 4.0',
      }),
    ).toBe('Hoodie. By Ada Voss. Hoodie by Style3D CG, CC BY 4.0')
  })
})
