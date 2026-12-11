import { describe, expect, test } from 'vitest'

import {
  CLOTH_LIST_ID,
  clothListVisibilityClass,
  clothSheetHeightClass,
  dualStudioGridClass,
  lookSheetBodyClass,
  lookSheetFrameClass,
  nextClothOpen,
  pinnedStageHeight,
  restingSheetHeight,
  sheetHeightRange,
  studioHeaderClass,
  studioLayersDockClass,
  studioLayersDockBodyClass,
  studioLayersDockHeaderClass,
  studioPhoneBarClass,
  studioPhonePublishClass,
  studioSplitColumns,
  studioPhoneStageClass,
  studioPhoneToolsClass,
  studioSceneClass,
  studioSectionClass,
  MOOD_BOARD_WIDTH,
  STUDIO_RIGHT_BOARD,
  moodBoardDockClass,
  studioCameraBarClass,
} from './studio-chrome'

describe('nextClothOpen', () => {
  test('toggles the sheet', () => {
    expect(
      nextClothOpen({ clothOpen: false, action: 'toggle' }),
    ).toBe(true)
    expect(
      nextClothOpen({ clothOpen: true, action: 'toggle' }),
    ).toBe(false)
  })

  test('keeps the sheet open after a fabric or part change', () => {
    expect(
      nextClothOpen({ clothOpen: true, action: 'apply-fabric' }),
    ).toBe(true)
    expect(
      nextClothOpen({ clothOpen: true, action: 'select-part' }),
    ).toBe(true)
    expect(
      nextClothOpen({ clothOpen: false, action: 'apply-fabric' }),
    ).toBe(false)
  })
})

describe('clothListVisibilityClass', () => {
  test('hides the list while the sheet is closed', () => {
    expect(clothListVisibilityClass({ clothOpen: false })).toEqual({
      hidden: true,
      flex: false,
    })
  })

  test('shows the list while the sheet is open', () => {
    expect(clothListVisibilityClass({ clothOpen: true })).toEqual({
      hidden: false,
      flex: true,
    })
  })
})

describe('clothSheetHeightClass', () => {
  test('keeps an open cloth list shorter than the tool scroll', () => {
    expect(clothSheetHeightClass({ clothOpen: true })).toEqual({
      'max-h-[min(28vh,16rem)] overflow-hidden': true,
    })
    expect(clothSheetHeightClass({ clothOpen: false })).toEqual({
      'max-h-[min(28vh,16rem)] overflow-hidden': false,
    })
  })
})

describe('look sheet chrome', () => {
  test('lets the canvas receive events outside the copy', () => {
    expect(lookSheetFrameClass()).toContain('pointer-events-none')
    expect(lookSheetFrameClass()).not.toContain('overflow-y-auto')
    expect(lookSheetFrameClass()).toContain('from-flv-paper')
  })

  test('makes the copy the scroll surface', () => {
    expect(lookSheetBodyClass()).toContain('pointer-events-auto')
    expect(lookSheetBodyClass()).toContain('overflow-y-auto')
  })

  test('keeps the home-indicator inset at the sm breakpoint', () => {
    expect(lookSheetFrameClass()).toContain(
      'sm:pb-[max(1.5rem,env(safe-area-inset-bottom))]',
    )
    expect(lookSheetFrameClass()).not.toContain('sm:pb-6')
    expect(lookSheetFrameClass()).not.toContain('sm:p-6')
  })

  test('keeps a sheet cap on tablets', () => {
    expect(lookSheetFrameClass()).toContain('max-h-[min(58vh,28rem)]')
    expect(lookSheetFrameClass()).not.toContain('sm:max-h-none')
  })

  test('keeps a stable id for the cloth list', () => {
    expect(CLOTH_LIST_ID).toBe('cloth-list')
  })
})

describe('the mood board at lg', () => {
  test('docks at the right, and the stage stops short of it so the garment stays clear', () => {
    // The class is written out for Tailwind; it must match the width the stage leaves.
    expect(moodBoardDockClass({ lgUp: true })).toContain(`w-[${MOOD_BOARD_WIDTH}]`)
    expect(moodBoardDockClass({ lgUp: true })).toContain('right-3')
    expect(STUDIO_RIGHT_BOARD).toBe(`calc(${MOOD_BOARD_WIDTH} + 1.5rem)`)
    expect(studioSceneClass()).toContain('lg:pr-[var(--studio-right,0px)]')
    expect(dualStudioGridClass()).toContain('lg:pr-[max(0.75rem,var(--studio-right,0px))]')
    expect(studioCameraBarClass()).toContain('var(--studio-right,0px)')
  })

  test('is a full-height sheet below lg', () => {
    expect(moodBoardDockClass({ lgUp: false })).toBe('fixed inset-0 z-50 h-dvh')
  })
})

describe('studio phone chrome', () => {
  test('stops the scene above the tools below lg, and not at lg', () => {
    expect(studioSceneClass()).toContain('pb-[var(--studio-tools-height,0px)]')
    expect(studioSceneClass()).toContain('lg:pb-0')
    expect(studioPhoneStageClass()).toContain('min-h-48')
    expect(studioPhoneStageClass()).toContain('lg:hidden')
    // Preview & Publish's phone stage keeps a larger floor (UX review 26 Nov).
    expect(studioPhoneStageClass({ singleScroll: true })).toContain('min-h-[min(40dvh,24rem)]')
    expect(studioPhoneStageClass({ singleScroll: true })).toContain('lg:hidden')
    expect(dualStudioGridClass()).toContain('pb-[var(--studio-tools-height,0px)]')
    expect(dualStudioGridClass()).toContain('lg:pb-3')
  })

  test('lets tools scroll without pinning publish', () => {
    expect(studioPhoneToolsClass()).toContain('max-h-[min(32vh,18rem)]')
    expect(studioPhoneToolsClass()).toContain('overflow-y-auto')
    expect(studioPhoneToolsClass()).toContain('lg:max-h-none')
  })

  test('keeps publish at the bottom of the tool column, below the tools rather than over them', () => {
    expect(studioPhonePublishClass()).toContain('shrink-0')
    expect(studioPhonePublishClass()).toContain('lg:max-h-[70%]')
    expect(studioPhonePublishClass()).not.toContain('sticky')
    expect(studioPhonePublishClass()).toContain('overflow-y-auto')
    // A third of the phone at most, so the garment keeps its share while publishing.
    expect(studioPhonePublishClass()).toContain('max-h-[min(34vh,24rem)]')
    expect(studioPhonePublishClass()).not.toContain('lg:left-6')
    expect(studioPhonePublishClass()).not.toContain('calc(50%')
  })

  test('on Preview & Publish it leads the column in its flow, so it never covers the tools (beta audit, 10 Dec)', () => {
    const classes = studioPhonePublishClass({ singleScroll: true }).split(' ')
    expect(classes).toContain('lg:order-first')
    expect(classes).not.toContain('lg:sticky')
    // Below lg it scrolls in what the tools leave, rather than squeezing them.
    expect(classes).toContain('max-lg:shrink')
    expect(studioPhoneToolsClass({ singleScroll: true }).split(' ')).toContain('max-lg:[&:not([style])]:shrink-0')
    // A sheet dragged to a height keeps it: then both give way.
    expect(studioPhoneToolsClass().split(' ')).not.toContain('max-lg:[&:not([style])]:shrink-0')
  })
})

describe('studioSectionClass (#163)', () => {
  test('drops the min height when the Draw overlay scrolls on its own', () => {
    expect(studioSectionClass()).toContain('min-h-[30rem]')
    expect(studioSectionClass({ drawInFlow: true })).not.toContain('min-h-')
  })

  test('clips rather than hides where it can, so focus can never scroll the header away', () => {
    for (const drawInFlow of [false, true]) {
      const classes = studioSectionClass({ drawInFlow }).split(' ')
      expect(classes).toContain('supports-[overflow:clip]:overflow-clip')
      // Older Safari has no `clip`: it must still hide, never overflow.
      expect(classes).toContain('overflow-hidden')
    }
  })
})

describe('the studio workspace (2 Dec)', () => {
  test('the split share becomes the flat sides’ fr against the garment’s 1fr', () => {
    expect(studioSplitColumns({ split: 0.5 })).toBe('1.000fr')
    expect(studioSplitColumns({ split: 0.6 })).toBe('1.500fr')
    expect(dualStudioGridClass()).toContain('var(--studio-split,1.5fr)')
    expect(dualStudioGridClass({ flatSides: false })).toContain('lg:grid-cols-1')
  })

  test('a phone’s header is one row, and its tool bar stays on screen at the bottom', () => {
    expect(studioHeaderClass()).not.toContain('flex-col')
    expect(studioHeaderClass()).toContain('flex-wrap')
    expect(studioPhoneBarClass()).toContain('sticky bottom-0')
    expect(studioPhoneBarClass()).toContain('lg:hidden')
    expect(studioPhoneBarClass()).toContain('env(safe-area-inset-bottom)')
  })

  test('without the 11 Dec layout the tool sheet rests near a third of the screen and drags no taller than leaves the garment in view', () => {
    expect(restingSheetHeight({ viewportHeight: 667, layout: false })).toBe(213)
    expect(restingSheetHeight({ viewportHeight: 1000, layout: false })).toBe(288)
    expect(sheetHeightRange({ viewportHeight: 844, layout: false })).toEqual({ min: 120, max: 444 })
    expect(sheetHeightRange({ viewportHeight: 400, layout: false })).toEqual({ min: 120, max: 160 })
  })

  test('with the 11 Dec layout the tool sheet rests at about 42% of the screen, and its resting height is always in range', () => {
    // On by default.
    expect(restingSheetHeight({ viewportHeight: 850 })).toBe(357)
    expect(restingSheetHeight({ viewportHeight: 640 })).toBe(269)
    for (const viewportHeight of [480, 640, 740, 850, 915]) {
      const range = sheetHeightRange({ viewportHeight })
      const resting = restingSheetHeight({ viewportHeight })
      expect(resting).toBeGreaterThanOrEqual(range.min)
      expect(resting).toBeLessThanOrEqual(range.max)
    }
    // Dragged all the way up on a 360 × 640 phone, the garment keeps about 200 px under a 56 px header and a 64 px bar.
    expect(640 - 56 - sheetHeightRange({ viewportHeight: 640 }).max - 64).toBeGreaterThanOrEqual(190)
  })

  test('the pinned stage is what the header, the sheet and the bar leave, so the garment keeps its size from tool to tool', () => {
    expect(pinnedStageHeight({ sheet: 357 })).toBe('calc(100% - var(--studio-chrome-bottom, 0px) - 357px - var(--studio-bar-height, 4.25rem))')
    const pinned = studioPhoneToolsClass({ pinned: true }).split(' ')
    // It fills the sheet instead of sizing to its own content…
    expect(pinned).toContain('max-lg:flex-1')
    expect(pinned).not.toContain('max-h-[min(32vh,18rem)]')
    // …and keeps a floor when publishing shares the sheet.
    expect(pinned).toContain('max-lg:min-h-20')
    // At lg the column is as before.
    expect(pinned).toContain('lg:flex-1')
    expect(studioPhoneToolsClass({ pinned: true, singleScroll: true }).split(' ')).toEqual(expect.arrayContaining(['lg:shrink-0', 'lg:grow', 'lg:overflow-visible']))
  })

  test('Layers hold the foot of the tool column with their own scroll', () => {
    expect(studioLayersDockClass()).toContain('shrink-0')
    expect(studioLayersDockBodyClass()).toContain('overflow-y-auto')
  })

  test('the open Layers dock takes at most 30% of the column; folded it is a 40px bar', () => {
    expect(studioLayersDockClass()).toContain('max-h-[30%]')
    expect(studioLayersDockClass()).toContain('min-h-28')
    expect(studioLayersDockClass()).not.toContain('max-h-[45%]')
    expect(studioLayersDockClass({ collapsed: true })).toContain('h-10')
    expect(studioLayersDockClass({ collapsed: true })).not.toContain('min-h-28')
    expect(studioLayersDockHeaderClass()).toContain('h-10')
  })
})
