import { Fragment, type ReactNode, useEffect, useMemo, useState } from 'react'

import readingTheNumbers from '../../../docs/testing-kit/reading-the-numbers.md?raw'
import screener from '../../../docs/testing-kit/screener.md?raw'
import sus from '../../../docs/testing-kit/sus.md?raw'
import usabilityScript from '../../../docs/testing-kit/usability-script.md?raw'
import { type Block, type Inline, inlineText, parseMarkdown } from './markdown.ts'
import { PanelTitle, muted, quietButton } from './ui.tsx'

/**
 * The Testing kit: the moderated test, the screener, the SUS questionnaire
 * and how to read the Validation numbers, from docs/testing-kit/*.md. They
 * live in the repo so they're reviewed like code; editing a file and
 * redeploying the admin updates this page. Printable (the admin's header
 * and tabs hide when printing).
 */

export const KIT = [
  { id: 'script', label: 'Usability script', file: 'usability-script.md', source: usabilityScript },
  { id: 'screener', label: 'Screener', file: 'screener.md', source: screener },
  { id: 'sus', label: 'SUS questionnaire', file: 'sus.md', source: sus },
  { id: 'numbers', label: 'Reading the numbers', file: 'reading-the-numbers.md', source: readingTheNumbers },
] as const

export type KitId = (typeof KIT)[number]['id']

const KIT_KEY = 'flv-admin.kit'

/** Opens the kit on one page next time it shows (the Validation view's "how to read these" link). */
export function chooseKitPage(id: KitId) {
  try {
    window.localStorage.setItem(KIT_KEY, id)
  } catch {
    // Without storage the kit opens on its first page.
  }
}

function readKit(): KitId {
  try {
    const saved = window.localStorage.getItem(KIT_KEY)
    return KIT.some((doc) => doc.id === saved) ? (saved as KitId) : 'script'
  } catch {
    return 'script'
  }
}

function InlineNodes({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {nodes.map((node, index) => {
        switch (node.type) {
          case 'text':
            return <Fragment key={index}>{node.text}</Fragment>
          case 'strong':
            return (
              <strong key={index} className="font-semibold">
                <InlineNodes nodes={node.children} />
              </strong>
            )
          case 'em':
            return (
              <em key={index}>
                <InlineNodes nodes={node.children} />
              </em>
            )
          case 'code':
            return (
              <code key={index} className="rounded bg-neutral-100 px-1 text-[0.9em] dark:bg-neutral-800">
                {node.text}
              </code>
            )
          case 'link':
            return (
              <a key={index} href={node.href} className="underline underline-offset-2" {...(node.href.startsWith('#') ? {} : { target: '_blank', rel: 'noreferrer noopener' })}>
                <InlineNodes nodes={node.children} />
              </a>
            )
        }
      })}
    </>
  )
}

const HEADING_CLASS = {
  1: 'text-2xl font-semibold',
  2: 'mt-8 border-b border-neutral-200 pb-1 text-xl font-semibold dark:border-neutral-800',
  3: 'mt-6 text-lg font-semibold',
  4: 'mt-4 font-semibold',
} as const

function BlockView({ block }: { block: Block }): ReactNode {
  switch (block.type) {
    case 'heading': {
      const Tag = `h${block.level + 1}` as 'h2' | 'h3' | 'h4' | 'h5'
      return (
        <Tag id={block.id} className={`scroll-mt-4 ${HEADING_CLASS[block.level]}`}>
          <InlineNodes nodes={block.content} />
        </Tag>
      )
    }
    case 'paragraph':
      return (
        <p className="leading-relaxed">
          <InlineNodes nodes={block.content} />
        </p>
      )
    case 'quote':
      return (
        <blockquote className="border-l-4 border-neutral-300 bg-neutral-100 px-4 py-3 leading-relaxed dark:border-neutral-700 dark:bg-neutral-900">
          <InlineNodes nodes={block.content} />
        </blockquote>
      )
    case 'rule':
      return <hr className="border-neutral-200 dark:border-neutral-800" />
    case 'list': {
      const items = block.items.map((item, index) => (
        <li key={index} className={item.checkbox ? 'flex list-none items-start gap-2' : 'leading-relaxed'}>
          {item.checkbox ? <span aria-hidden className="mt-0.5 inline-block size-4 shrink-0 rounded border border-neutral-400" /> : null}
          <span>
            <InlineNodes nodes={item.content} />
          </span>
        </li>
      ))
      const checklist = block.items.every((item) => item.checkbox)
      return block.ordered ? (
        <ol start={block.start} className="list-decimal space-y-1 pl-6">
          {items}
        </ol>
      ) : (
        <ul className={checklist ? 'space-y-1' : 'list-disc space-y-1 pl-6'}>{items}</ul>
      )
    }
    case 'table':
      return (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr>
                {block.header.map((cell, index) => (
                  <th key={index} className="border border-neutral-300 bg-neutral-100 px-2 py-1.5 font-medium dark:border-neutral-700 dark:bg-neutral-900">
                    <InlineNodes nodes={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, index) => (
                    <td key={index} className="border border-neutral-300 px-2 py-1.5 align-top dark:border-neutral-700">
                      <InlineNodes nodes={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
  }
}

export function TestingKitPanel() {
  const [current, setCurrent] = useState<KitId>(readKit)
  const doc = KIT.find((entry) => entry.id === current) ?? KIT[0]
  const blocks = useMemo(() => parseMarkdown(doc.source), [doc.source])
  const sections = blocks.filter((block): block is Extract<Block, { type: 'heading' }> => block.type === 'heading' && block.level === 2)

  useEffect(() => {
    try {
      window.localStorage.setItem(KIT_KEY, current)
    } catch {
      // A private window without storage just starts on the script.
    }
  }, [current])

  return (
    <section>
      <div className="print:hidden">
        <PanelTitle
          aside={
            <button type="button" className={quietButton} onClick={() => window.print()}>
              Print this page
            </button>
          }
        >
          Testing kit
        </PanelTitle>
        <p className={`mb-4 max-w-prose text-sm ${muted}`}>
          Everything for a round of user testing. These pages are files in the repository (<code>docs/testing-kit/</code>): change the words there and redeploy the admin to update them.
        </p>
        <div role="group" aria-label="Kit pages" className="mb-6 flex flex-wrap gap-2">
          {KIT.map((entry) => (
            <button
              key={entry.id}
              type="button"
              aria-pressed={entry.id === current}
              className={`rounded-full border px-3 py-1.5 text-sm ${entry.id === current ? 'border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900' : 'border-neutral-300 hover:border-neutral-900 dark:border-neutral-700 dark:hover:border-neutral-100'}`}
              onClick={() => setCurrent(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-8 lg:grid-cols-[12rem_1fr]">
        {sections.length > 2 ? (
          <nav aria-label="On this page" className="print:hidden lg:sticky lg:top-4 lg:self-start">
            <p className={`mb-2 text-xs font-medium tracking-wide uppercase ${muted}`}>On this page</p>
            <ul className="space-y-1 text-sm">
              {sections.map((section) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="underline-offset-2 hover:underline"
                    onClick={(event) => {
                      // The hash picks the admin tab, so scroll without changing it.
                      event.preventDefault()
                      document.getElementById(section.id)?.scrollIntoView({ block: 'start' })
                    }}
                  >
                    {inlineText(section.content)}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        ) : (
          <div className="hidden lg:block" />
        )}
        <article className="min-w-0 max-w-prose space-y-4" aria-label={doc.label}>
          {blocks.map((block, index) => (
            <BlockView key={index} block={block} />
          ))}
          <p className={`pt-6 text-xs ${muted} print:hidden`}>Source: docs/testing-kit/{doc.file}</p>
        </article>
      </div>
    </section>
  )
}
