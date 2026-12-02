import { useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { trackAssumption } from '../../lib/assumption-events'
import { useSessionStore } from '../../lib/auth/session-store'
import { useCloudSaveStore } from './CloudSave'
import { AUTH_REQUIRED } from '../../lib/auth/supabase-client'
import { listChallenges } from '../../lib/challenges'
import { cn } from '../../lib/cn'
import {
  captureAngleStills,
  captureFramedStill,
  shouldEnterLook,
} from '../../lib/capture-still'
import {
  documentHasInk,
  sanitizePublishedDocument,
} from '../../lib/design-document'
import { saveDraft } from '../../lib/design-draft'
import type { Design, DesignMethod } from '../../lib/design-schema'
import { angleStripPreset } from '../../lib/paint-layout'
import {
  useEditorStore,
  type AngleCameraPreset,
} from '../../lib/editor-store'
import { isCanonicalGarment } from '../../lib/concept-flags'
import { FLV_COPY } from '../../lib/flv-copy'
import { HOUSE_COPY } from '../../lib/house-copy'
import { decodeDocumentImages } from '../../lib/layer-images'
import { resolveDraftTitle } from '../../lib/look-title'
import { bakePublishedArt } from '../../lib/paint-atlas'
import {
  chromeKickerClass,
  chromeMutedClass,
  chromeTextClass,
} from '../../lib/studio-chrome'
import { trimAngleStillsForLook } from '../../lib/look-payload'
import { publishTitleLead, suggestedPublishTags } from '../../lib/publish-suggestions'
import { RadioGroup } from '../ui/RadioGroup'
import { BlankPublishWarning } from './BlankPublishWarning'

let studioCanvas: HTMLCanvasElement | null = null

/** The live studio canvas, for captures outside this bar (P02 #180). */
export function getStudioCanvas() {
  return studioCanvas
}

const METHOD_OPTIONS: { id: DesignMethod; label: string }[] = [
  { id: 'draw', label: HOUSE_COPY.drawMode },
  { id: 'tech', label: HOUSE_COPY.techMode },
  { id: 'combined', label: HOUSE_COPY.combinedMethod },
]

const ANGLE_STRIP: { id: AngleCameraPreset; label: string }[] = [
  { id: 'front', label: HOUSE_COPY.angleFront },
  { id: 'threeQuarter', label: HOUSE_COPY.angleThreeQuarter },
  { id: 'back', label: HOUSE_COPY.angleBack },
]

type VisibilityOption = 'public' | 'private' | 'unlisted'

const VISIBILITY_OPTIONS: {
  id: VisibilityOption
  label: string
}[] = [
  { id: 'public', label: FLV_COPY.visibilityPublic },
  { id: 'private', label: FLV_COPY.visibilityPrivate },
  { id: 'unlisted', label: FLV_COPY.visibilityUnlisted },
]

export function PublishThumbnailSync() {
  const gl = useThree((state) => state.gl)

  useLayoutEffect(() => {
    studioCanvas = gl.domElement

    return () => {
      if (studioCanvas === gl.domElement) {
        studioCanvas = null
      }
    }
  }, [gl])

  return null
}

export function PublishBar({
  title,
  publishing = false,
  onPublish,
}: {
  title?: string
  publishing?: boolean
  onPublish?: ({
    design,
  }: {
    design: Omit<Design, 'id' | 'votes'>
  }) => void | Promise<void>
}) {
  const storeTitle = useEditorStore((state) => state.title)
  const author = useEditorStore((state) => state.author)
  const fabricId = useEditorStore((state) => state.fabricId)
  const garmentId = useEditorStore((state) => state.garmentId)
  const overrides = useEditorStore((state) => state.overrides)
  const designDocument = useEditorStore((state) => state.document)
  const publishTags = useEditorStore((state) => state.publishTags)
  const setPublishTags = useEditorStore((state) => state.setPublishTags)
  const publishMethod = useEditorStore((state) => state.publishMethod)
  const setPublishMethod = useEditorStore((state) => state.setPublishMethod)
  const challengeId = useEditorStore((state) => state.challengeId)
  const setChallengeId = useEditorStore((state) => state.setChallengeId)
  const avatarId = useEditorStore((state) => state.avatarId)
  const cameraPreset = useEditorStore((state) => state.cameraPreset)
  const setCameraPreset = useEditorStore((state) => state.setCameraPreset)
  const setCapturingAngles = useEditorStore(
    (state) => state.setCapturingAngles,
  )
  const lookSerial = useEditorStore((state) => state.lookSerial)
  const baseFabricId = useEditorStore((state) => state.baseFabricId)
  // The name and tags come from the design (UX review 26 Nov, item 2). A
  // canonical garment's cloth is the document's base fabric.
  const publishFacts = {
    garmentId,
    fabricId: isCanonicalGarment({ garmentId }) ? baseFabricId : fabricId,
    bodyColor: overrides.find((entry) => entry.meshName === 'body')?.color,
    layers: designDocument.layers,
  }
  const titleLead = publishTitleLead({ facts: publishFacts })
  const suggestedTags = [
    ...new Set([...suggestedPublishTags({ facts: publishFacts }), ...publishTags]),
  ]
  const [titleTouched, setTitleTouched] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [savingDraft, setSavingDraft] = useState(false)
  const [draftSaved, setDraftSaved] = useState(false)
  const [inkError, setInkError] = useState<string | null>(null)
  const [tagDraft, setTagDraft] = useState('')
  const [description, setDescription] = useState('')
  const [visibility, setVisibility] = useState<VisibilityOption>('public')
  const submittingRef = useRef(false)
  const busy = publishing || submitting
  // Nothing on the garment: entering it takes a second, deliberate yes (audit).
  const blank = !documentHasInk({ document: designDocument })
  const [blankConfirmed, setBlankConfirmed] = useState(false)
  const blankUnconfirmed = blank && !blankConfirmed
  const challenges = listChallenges()
  const [draftTitle, setDraftTitle] = useState(() =>
    resolveDraftTitle({
      title,
      storeTitle,
      fabricName: titleLead,
      serial: lookSerial,
    }),
  )
  const [anglePreviews, setAnglePreviews] = useState<
    Partial<Record<AngleCameraPreset, string>>
  >({})

  useEffect(() => {
    if (titleTouched) {
      return
    }

    setDraftTitle(
      resolveDraftTitle({
        title,
        storeTitle,
        fabricName: titleLead,
        serial: lookSerial,
      }),
    )
  }, [titleLead, lookSerial, storeTitle, title, titleTouched])

  useEffect(() => {
    let cancelled = false
    const stripPreset = angleStripPreset({ cameraPreset })

    void captureFramedStill({ canvas: studioCanvas }).then((still) => {
      if (cancelled || !still) {
        return
      }

      setAnglePreviews((current) => ({
        ...current,
        [stripPreset]: still,
      }))
    })

    return () => {
      cancelled = true
    }
  }, [cameraPreset, lookSerial])

  return (
    <form
      className="flv-panel flex w-full flex-col gap-3 p-3"
      onSubmit={(event) => {
        event.preventDefault()

        if (busy || submittingRef.current || blankUnconfirmed) {
          return
        }

        if (
          AUTH_REQUIRED &&
          useSessionStore.getState().status !== 'signed-in'
        ) {
          setInkError(HOUSE_COPY.signInToPublish)
          return
        }

        // Local-only work cannot publish (PRD 6.1): wait for the cloud save.
        if (
          useEditorStore.getState().cloud &&
          useCloudSaveStore.getState().state?.status !== 'saved'
        ) {
          setInkError(HOUSE_COPY.saveBeforePublish)
          return
        }

        submittingRef.current = true
        setInkError(null)

        const resolvedTitle =
          draftTitle.trim() ||
          resolveDraftTitle({
            fabricName: titleLead,
            serial: lookSerial,
          })

        setSubmitting(true)

        const ink = documentHasInk({ document: designDocument })

        void decodeDocumentImages({ document: designDocument })
          .then((images) => {
            const artMap = ink
              ? bakePublishedArt({
                  document: designDocument,
                  images,
                })
              : ''

            if (ink && !artMap) {
              setInkError(HOUSE_COPY.inkTooHeavy)
              return
            }

            return captureFramedStill({ canvas: studioCanvas }).then(
              async (thumbnailDataUrl) => {
                if (!shouldEnterLook({ thumbnailDataUrl })) {
                  setInkError(HOUSE_COPY.publishFailed)
                  return
                }

                const angleStills = await captureAngleStills({
                  canvas: studioCanvas,
                  setCameraPreset,
                  setCapturingAngles,
                  restorePreset: cameraPreset,
                })

                if (angleStills.length > 0) {
                  setAnglePreviews({
                    front: angleStills[0],
                    threeQuarter: angleStills[1],
                    back: angleStills[2],
                  })
                }

                const trimmedAngles = trimAngleStillsForLook({
                  angleStills,
                  artMap,
                  hasDocument: Boolean(
                    sanitizePublishedDocument({ document: designDocument }),
                  ),
                })

                return Promise.resolve(
                  onPublish?.({
                    design: {
                      title: resolvedTitle,
                      author: author || 'Guest',
                      thumbnailDataUrl,
                      overrides: [...overrides],
                      garmentId,
                      createdAt: new Date().toISOString(),
                      ...(artMap ? { artMap } : {}),
                      ...(Object.keys(designDocument.structural).length > 0
                        ? { structural: designDocument.structural }
                        : {}),
                      ...(() => {
                        const document = sanitizePublishedDocument({
                          document: designDocument,
                        })
                        return document ? { document } : {}
                      })(),
                      ...(publishTags.length > 0
                        ? { tags: [...publishTags] }
                        : {}),
                      ...(publishMethod ? { method: publishMethod } : {}),
                      ...(challengeId ? { challengeId } : {}),
                      ...(avatarId ? { avatarId } : {}),
                      ...(trimmedAngles.length > 0
                        ? { angleStills: trimmedAngles }
                        : {}),
                      ...(description.trim()
                        ? {
                            description: description
                              .trim()
                              .slice(0, 500),
                          }
                        : {}),
                      ...(visibility !== 'public' ? { visibility } : {}),
                    },
                  }),
                ).then(() => {
                  if (ink) {
                    void trackAssumption({ name: 'published' })
                  }
                })
              },
            )
          })
          .finally(() => {
            submittingRef.current = false
            setSubmitting(false)
          })
      }}
    >
      <div className="flex w-full flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <p className={chromeKickerClass()}>{HOUSE_COPY.angles}</p>
          <p className={chromeMutedClass()}>Design details</p>
        </div>
        <RadioGroup
          className="grid grid-cols-3 gap-2"
          aria-label={HOUSE_COPY.angles}
        >
          {ANGLE_STRIP.map((angle) => {
            const preview = anglePreviews[angle.id]
            const isCurrent = cameraPreset === angle.id

            return (
              <button
                key={angle.id}
                type="button"
                role="radio"
                disabled={busy}
                aria-checked={isCurrent}
                onClick={() => {
                  setCameraPreset({ cameraPreset: angle.id })
                }}
                className={cn(
                  'flex aspect-[4/5] flex-col overflow-hidden rounded-xl border bg-flv-soft',
                  {
                    'border-flv-accent': isCurrent,
                    'border-flv-line': !isCurrent,
                  },
                )}
              >
                {preview ? (
                  <img
                    src={preview}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="flex h-full items-end justify-center bg-flv-line/30 p-2">
                    <span
                      className={cn(chromeTextClass(), {
                        'text-flv-accent': isCurrent,
                        'text-flv-muted': !isCurrent,
                      })}
                    >
                      {angle.label}
                    </span>
                  </span>
                )}
              </button>
            )
          })}
        </RadioGroup>
      </div>
      <label className="flex min-w-0 flex-col gap-2">
        <span className={chromeKickerClass()}>{HOUSE_COPY.lookTitle}</span>
        <input
          value={draftTitle}
          disabled={busy}
          onChange={(event) => {
            setTitleTouched(true)
            setDraftTitle(event.target.value)
          }}
          className="min-h-11 rounded-xl border border-flv-line bg-flv-paper px-3 py-2 font-body text-sm text-flv-ink disabled:opacity-50"
        />
        <span className={chromeMutedClass()}>{draftTitle.length}/100</span>
      </label>
      <label className="flex min-w-0 flex-col gap-2">
        <span className={chromeKickerClass()}>
          {FLV_COPY.publishDescription}
        </span>
        <textarea
          value={description}
          disabled={busy}
          rows={3}
          onChange={(event) => {
            setDescription(event.target.value)
          }}
          className="min-h-20 rounded-xl border border-flv-line bg-flv-paper px-3 py-2 font-body text-sm text-flv-ink disabled:opacity-50"
        />
      </label>
      <div className="flex w-full flex-col gap-2">
        <p className={chromeKickerClass()}>{HOUSE_COPY.tags}</p>
        <div className="flex flex-wrap gap-2">
          {suggestedTags.map((tag) => {
            const active = publishTags.includes(tag)

            return (
              <button
                key={tag}
                type="button"
                disabled={busy}
                aria-pressed={active}
                onClick={() => {
                  setPublishTags({
                    tags: active
                      ? publishTags.filter((entry) => entry !== tag)
                      : [...publishTags, tag],
                  })
                }}
                className={cn(
                  'min-h-9 rounded-full border px-3',
                  chromeTextClass(),
                  {
                    'border-flv-accent text-flv-accent': active,
                    'border-flv-line text-flv-muted hover:text-flv-accent':
                      !active,
                  },
                )}
              >
                {tag}
              </button>
            )
          })}
        </div>
        <div className="flex gap-2">
          <input
            value={tagDraft}
            disabled={busy}
            placeholder={HOUSE_COPY.tags}
            onChange={(event) => {
              setTagDraft(event.target.value)
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') {
                return
              }

              event.preventDefault()
              const next = tagDraft.trim()

              if (!next) {
                return
              }

              setPublishTags({ tags: [...publishTags, next] })
              setTagDraft('')
            }}
            className="min-h-11 flex-1 rounded-xl border border-flv-line bg-flv-paper px-3 py-2 font-body text-sm text-flv-ink disabled:opacity-50"
          />
        </div>
      </div>
      <div className="flex w-full flex-col gap-2">
        <p className={chromeKickerClass()}>{HOUSE_COPY.method}</p>
        <RadioGroup
          className="flex flex-wrap gap-2"
          aria-label={HOUSE_COPY.method}
        >
          {METHOD_OPTIONS.map((method) => (
            <button
              key={method.id}
              type="button"
              role="radio"
              disabled={busy}
              aria-checked={publishMethod === method.id}
              onClick={() => {
                setPublishMethod({ method: method.id })
              }}
              className={cn(
                'min-h-9 rounded-xl border px-3',
                chromeTextClass(),
                {
                  'border-flv-accent text-flv-accent':
                    publishMethod === method.id,
                  'border-flv-line text-flv-muted hover:text-flv-accent':
                    publishMethod !== method.id,
                },
              )}
            >
              {method.label}
            </button>
          ))}
        </RadioGroup>
      </div>
      <div className="flex w-full flex-col gap-2">
        <p className={chromeKickerClass()}>Visibility</p>
        <RadioGroup
          className="flex flex-wrap gap-2"
          aria-label="Visibility"
        >
          {VISIBILITY_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              role="radio"
              disabled={busy}
              aria-checked={visibility === option.id}
              onClick={() => {
                setVisibility(option.id)
              }}
              className={cn(
                'min-h-9 rounded-full border px-3',
                chromeTextClass(),
                {
                  'border-flv-accent text-flv-accent':
                    visibility === option.id,
                  'border-flv-line text-flv-muted hover:text-flv-accent':
                    visibility !== option.id,
                },
              )}
            >
              {option.label}
            </button>
          ))}
        </RadioGroup>
      </div>
      <div className="flex w-full flex-col gap-2">
        <p className={chromeKickerClass()}>{HOUSE_COPY.challenge}</p>
        <RadioGroup
          className="flex flex-wrap gap-2"
          aria-label={HOUSE_COPY.challenge}
        >
          <button
            type="button"
            role="radio"
            disabled={busy}
            aria-checked={!challengeId}
            onClick={() => {
              setChallengeId({ challengeId: null })
            }}
            className={cn(
              'min-h-9 rounded-full border px-3',
              chromeTextClass(),
              {
                'border-flv-accent text-flv-accent': !challengeId,
                'border-flv-line text-flv-muted hover:text-flv-accent':
                  Boolean(challengeId),
              },
            )}
          >
            {HOUSE_COPY.allChallenges}
          </button>
          {challenges.map((challenge) => (
            <button
              key={challenge.id}
              type="button"
              role="radio"
              disabled={busy}
              aria-checked={challengeId === challenge.id}
              onClick={() => {
                setChallengeId({ challengeId: challenge.id })
              }}
              className={cn(
                'min-h-9 rounded-full border px-3',
                chromeTextClass(),
                {
                  'border-flv-accent text-flv-accent':
                    challengeId === challenge.id,
                  'border-flv-line text-flv-muted hover:text-flv-accent':
                    challengeId !== challenge.id,
                },
              )}
            >
              {challenge.title}
            </button>
          ))}
        </RadioGroup>
      </div>
      {inkError ? (
        <p className="w-full font-body text-sm text-flv-muted">{inkError}</p>
      ) : null}
      {blank ? (
        <BlankPublishWarning
          confirmed={blankConfirmed}
          disabled={busy}
          onConfirmedChange={({ confirmed }) => setBlankConfirmed(confirmed)}
        />
      ) : null}
      <div className="flex w-full flex-col gap-2 sm:flex-row">
        <button
          type="button"
          disabled={busy || savingDraft}
          onClick={() => {
            setSavingDraft(true)
            setDraftSaved(false)
            void saveDraft({
              garmentId,
              document: designDocument,
            }).then((payload) => {
              setSavingDraft(false)
              setDraftSaved(Boolean(payload))
            })
          }}
          className={cn(
            'min-h-12 w-full shrink-0 border border-flv-line px-4 py-2 text-flv-muted hover:text-flv-accent disabled:opacity-50 sm:w-auto sm:px-5',
            chromeTextClass(),
          )}
        >
          {savingDraft ? 'Saving…' : FLV_COPY.saveDraft}
        </button>
        <button
          type="submit"
          disabled={busy || blankUnconfirmed}
          className="flv-cta inline-flex items-center justify-center gap-2 min-h-12 w-full shrink-0 px-4 py-2 font-body text-sm font-medium disabled:opacity-50 sm:flex-1 sm:px-5"
        >
          {busy ? HOUSE_COPY.entering : `${HOUSE_COPY.enter} →`}
        </button>
      </div>
      {draftSaved ? (
        <p className={chromeMutedClass()}>Draft saved on this device.</p>
      ) : null}
    </form>
  )
}
