import { describe, expect, it } from 'vitest'

import { imageFileIn } from './StudioFileDrop'

const file = (name: string, type: string) => new File(['x'], name, { type })

describe('an image among dropped or pasted files', () => {
  it('takes the first image, by type or by name', () => {
    const png = file('a.png', 'image/png')
    expect(imageFileIn({ files: [file('notes.txt', 'text/plain'), png] })).toBe(png)
    expect(imageFileIn({ files: [file('logo.SVG', '')] })?.name).toBe('logo.SVG')
  })

  it('is null for none', () => {
    expect(imageFileIn({ files: [file('notes.pdf', 'application/pdf')] })).toBeNull()
    expect(imageFileIn({ files: null })).toBeNull()
  })
})
