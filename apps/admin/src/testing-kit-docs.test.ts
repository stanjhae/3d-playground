import { describe, expect, test } from 'vitest'

import readingTheNumbers from '../../../docs/testing-kit/reading-the-numbers.md?raw'
import screener from '../../../docs/testing-kit/screener.md?raw'
import sus from '../../../docs/testing-kit/sus.md?raw'
import usabilityScript from '../../../docs/testing-kit/usability-script.md?raw'
import { type Block, inlineText, parseMarkdown } from './markdown.ts'

/** The kit is read on Tuesday from these files: check they say what the admin promises. */

const headings = (source: string) =>
  parseMarkdown(source)
    .filter((block): block is Extract<Block, { type: 'heading' }> => block.type === 'heading')
    .map((block) => inlineText(block.content))

describe('the testing kit', () => {
  test('the usability script has the five studio tasks, each with success criteria and what to observe', () => {
    const blocks = parseMarkdown(usabilityScript)
    const tasks = headings(usabilityScript).filter((text) => /^Task \d/.test(text))
    expect(tasks).toEqual([
      'Task 1: Create a tee',
      'Task 2: Add a graphic and make it bigger',
      'Task 3: Change what the shirt is made of',
      'Task 4: Publish and share it',
      'Task 5: Vote with Compare two',
    ])

    const text = blocks.map((block) => ('content' in block ? inlineText(block.content) : '')).join('\n')
    expect(text.match(/^Success:/gm)).toHaveLength(5)
    expect(text.match(/^Observe$/gm)).toHaveLength(5)
  })

  test('the SUS has its ten statements and the scoring', () => {
    const table = parseMarkdown(sus).find((block) => block.type === 'table')
    expect(table?.type === 'table' && table.rows).toHaveLength(10)
    expect(sus).toMatch(/multiply by 2\.5/)
  })

  test('the screener and the guide to the numbers are there', () => {
    expect(headings(screener)[0]).toMatch(/Screener/)
    expect(headings(readingTheNumbers)).toEqual(expect.arrayContaining(['The funnel', 'Weekly cohorts and retention', 'In-app feedback']))
  })

  test('no nested lists: the kit’s reader keeps lists one level deep', () => {
    for (const source of [usabilityScript, screener, sus, readingTheNumbers]) {
      expect(source).not.toMatch(/^[ \t]+([-*]|\d+\.) /m)
    }
  })

  test('every link goes somewhere the admin can open', () => {
    for (const source of [usabilityScript, screener, sus, readingTheNumbers]) {
      expect(source).not.toMatch(/\]\((?!https?:\/\/|mailto:)/)
    }
  })
})
