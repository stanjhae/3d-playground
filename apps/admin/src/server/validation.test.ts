import { describe, expect, test } from 'vitest'

import { csvCell, csvFilename, parseRange, percent, rangeArgs, sectionTable, toCsv } from './validation.ts'

describe('date ranges', () => {
  test('whole UTC days, the end day included', () => {
    expect(rangeArgs({ from: '2026-12-01', to: '2026-12-31' })).toEqual({ p_from: '2026-12-01T00:00:00.000Z', p_to: '2027-01-01T00:00:00.000Z' })
    expect(rangeArgs({ from: null, to: null })).toEqual({ p_from: null, p_to: null })
  })

  test('empty values are open ends', () => {
    expect(parseRange(new URLSearchParams('from=&to='))).toEqual({ from: null, to: null })
  })

  test('refuses dates that do not exist, and a backwards range', () => {
    expect(() => parseRange(new URLSearchParams('from=2026-02-30'))).toThrow(/YYYY-MM-DD/)
    expect(() => parseRange(new URLSearchParams('to=1 Dec'))).toThrow(/YYYY-MM-DD/)
    expect(() => parseRange(new URLSearchParams('from=2026-12-02&to=2026-12-01'))).toThrow(/after/)
    expect(parseRange(new URLSearchParams('from=2026-12-01&to=2026-12-01'))).toEqual({ from: '2026-12-01', to: '2026-12-01' })
  })
})

describe('CSV', () => {
  test('quotes commas, quotes and line breaks', () => {
    expect(csvCell('plain')).toBe('plain')
    expect(csvCell('a, b')).toBe('"a, b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('two\nlines')).toBe('"two\nlines"')
  })

  test('text that a spreadsheet would run as a formula is defused', () => {
    expect(csvCell('=1+1')).toBe("'=1+1")
    expect(csvCell('+44 7700')).toBe("'+44 7700")
    expect(csvCell('@me')).toBe("'@me")
    expect(csvCell('-cmd')).toBe("'-cmd")
    expect(csvCell(-3)).toBe('-3')
  })

  test('empty, booleans and lists', () => {
    expect(csvCell(null)).toBe('')
    expect(csvCell(undefined)).toBe('')
    expect(csvCell(true)).toBe('true')
    expect(csvCell(['fit', 'colour'])).toBe('fit; colour')
  })

  test('a file has a BOM, a header and CRLF lines', () => {
    expect(toCsv({ header: ['a', 'b'], rows: [[1, 'x']] })).toBe('\uFEFFa,b\r\n1,x\r\n')
  })

  test('cohorts export the return rate', () => {
    const table = sectionTable('cohorts', { weeks: [{ weekStart: '2026-11-30', signups: 8, createdDesign: 5, published: 2, returned7d: 3, complete: false }] })
    expect(table.rows[0]).toEqual(['2026-11-30', 8, 5, 2, 3, 37.5, false])
  })

  test('file names say the range', () => {
    expect(csvFilename({ section: 'wear-notes', range: { from: '2026-11-01', to: null } })).toBe('flv-wear-notes-2026-11-01-to-now.csv')
  })
})

test('percent: one decimal, empty when there is nothing to divide by', () => {
  expect(percent(1, 3)).toBe(33.3)
  expect(percent(0, 0)).toBeNull()
})
