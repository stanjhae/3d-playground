/**
 * A small, forgiving XML reader for SVG pattern files: elements with
 * their attributes, children and text. No DTDs, no namespaces beyond
 * keeping the prefix in the name. It runs in the browser, a worker and
 * Node alike, which `DOMParser` doesn't.
 */
export type XmlNode = { name: string; attrs: Record<string, string>; children: XmlNode[]; text: string }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

export function decodeEntities(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const value = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return Number.isFinite(value) && value > 0 && value < 0x110000 ? String.fromCodePoint(value) : ''
    }

    return ENTITIES[code.toLowerCase()] ?? whole
  })
}

const ATTRIBUTE = /([^\s=/>]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g

/** The document's root element, or null when there is none. */
export function parseXml(source: string): XmlNode | null {
  const root: XmlNode = { name: '#document', attrs: {}, children: [], text: '' }
  const stack: XmlNode[] = [root]
  let at = 0

  while (at < source.length) {
    const open = source.indexOf('<', at)
    const top = stack[stack.length - 1]!

    if (open < 0) {
      top.text += decodeEntities(source.slice(at))
      break
    }

    if (open > at) {
      top.text += decodeEntities(source.slice(at, open))
    }

    if (source.startsWith('<!--', open)) {
      const end = source.indexOf('-->', open + 4)
      at = end < 0 ? source.length : end + 3
      continue
    }

    if (source.startsWith('<![CDATA[', open)) {
      const end = source.indexOf(']]>', open + 9)
      top.text += source.slice(open + 9, end < 0 ? source.length : end)
      at = end < 0 ? source.length : end + 3
      continue
    }

    if (source[open + 1] === '?' || source[open + 1] === '!') {
      // A declaration or DOCTYPE (with any internal subset in brackets).
      let depth = 0
      let i = open + 2

      for (; i < source.length; i += 1) {
        if (source[i] === '[') depth += 1
        else if (source[i] === ']') depth -= 1
        else if (source[i] === '>' && depth <= 0) break
      }

      at = i + 1
      continue
    }

    // Find the tag's end outside quotes.
    let end = open + 1
    let quote: string | null = null

    for (; end < source.length; end += 1) {
      const char = source[end]!

      if (quote) {
        if (char === quote) quote = null
      } else if (char === '"' || char === "'") {
        quote = char
      } else if (char === '>') {
        break
      }
    }

    const body = source.slice(open + 1, end)
    at = end + 1

    if (body.startsWith('/')) {
      const name = body.slice(1).trim()
      // Close up to the matching element; a stray close tag is ignored.
      const index = stack.map((node) => node.name).lastIndexOf(name)

      if (index > 0) {
        stack.length = index
      }

      continue
    }

    const selfClosing = body.endsWith('/')
    const inner = selfClosing ? body.slice(0, -1) : body
    const nameMatch = /^[^\s/>]+/.exec(inner)

    if (!nameMatch) {
      continue
    }

    const node: XmlNode = { name: nameMatch[0], attrs: {}, children: [], text: '' }

    for (const match of inner.slice(nameMatch[0].length).matchAll(ATTRIBUTE)) {
      node.attrs[match[1]!] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '')
    }

    top.children.push(node)

    if (!selfClosing) {
      stack.push(node)
    }
  }

  return root.children.find((node) => node.name !== '#text') ?? null
}

/** All text inside a node, children included, in order. */
export function textOf(node: XmlNode): string {
  return (node.text + node.children.map(textOf).join(' ')).replace(/\s+/g, ' ').trim()
}

/** The name without its namespace prefix (`svg:path` is `path`). */
export function localName(node: XmlNode) {
  const colon = node.name.indexOf(':')
  return colon < 0 ? node.name : node.name.slice(colon + 1)
}
