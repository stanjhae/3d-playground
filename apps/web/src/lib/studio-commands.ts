/**
 * The command palette's list (⌘K, 1 Dec): every studio action by name, so
 * nobody has to know where a button lives or what its key is. This file is
 * the pure part (the shape of a command and how a search finds one);
 * `CommandPalette.tsx` builds the list from what the studio can do now.
 */

export type CommandGroup = 'Selected item' | 'Tools' | 'Edit' | 'View' | 'Design'

/** The order groups are listed in when nothing is typed. */
export const COMMAND_GROUPS: readonly CommandGroup[] = ['Selected item', 'Tools', 'Edit', 'View', 'Design']

export type StudioCommand = {
  id: string
  label: string
  group: CommandGroup
  /** Other words someone might search for ("delete" for Remove). */
  keywords?: readonly string[]
  /** The key that does the same, as a tooltip shows it. */
  shortcut?: string
  /** Keeps the palette open in another mode instead of running: 'rename' asks for the design's new name. */
  opens?: 'rename'
  run: () => void
}

function words(text: string) {
  return text.toLowerCase().split(/\s+/).filter(Boolean)
}

/**
 * How well a command answers a search, or null when it doesn't. Every word
 * typed must start a word of the name or a keyword ("bri for" finds Bring
 * forward); a name that starts with the search ranks first.
 */
export function commandScore({ command, query }: { command: StudioCommand; query: string }) {
  const typed = words(query)

  if (typed.length === 0) {
    return 0
  }

  const label = command.label.toLowerCase()
  const haystack = [...words(command.label), ...(command.keywords ?? []).flatMap(words), ...words(command.group)]

  for (const word of typed) {
    if (!haystack.some((candidate) => candidate.startsWith(word))) {
      return null
    }
  }

  if (label.startsWith(query.trim().toLowerCase())) {
    return 3
  }

  return typed.every((word) => words(command.label).some((candidate) => candidate.startsWith(word))) ? 2 : 1
}

/**
 * The commands a search finds, best first; with nothing typed, all of them
 * in group order. Ties keep the order they were given in.
 */
export function matchCommands({ commands, query }: { commands: readonly StudioCommand[]; query: string }) {
  if (!query.trim()) {
    return COMMAND_GROUPS.flatMap((group) => commands.filter((command) => command.group === group))
  }

  return commands
    .map((command, index) => ({ command, index, score: commandScore({ command, query }) }))
    .filter((entry): entry is { command: StudioCommand; index: number; score: number } => entry.score !== null)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.command)
}
