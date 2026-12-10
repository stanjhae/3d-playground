import { describe, expect, it } from 'vitest'

import type { DesignDocument } from './design-document'
import { publishNameSuggestion, publishTitleLead, suggestedPublishTags, type PublishFacts } from './publish-suggestions'

const text = (content: string, visible = true) =>
  ({ id: content, kind: 'text', content, visible }) as unknown as DesignDocument['layers'][number]

const facts = (over: Partial<PublishFacts> = {}): PublishFacts => ({
  garmentId: 'tee',
  fabricId: null,
  bodyColor: null,
  layers: [],
  ...over,
})

describe('publishTitleLead', () => {
  it('names the chosen cloth and colour, not a fixed fabric', () => {
    expect(publishTitleLead({ facts: facts({ fabricId: 'linen', bodyColor: '#F4EAD4' }) })).toBe('Ivory Linen')
    expect(publishTitleLead({ facts: facts({ fabricId: 'denim' }) })).toBe('Denim')
  })

  it('falls back to the garment with no cloth chosen', () => {
    expect(publishTitleLead({ facts: facts() })).toBe('Tee')
    expect(publishTitleLead({ facts: facts({ bodyColor: '#1f2a44' }) })).toBe('Navy Tee')
    expect(publishTitleLead({ facts: facts({ bodyColor: '#123456' }) })).toBe('Tee')
  })
})

describe('publishNameSuggestion', () => {
  it('names the design from its own words first (beta audit, 10 Dec)', () => {
    expect(publishNameSuggestion({ facts: facts({ layers: [text('QUEEN')] }) })).toBe('Queen tee')
    // Whatever the colour: the words are what people remember.
    expect(publishNameSuggestion({ facts: facts({ bodyColor: '#1f2a44', layers: [text('hello, lagos!')] }) })).toBe('Hello Lagos tee')
    expect(publishNameSuggestion({ facts: facts({ garmentId: 'hoodie', layers: [text('Night shift crew 2026')] }) })).toBe(
      'Night Shift Crew hoodie',
    )
  })

  it('skips hidden and empty words, and doesn’t repeat the garment', () => {
    expect(publishNameSuggestion({ facts: facts({ layers: [text('SECRET', false), text(' ! '), text('Bold')] }) })).toBe('Bold tee')
    expect(publishNameSuggestion({ facts: facts({ layers: [text('MY TEE')] }) })).toBe('My Tee')
  })

  it('falls back to the colour and cloth without words', () => {
    expect(publishNameSuggestion({ facts: facts({ fabricId: 'linen', bodyColor: '#F4EAD4' }) })).toBe('Ivory Linen')
    expect(publishNameSuggestion({ facts: facts() })).toBe('Tee')
  })
})

describe('suggestedPublishTags', () => {
  it('suggests the colour, cloth, garment and the design’s own words', () => {
    expect(
      suggestedPublishTags({
        facts: facts({ fabricId: 'silk', bodyColor: '#6b1d2a', layers: [text('Hello, Lagos!'), text('hidden', false)] }),
      }),
    ).toEqual(['oxblood', 'silk', 'tee', 'hello', 'lagos'])
  })

  it('drops short words and duplicates and keeps at most six', () => {
    expect(
      suggestedPublishTags({ facts: facts({ layers: [text('a TEE tee of one two three four five')] }) }),
    ).toEqual(['tee', 'one', 'two', 'three'])
    expect(
      suggestedPublishTags({
        facts: facts({ fabricId: 'wool', bodyColor: '#c4a15a', layers: [text('alpha beta gamma delta')] }),
      }),
    ).toHaveLength(6)
  })
})
