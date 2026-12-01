import { describe, expect, it } from 'vitest'

import { type StudioCommand, commandScore, matchCommands } from './studio-commands'

const noop = () => undefined

const COMMANDS: StudioCommand[] = [
  { id: 'undo', label: 'Undo', group: 'Edit', run: noop },
  { id: 'remove', label: 'Remove', group: 'Selected item', keywords: ['delete'], run: noop },
  { id: 'forward', label: 'Bring forward', group: 'Selected item', keywords: ['arrange', 'layer'], run: noop },
  { id: 'text', label: 'Text', group: 'Tools', keywords: ['type', 'word'], run: noop },
  { id: 'zoom-in', label: 'Zoom in', group: 'View', run: noop },
]

describe('matchCommands', () => {
  it('lists every command in group order when nothing is typed', () => {
    expect(matchCommands({ commands: COMMANDS, query: '  ' }).map((command) => command.id)).toEqual([
      'remove',
      'forward',
      'text',
      'undo',
      'zoom-in',
    ])
  })

  it('finds a command by the start of each word', () => {
    expect(matchCommands({ commands: COMMANDS, query: 'bri for' }).map((command) => command.id)).toEqual(['forward'])
  })

  it('finds a command by a keyword', () => {
    expect(matchCommands({ commands: COMMANDS, query: 'delete' }).map((command) => command.id)).toEqual(['remove'])
  })

  it('ranks a name that starts with the search before a keyword match', () => {
    const commands: StudioCommand[] = [
      { id: 'kw', label: 'Graphics', group: 'Tools', keywords: ['type'], run: noop },
      { id: 'name', label: 'Type', group: 'Tools', run: noop },
    ]
    expect(matchCommands({ commands, query: 'ty' }).map((command) => command.id)).toEqual(['name', 'kw'])
  })

  it('finds nothing when one word matches nothing', () => {
    expect(matchCommands({ commands: COMMANDS, query: 'zoom banana' })).toEqual([])
  })

  it('is not fooled by letters inside a word', () => {
    expect(commandScore({ command: COMMANDS[0]!, query: 'ndo' })).toBeNull()
  })
})
