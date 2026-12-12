import { describe, expect, test } from 'vitest'

import { AUDIENCE_COPY, FIRST_PUBLISH_AUDIENCE, initialAudience, otherAudience } from './publish-audience'

describe('publish audience', () => {
  test('a first publish, or one after unpublishing, starts on the one default', () => {
    expect(initialAudience({ status: null })).toBe(FIRST_PUBLISH_AUDIENCE)
    expect(initialAudience({ status: 'revoked' })).toBe(FIRST_PUBLISH_AUDIENCE)
  })

  // The default is a decision for the founder to confirm (docs/decisions.md, 9 Dec): both work.
  test.each(['link', 'public'] as const)('with the default flipped to %s, a first publish starts there', (firstPublish) => {
    expect(initialAudience({ status: null, firstPublish })).toBe(firstPublish)
    expect(initialAudience({ status: 'revoked', firstPublish })).toBe(firstPublish)
    // A republish keeps who can find it now, whatever the default.
    expect(initialAudience({ status: 'published', firstPublish })).toBe('public')
    expect(initialAudience({ status: 'unlisted', firstPublish })).toBe('link')
  })

  test('the live switch offers the other audience', () => {
    expect(otherAudience({ audience: 'link' })).toBe('public')
    expect(otherAudience({ audience: 'public' })).toBe('link')
  })

  test('the review says what each choice means for votes (beta audit, 10 Dec)', () => {
    expect(AUDIENCE_COPY.legend).toBe('Who can vote on it')
    expect(`${AUDIENCE_COPY.link.label} — ${AUDIENCE_COPY.link.labelDetail}`).toBe(
      'Just people I send it to — they can look, but can’t vote or comment',
    )
    expect(`${AUDIENCE_COPY.public.label} — ${AUDIENCE_COPY.public.labelDetail}`).toBe(
      'Everyone — it goes into Vote and Ranking, and people can vote and comment',
    )
    expect(AUDIENCE_COPY.link.live).toBe('Only people with the link can see it. It’s not in Vote, so it can’t get votes.')
  })

  // A published design seemed to vanish (client clip 15, 11 Dec): "It’s live!" says where it is and when it joins Ranking.
  test('the live line says where a design appears and when it joins Ranking', () => {
    expect(AUDIENCE_COPY.public.live).toMatch(/^It’s in Vote now/)
    expect(AUDIENCE_COPY.public.live).toMatch(/Yours/)
    expect(AUDIENCE_COPY.public.live).toMatch(/joins Ranking with its first counted vote/)
    expect(AUDIENCE_COPY.link.whereYours).toMatch(/Yours/)
    expect(AUDIENCE_COPY.public.switchTo).toBe('Put it in Vote')
  })
})
