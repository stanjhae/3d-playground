import { describe, expect, test } from 'vitest'

import { type Block, inlineText, parseInline, parseMarkdown } from './markdown.ts'

describe('inline', () => {
  test('bold, italic, code and links', () => {
    expect(parseInline('a **b** *c* _d_ `e` [f](https://x.example)')).toEqual([
      { type: 'text', text: 'a ' },
      { type: 'strong', children: [{ type: 'text', text: 'b' }] },
      { type: 'text', text: ' ' },
      { type: 'em', children: [{ type: 'text', text: 'c' }] },
      { type: 'text', text: ' ' },
      { type: 'em', children: [{ type: 'text', text: 'd' }] },
      { type: 'text', text: ' ' },
      { type: 'code', text: 'e' },
      { type: 'text', text: ' ' },
      { type: 'link', href: 'https://x.example', children: [{ type: 'text', text: 'f' }] },
    ])
  })

  test('a link to anything but the web, mail or this page is plain text', () => {
    expect(parseInline('[x](javascript:alert(1))')[0]).toEqual({ type: 'text', text: 'x' })
    expect(parseInline('[x](#tasks)')[0]).toMatchObject({ type: 'link', href: '#tasks' })
  })

  test('HTML stays text', () => {
    expect(parseInline('<img src=x onerror=alert(1)>')).toEqual([{ type: 'text', text: '<img src=x onerror=alert(1)>' }])
  })

  test('snake_case words are not italic', () => {
    expect(inlineText(parseInline('the share_link_copied event'))).toBe('the share_link_copied event')
  })
})

describe('blocks', () => {
  const doc = `# Title

Some text
over two lines.

## Tasks

1. First
2. Second
   continued

- [ ] Tick me
- plain

| A | B |
| --- | --- |
| **1** | 2 |

> A quote

---

## Tasks`

  const blocks = parseMarkdown(doc)

  test('reads each kind of block', () => {
    expect(blocks.map((block) => block.type)).toEqual(['heading', 'paragraph', 'heading', 'list', 'list', 'table', 'quote', 'rule', 'heading'])
  })

  test('joins a paragraph’s lines', () => {
    expect(blocks[1]).toEqual({ type: 'paragraph', content: [{ type: 'text', text: 'Some text over two lines.' }] })
  })

  test('ordered lists, wrapped items and checkboxes', () => {
    expect(blocks[3]).toMatchObject({ type: 'list', ordered: true, start: 1 })
    expect(inlineText((blocks[3] as Extract<Block, { type: 'list' }>).items[1].content)).toBe('Second continued')
    expect(blocks[4]).toMatchObject({ type: 'list', ordered: false, items: [{ checkbox: true }, { checkbox: false }] })
  })

  test('tables', () => {
    expect(blocks[5]).toMatchObject({ type: 'table', header: [[{ text: 'A' }], [{ text: 'B' }]], rows: [[[{ type: 'strong' }], [{ text: '2' }]]] })
  })

  test('headings get unique ids for links within the page', () => {
    expect(blocks[2]).toMatchObject({ id: 'tasks' })
    expect(blocks[8]).toMatchObject({ id: 'tasks-2' })
  })
})
