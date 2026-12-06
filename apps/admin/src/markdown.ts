/**
 * A small Markdown reader for the Testing kit (docs/testing-kit/*.md). It
 * covers what those files use, nothing more: headings, paragraphs, lists
 * (with `[ ]` checkboxes), tables, quotes, rules, and inline bold, italic,
 * code and links. The result is plain data that React renders as elements,
 * so no HTML from a file is ever injected into the page.
 */

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: Inline[] }
  | { type: 'em'; children: Inline[] }
  | { type: 'code'; text: string }
  | { type: 'link'; href: string; children: Inline[] }

export type ListItem = { checkbox: boolean; content: Inline[] }

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; content: Inline[]; id: string }
  | { type: 'paragraph'; content: Inline[] }
  | { type: 'list'; ordered: boolean; start: number; items: ListItem[] }
  | { type: 'table'; header: Inline[][]; rows: Inline[][][] }
  | { type: 'quote'; content: Inline[] }
  | { type: 'rule' }

/** Links may go to the web, to an email address, or within the page. */
function safeHref(href: string) {
  return /^(https?:\/\/|mailto:|#)/i.test(href) ? href : null
}

const INLINE = /(\*\*([^*]+)\*\*)|(`([^`]+)`)|(\[([^\]]+)\]\(([^)\s]+)\))|(\*([^*\s][^*]*)\*)|((?<![A-Za-z0-9])_([^_\s][^_]*)_(?![A-Za-z0-9]))/

export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  let rest = text

  while (rest) {
    const match = INLINE.exec(rest)

    if (!match) {
      out.push({ type: 'text', text: rest })
      break
    }

    if (match.index > 0) {
      out.push({ type: 'text', text: rest.slice(0, match.index) })
    }

    if (match[1]) out.push({ type: 'strong', children: parseInline(match[2]) })
    else if (match[3]) out.push({ type: 'code', text: match[4] })
    else if (match[5]) {
      const href = safeHref(match[7])
      out.push(href ? { type: 'link', href, children: parseInline(match[6]) } : { type: 'text', text: match[6] })
    } else if (match[8]) out.push({ type: 'em', children: parseInline(match[9]) })
    else out.push({ type: 'em', children: parseInline(match[11]) })

    rest = rest.slice(match.index + match[0].length)
  }

  return out
}

/** The plain words of some inline content, for ids and the contents list. */
export function inlineText(content: Inline[]): string {
  return content.map((node) => ('text' in node ? node.text : inlineText(node.children))).join('')
}

export function slugify(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => parseInline(cell.trim()))

const LIST_ITEM = /^\s*(?:([-*])|(\d+)[.)])\s+(.*)$/

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  const used = new Map<string, number>()
  let index = 0

  const uniqueId = (text: string) => {
    const base = slugify(text) || 'section'
    const count = used.get(base) ?? 0
    used.set(base, count + 1)
    return count ? `${base}-${count + 1}` : base
  }

  while (index < lines.length) {
    const line = lines[index]

    if (!line.trim()) {
      index += 1
      continue
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(line)

    if (heading) {
      const content = parseInline(heading[2].trim())
      blocks.push({ type: 'heading', level: heading[1].length as 1 | 2 | 3 | 4, content, id: uniqueId(inlineText(content)) })
      index += 1
      continue
    }

    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      blocks.push({ type: 'rule' })
      index += 1
      continue
    }

    if (line.trim().startsWith('|') && /^\s*\|?\s*:?-{3,}/.test(lines[index + 1] ?? '')) {
      const header = cells(line)
      const rows: Inline[][][] = []
      index += 2

      while (index < lines.length && lines[index].trim().startsWith('|')) {
        rows.push(cells(lines[index]))
        index += 1
      }

      blocks.push({ type: 'table', header, rows })
      continue
    }

    if (line.startsWith('>')) {
      const quoted: string[] = []

      while (index < lines.length && lines[index].startsWith('>')) {
        quoted.push(lines[index].replace(/^>\s?/, ''))
        index += 1
      }

      blocks.push({ type: 'quote', content: parseInline(quoted.join(' ').trim()) })
      continue
    }

    const first = LIST_ITEM.exec(line)

    if (first) {
      const ordered = Boolean(first[2])
      const items: ListItem[] = []

      while (index < lines.length) {
        const item = LIST_ITEM.exec(lines[index])

        if (item && Boolean(item[2]) === ordered) {
          const box = /^\[( |x)\]\s+(.*)$/i.exec(item[3])
          items.push({ checkbox: Boolean(box), content: parseInline(box ? box[2] : item[3]) })
          index += 1
        } else if (items.length && /^\s{2,}\S/.test(lines[index])) {
          // A wrapped line belongs to the item above it.
          const last = items[items.length - 1]
          last.content = [...last.content, { type: 'text', text: ' ' }, ...parseInline(lines[index].trim())]
          index += 1
        } else {
          break
        }
      }

      blocks.push({ type: 'list', ordered, start: ordered ? Number(first[2]) : 1, items })
      continue
    }

    const paragraph: string[] = []

    while (
      index < lines.length &&
      lines[index].trim() &&
      !/^(#{1,4})\s/.test(lines[index]) &&
      !lines[index].startsWith('>') &&
      !LIST_ITEM.test(lines[index]) &&
      !lines[index].trim().startsWith('|') &&
      !/^\s*(-{3,}|\*{3,})\s*$/.test(lines[index])
    ) {
      paragraph.push(lines[index].trim())
      index += 1
    }

    blocks.push({ type: 'paragraph', content: parseInline(paragraph.join(' ')) })
  }

  return blocks
}
