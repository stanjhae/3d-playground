import { Check, ExternalLink, Globe, Link2, Lock, Share2 } from 'lucide-react'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'

import { buttonClass } from '../ui/Button'
import { isUntitled } from '../../lib/my-studio-list'
import { useAvatarDisplay } from '../../lib/avatar-display'
import { atlasStamp, useAtlasBuild, waitForCurrentAtlas } from '../../lib/atlas-status'
import { hashCanonicalDocument } from '../../lib/canonical-hash'
import { PUBLISHED_STILL_PRESETS, captureAngleStills } from '../../lib/capture-still'
import { DrapeNotReady } from '../../lib/pattern-drape-status'
import { cn } from '../../lib/cn'
import { garmentOfTemplate } from '../../lib/template-manifest'
import { useCopyStatus } from '../../lib/copy-text'
import { getCanonicalDocument, useEditorStore } from '../../lib/editor-store'
import { getGarment, publishedViewsPhrase } from '../../lib/garments'
import { publishNameSuggestion } from '../../lib/publish-suggestions'
import { countUnavailableImages } from '../../lib/layer-images'
import {
  getProfile,
  publishDesign,
  updateDesign,
  unpublishDesign,
  uploadRenders,
} from '../../lib/flp-api/client'
import { failureSentence } from '../../lib/flp-api/plain-messages'
import { reportCaught } from '../../lib/error-reporter'
import type { OwnerPublication, PublicRenderKind, UploadRenderKind } from '../../lib/flp-api/publication'
import { audienceOfStatus, isLivePublication, isPublicationLicence } from '../../lib/flp-api/contract'
import { AUDIENCE_COPY, otherAudience } from '../../lib/publish-audience'
import { LICENCE_COPY, licenceDeed } from '../../lib/licence-credit'
import { NO_CHOICES, type ReviewChoices, reviewState, withAudience } from '../../lib/publish-review'
import { colourwaySwatches } from '../../lib/colourways'
import { type PicturePlan, publishedPicturePlan } from '../../lib/published-pictures'
import { STILL_RENDERER_VERSION } from '../../lib/still-version'
import { isTryOn } from '../../lib/try-on'
import { publishBlockedReason, useWebglStore } from '../scene/webgl-status'
import { useCloudSaveStore } from './CloudSave'
import { BrandGlyph } from '../share/BrandGlyph'
import { canShareNatively, shareCardUrl, shareNatively, shareTargets } from '../../lib/share-links'
import { PUBLISH_SUCCESS_COPY, livePreviewSrc } from '../../lib/publish-success'
import { getStudioCanvas } from './PublishBar'
import { BlankPublishWarning } from './BlankPublishWarning'
import { documentHasInk } from '../../lib/design-document'
import { UploadPrintNote } from './UploadPrintNote'
import { REMIX_COPY } from '../../lib/remix-copy'
import { track, trackAssumption } from '../../lib/assumption-events'
import { loadPublicationStatus, publicationStatusFor, usePublicationStatus } from '../../lib/publication-status'
import { ToolIntro } from './StudioGuide'
import { panelTitleClass } from '../../lib/studio-chrome'

/**
 * Publish an owned cloud design (P03 #181). Only the exact saved version
 * can be published: the panel needs "Saved", captures that
 * version's five views (front, three-quarter, back and both sleeves, or
 * both sides without sleeves), uploads them, then moves the public pointer.
 * A design with a figure or colourways adds pictures of those too
 * (`published-pictures.ts`), so the share page shows it as it was designed.
 *
 * Refresh pictures: when the live version is the saved one and its pictures
 * were drawn by an older studio (`still-version.ts`), the owner can re-draw
 * them. It is the same capture and upload as publishing, of the same
 * version, without moving the public pointer: the link, votes and published
 * date stay, and the server swaps only pictures from an older studio.
 */

/** One kind per `PUBLISHED_STILL_PRESETS` entry, in the same order. */
const KIND_BY_ANGLE: PublicRenderKind[] = ['view_front', 'view_three_quarter', 'view_back', 'view_left', 'view_right']

/** Settles the scene after the figure or colourway changes: the artwork is redrawn first. */
function waitForShownArtwork() {
  return waitForCurrentAtlas({
    current: () => {
      const { document, revision } = useEditorStore.getState()
      return { document, revision }
    },
  })
}

/**
 * The figure and colourway pictures in `plan`, after the five views. Each is
 * optional: one that can't be captured is left out, and the share page
 * falls back to the pictures it has. Leaves the figure shown when the plan
 * has it, as the colourway pictures are of the lead picture and its back.
 * Throws `DrapeNotReady` for a Pattern design not yet draped on its figure:
 * nothing is published rather than a look half draped or left out unsaid.
 */
async function captureExtraPictures({
  plan,
  onView,
}: {
  plan: PicturePlan
  onView: ({ index }: { index: number }) => void
}) {
  const editor = useEditorStore.getState()
  const pictures: Array<{ kind: UploadRenderKind; data: string }> = []
  const capture = async ({ presets, offset }: { presets: Array<'front' | 'back'>; offset: number }) => {
    const { cameraPreset } = useEditorStore.getState()
    return captureAngleStills({
      canvas: getStudioCanvas(),
      setCameraPreset: editor.setCameraPreset,
      setCapturingAngles: editor.setCapturingAngles,
      restorePreset: cameraPreset,
      presets,
      onView: ({ index }) => onView({ index: offset + index }),
    })
  }
  let offset = 0

  if (plan.look) {
    editor.setAvatarHidden({ hidden: false })
    await waitForShownArtwork()
    const look = await capture({ presets: ['front', 'back'], offset })
    offset += 2

    if (look.length === 2) {
      pictures.push({ kind: 'look_front', data: look[0]! }, { kind: 'look_back', data: look[1]! })
    } else {
      // Without the figure's front, the colourways are pictured as the garment's front is.
      editor.setAvatarHidden({ hidden: true })
    }
  }

  for (const colourway of plan.colourways) {
    editor.showColourway({ colourwayId: colourway.id })
    await waitForShownArtwork()
    // Front and back, so the share page's back tile follows the swatch as its lead does.
    // A failed still is left out of the list, so only a whole pair says which is which.
    const pair = await capture({ presets: ['front', 'back'], offset })
    offset += 2

    if (pair.length === 2) {
      pictures.push({ kind: colourway.kind, data: pair[0]! }, { kind: colourway.backKind, data: pair[1]! })
    }
  }

  editor.showColourway({ colourwayId: null })
  return pictures
}

/** The longest a publish waits for its link preview before saying it's done. */
const SHARE_CARD_WAIT_MS = 8000

function withTimeout<T>({ ms, work }: { ms: number; work: Promise<T> }) {
  return Promise.race([work, new Promise<false>((resolve) => setTimeout(() => resolve(false), ms))])
}

const primaryClass = buttonClass({ wide: true })
const secondaryClass = buttonClass({ variant: 'secondary' })
const secondaryWideClass = buttonClass({ variant: 'secondary', wide: true })
const quietClass = buttonClass({ variant: 'quiet' })
// Managing a live design (Unpublish, link-only) sits under its sharing, smaller.
const smallQuietClass = cn(quietClass, 'px-3 text-xs')


export function shareUrl({ slug }: { slug: string }) {
  return `${window.location.origin}/s/${slug}`
}

export function CloudPublish() {
  const navigate = useNavigate()
  const cloud = useEditorStore((state) => state.cloud)
  const garmentId = useEditorStore((state) => state.garmentId)
  // What the review says the publication adds (published looks).
  const wearsFigureNow = useEditorStore((state) => isTryOn({ ...state, avatarHidden: false }))
  const colourwayCount = useEditorStore((state) => state.colourways?.length ?? 0)
  const saveStatus = useCloudSaveStore((state) => state.state?.status ?? null)
  const webglStatus = useWebglStore((state) => state.status)
  const designId = cloud?.designId ?? null
  // Unknown until the server answers: never "Private" or a Publish button
  // for a design that may already be published (third outside test pass).
  const publicationStatus = publicationStatusFor({
    current: usePublicationStatus((state) => state.current),
    designId,
  })
  const publication: OwnerPublication | null =
    publicationStatus.status === 'known' ? publicationStatus.publication : null
  const statusKnown = publicationStatus.status === 'known'
  const [reviewing, setReviewing] = useState(false)
  const reviewRef = useRef<HTMLDivElement | null>(null)
  const openRef = useRef<HTMLButtonElement | null>(null)
  const reviewToggled = useRef(false)

  // The review replaces the button that opened it: move focus with it, and
  // back on Cancel, so keyboard users are not dropped on the page (#163).
  useEffect(() => {
    if (!reviewToggled.current) {
      return
    }

    reviewToggled.current = false
    ;(reviewing ? reviewRef.current : openRef.current)?.focus()
  }, [reviewing])
  const [displayName, setDisplayName] = useState('')
  // The review's audience, licence and remix picks (`publish-review.ts`), kept
  // per design: opening another design starts from that one's publication.
  const [picked, setPicked] = useState<{ designId: string | null; choices: ReviewChoices }>({ designId: null, choices: NO_CHOICES })
  const choices = picked.designId === designId ? picked.choices : NO_CHOICES
  const setChoices = (next: ReviewChoices) => setPicked({ designId, choices: next })
  // A remix can't be shared more freely than its source (null: not a remix).
  const licenceCap = useEditorStore((state) =>
    state.cloud?.remix ? (state.cloud.remix.licenceCap ?? 'all_rights_reserved') : null,
  )
  // An untitled design is named in the review; blank keeps the starting name.
  const [designName, setDesignName] = useState('')
  // What a blank name publishes as: the design's own words ("Queen tee",
  // beta audit 10 Dec), else the colour and cloth ("Oxblood Linen"), as the
  // guest publish suggests (UX review 26 Nov, item 2), rather than
  // "Untitled tee". Only the garment's own name adds nothing, so that keeps the title.
  const suggestedName = useEditorStore((state) => {
    const lead = publishNameSuggestion({
      facts: {
        garmentId: state.garmentId,
        fabricId: state.baseFabricId,
        bodyColor: state.overrides.find((entry) => entry.meshName === 'body')?.color,
        layers: state.document.layers,
      },
    })
    return lead === getGarment({ garmentId: state.garmentId }).label ? null : lead
  })
  const [busy, setBusy] = useState<'publishing' | 'refreshing' | 'unpublishing' | 'switching' | null>(null)
  // Publishing and refreshing both render and upload, and say each step.
  const rendering = busy === 'publishing' || busy === 'refreshing'
  // What publishing is doing now: it takes several seconds (five views are
  // rendered and uploaded), so each phase is said, not just "Publishing…".
  const [progress, setProgress] = useState<string | null>(null)
  const liveRef = useRef<HTMLDivElement | null>(null)
  const [focusLive, setFocusLive] = useState(false)
  const [confirmUnpublish, setConfirmUnpublish] = useState(false)
  // Nothing on the garment: publishing takes a second, deliberate yes (audit).
  const blank = useEditorStore((state) => !documentHasInk({ document: state.document }))
  const [blankConfirmed, setBlankConfirmed] = useState(false)
  const blankUnconfirmed = blank && !blankConfirmed
  // Putting a live link-only design into Vote asks the same of a blank one.
  const [confirmBlankSwitch, setConfirmBlankSwitch] = useState(false)
  // The device's own share sheet, where it has one; known only after mount.
  const [nativeShare, setNativeShare] = useState(false)
  useEffect(() => {
    setNativeShare(canShareNatively())
  }, [])
  const [previewFailed, setPreviewFailed] = useState<string | null>(null)
  // Share fell back to copying: its own label says "Link copied" while that shows.
  const [sharedByCopy, setSharedByCopy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  // Good news goes through the same status line, without the warning colour.
  const [notice, setNotice] = useState<string | null>(null)
  const { status: copyStatus, copy } = useCopyStatus()
  const headSeq = cloud?.headSeq ?? null
  const saved = saveStatus === 'saved'
  // Renders come from the 3D canvas, so no publish while it is down (#168).
  const renderBlocked = publishBlockedReason({ status: webglStatus })

  const refreshStatus = useCallback(
    async ({ force }: { force: boolean }) => {
      if (designId) {
        await loadPublicationStatus({ designId, force })
      }
    },
    [designId],
  )

  // Usually already read (or reading) since the design opened.
  useEffect(() => {
    void refreshStatus({ force: false })
  }, [refreshStatus])

  // The name this design was last published under, else the account's
  // public name (A06 #150).
  const publishedName = publication?.displayName ?? null
  useEffect(() => {
    if (!statusKnown) {
      return
    }

    if (publishedName) {
      setDisplayName((current) => current || publishedName)
      return
    }

    let cancelled = false
    void getProfile().then((profile) => {
      const fallback = profile.ok ? profile.data.displayName : null

      if (!cancelled && fallback) {
        setDisplayName((current) => current || fallback)
      }
    })

    return () => {
      cancelled = true
    }
  }, [publishedName, statusKnown])

  const liveNow = isLivePublication({ status: publication?.status })
  const liveAudience = publication && liveNow ? audienceOfStatus({ status: publication.status }) : null
  // Link-only grants nothing; a public one keeps its licence until another is picked,
  // within a remix's cap; a CC licence implies remixing.
  const { audience, licence, licenceIncludesRemix, allowRemix, licenceOptions, capped } = reviewState({
    choices,
    publication,
    licenceCap,
  })
  const licenceDeedUrl = licenceDeed({ licence })

  // Just published: focus moves to the published state (link, Copy link, View
  // page, Unpublish) once the server's answer has drawn it.
  useEffect(() => {
    if (focusLive && liveNow) {
      setFocusLive(false)
      liveRef.current?.focus()
    }
  }, [focusLive, liveNow])

  if (!cloud || !designId || !headSeq) {
    return null
  }

  const live = liveNow
  const untitled = isUntitled({ title: cloud.title })
  const extrasPhrase = [
    wearsFigureNow ? 'your design on its figure' : null,
    colourwayCount > 1 ? `each of its ${colourwayCount} colourways` : null,
  ]
    .filter(Boolean)
    .join(' and ')

  /**
   * Publish the saved version, or with `refresh`, re-draw the pictures of
   * the live version (which must be the saved one) and stop before the
   * public pointer moves.
   */
  async function publish({ refresh = false }: { refresh?: boolean } = {}) {
    if (!designId || !headSeq || !saved || !statusKnown || (!refresh && blankUnconfirmed)) {
      return
    }

    // Only the version the studio shows can be re-drawn.
    if (refresh && !(live && publication?.seq === headSeq)) {
      return
    }

    if (renderBlocked) {
      setMessage(renderBlocked)
      return
    }

    // The words the live link preview shows, for re-making it after a refresh.
    const liveTitle = publication?.title ?? null
    const liveName = publication?.displayName ?? null
    const mode = refresh ? 'refreshing' : 'publishing'
    const tryAgain = refresh ? 'refresh the pictures again' : 'publish again'
    setBusy(mode)
    setProgress('Checking the artwork…')
    setMessage(null)
    setNotice(null)
    const wasLive = live
    // The five views are of the first colourway, the design as drawn; the
    // others get a picture each after them, and are shown live in 3D too.
    const wasShown = useEditorStore.getState().colourwayShown
    useEditorStore.getState().showColourway({ colourwayId: null })
    const editor = useEditorStore.getState()

    // The five views show the garment alone; a design with a figure adds it
    // wearing the garment after them. This comes first so the wait for the
    // atlas below covers the garment remounting; it comes back afterwards.
    const wasHidden = editor.avatarHidden
    editor.setAvatarHidden({ hidden: true })
    // The published look shows the figure, whatever the studio is viewing (Ghost).
    const wasDisplay = useAvatarDisplay.getState().display
    useAvatarDisplay.getState().setDisplay('figure')
    const plan = publishedPicturePlan({
      wearsFigure: isTryOn({ ...useEditorStore.getState(), avatarHidden: false }),
      colourwayIds: (getCanonicalDocument().colourways ?? []).map((entry) => entry.id),
    })
    const pictureCount = KIND_BY_ANGLE.length + (plan.look ? 2 : 0) + plan.colourways.length * 2

    try {
      if (await countUnavailableImages({ document: editor.document })) {
        setBusy(null)
        setMessage('An image on this design hasn’t loaded, so it would publish as a placeholder. Reload the page, or remove the image, and try again.')
        return
      }

      // Never photograph a garment still missing a word or image (R01 #164).
      const atlas = await waitForCurrentAtlas({
        current: () => {
          const { document, revision } = useEditorStore.getState()
          return { document, revision, canonical: getCanonicalDocument() }
        },
      })
      const build = useAtlasBuild.getState().build
      // The drawing must be of exactly the saved content, not merely the same revision.
      const drawnCurrent =
        atlas !== 'loading' &&
        build !== null &&
        (await atlasStamp({ build })).contentHash ===
          (await hashCanonicalDocument({ document: getCanonicalDocument() }))

      // A word in a stand-in font still publishes, as the preview shows it.
      if (!drawnCurrent || atlas === 'error') {
        setBusy(null)
        setMessage(
          !drawnCurrent
            ? `Artwork on this design is still loading. Wait a moment, then ${tryAgain}.`
            : `Some artwork on this design could not load, so it wouldn’t ${refresh ? 'draw' : 'publish'} correctly. Reload the page, then ${tryAgain}.`,
        )
        return
      }

      // A Pattern garment publishes only once its drape is made and
      // stored: the public views must match it (the server checks).
      if (editor.document.pattern) {
        const { drapeAndStore } = await import('../../lib/pattern/store-current-drape')
        const drape = await drapeAndStore({ pattern: getCanonicalDocument().pattern! })

        if (drape !== 'stored') {
          setBusy(null)
          setMessage(
            drape === 'timeout'
              ? `The garment is still draping. Wait a moment, then ${tryAgain}.`
              : `The draped garment couldn’t be made or saved. Check your connection, undo the last change if it persists, then ${tryAgain}.`,
          )
          return
        }
      }

      const stills = await captureAngleStills({
        canvas: getStudioCanvas(),
        setCameraPreset: editor.setCameraPreset,
        setCapturingAngles: editor.setCapturingAngles,
        restorePreset: editor.cameraPreset,
        presets: PUBLISHED_STILL_PRESETS,
        onView: ({ index }) => setProgress(`Rendering view ${index + 1} of ${pictureCount}…`),
      })

      if (stills.length !== KIND_BY_ANGLE.length) {
        setBusy(null)
        setMessage('The garment views could not be captured. Open the 3D view and try again.')
        return
      }

      // On the figure, and in each other colourway (published looks).
      const extras = await captureExtraPictures({
        plan,
        onView: ({ index }) => setProgress(`Rendering view ${KIND_BY_ANGLE.length + index + 1} of ${pictureCount}…`),
      })

      // The views must belong to the version being published.
      if (useEditorStore.getState().cloud?.headSeq !== headSeq) {
        setBusy(null)
        setMessage(`The design changed while ${refresh ? 'refreshing its pictures' : 'publishing'}. Wait for Saved, then try again.`)
        return
      }

      // What drew these views (C2): the stamp of the build checked above.
      setProgress('Uploading the views…')
      const drawn = build ? await atlasStamp({ build }) : null
      const uploaded = await uploadRenders({
        designId,
        seq: headSeq,
        renders: [
          ...stills.map((still, index) => ({ kind: KIND_BY_ANGLE[index]! as UploadRenderKind, data: still })),
          ...extras,
        ].map(({ kind, data }) => ({ kind, data: data.slice(data.indexOf(',') + 1) })),
        stamp: drawn
          ? { templateId: drawn.template.id, templateVersion: drawn.template.version, compilerVersion: drawn.compilerVersion }
          : undefined,
        // Lets these replace pictures an older studio drew (refresh).
        stillVersion: STILL_RENDERER_VERSION,
      })

      if (!uploaded.ok) {
        setBusy(null)
        setMessage(
          failureSentence({
            lead: refresh ? 'The pictures could not be refreshed' : 'The views could not be saved',
            reason: uploaded.message,
          }),
        )
        return
      }

      // The lead picture, for the link preview: on the figure when there is one.
      const leadStill = extras.find((picture) => picture.kind === 'look_front')?.data ?? stills[0]!

      if (refresh) {
        // The link preview shows the lead picture too, so it is re-made for
        // the same words; without a title (an older server) the old one stays.
        if (liveTitle) {
          setProgress('Preparing the link preview…')
          await withTimeout({
            ms: SHARE_CARD_WAIT_MS,
            work: import('../../lib/share-card-canvas').then(({ publishShareCard }) =>
              publishShareCard({
                designId,
                seq: headSeq,
                title: liveTitle,
                displayName: liveName,
                garmentId: garmentOfTemplate(getCanonicalDocument().template),
                still: leadStill,
                swatches: colourwaySwatches({ document: getCanonicalDocument() }).map((swatch) => swatch.cloth),
              }),
            ),
          }).catch(() => false)
        }

        setBusy(null)
        setNotice(
          liveAudience === 'link'
            ? 'Pictures refreshed. Its page shows them now; its link is unchanged.'
            : 'Pictures refreshed. Its page, Vote and Ranking show them now; its link and votes are unchanged.',
        )
        setFocusLive(true)
        await refreshStatus({ force: true })
        return
      }

      // Named in the review: a rename is metadata and adds no version.
      const name = designName.trim() || (untitled ? (suggestedName ?? '') : '')

      if (untitled && name && name !== cloud?.title) {
        setProgress('Saving the name…')
        const renamed = await updateDesign({ designId, request: { title: name } })

        if (!renamed.ok) {
          setBusy(null)
          setMessage(failureSentence({ lead: 'Not published: the name could not be saved', reason: renamed.message }))
          return
        }

        useEditorStore.getState().setCloudTitle({ title: renamed.data.title })
      }

      setProgress('Publishing…')
      const result = await publishDesign({
        designId,
        seq: headSeq,
        ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
        allowRemix,
        audience,
        licence,
      })

      if (!result.ok) {
        setBusy(null)
        void trackAssumption({ name: 'publish_failed' })
        setMessage(failureSentence({ lead: 'Not published', reason: result.message }))
        return
      }

      // Counted as before; the audience goes to analytics only (Gate D: link vs public).
      void track({ name: 'publish_succeeded', properties: { audience, licence } })

      // The link preview (1200×630) for the words just published. Awaited, so
      // a link copied straight away already has it; without it the page
      // previews with the front view, so a failure is not the person's problem.
      if (result.data.seq !== null) {
        setBusy('publishing')
        setProgress('Preparing the link preview…')
        await withTimeout({
          ms: SHARE_CARD_WAIT_MS,
          work: import('../../lib/share-card-canvas').then(({ publishShareCard }) =>
            publishShareCard({
              designId,
              seq: result.data.seq!,
              title: result.data.title,
              displayName: result.data.displayName,
              garmentId: garmentOfTemplate(getCanonicalDocument().template),
              still: leadStill,
              swatches: colourwaySwatches({ document: getCanonicalDocument() }).map((swatch) => swatch.cloth),
            }),
          ),
        }).catch(() => false)
      }

      // Read before the review closes: for the moment in between the panel
      // said "Private until you publish" over "Shared by link", with a
      // Publish button (beta audit, 22 Dec).
      setBusy('publishing')
      setProgress('Publishing…')
      await refreshStatus({ force: true })
      setBusy(null)

      setNotice(
        wasLive
          ? `Published your latest edits (v${headSeq}). Anyone with the link sees them now.`
          : AUDIENCE_COPY[audience].published,
      )
      setChoices(NO_CHOICES)
      // The next publish of a blank design asks again.
      setBlankConfirmed(false)
      // The review closes; focus goes to the published state once it shows.
      setFocusLive(true)
      setReviewing(false)
    } catch (error) {
      const lead = refresh ? 'The pictures could not be refreshed' : 'Not published'

      // Cloth still moving, or a figure it couldn't be draped on: say so, and publish nothing.
      if (error instanceof DrapeNotReady) {
        setMessage(failureSentence({ lead, reason: error.message }))
        return
      }

      reportCaught(error)
      setMessage(failureSentence({ lead, reason: 'Something went wrong. Try again.' }))
    } finally {
      setProgress(null)
      setBusy((current) => (current === mode ? null : current))

      useEditorStore.getState().setAvatarHidden({ hidden: wasHidden })
      useAvatarDisplay.getState().setDisplay(wasDisplay)
      useEditorStore.getState().showColourway({ colourwayId: wasShown })
    }
  }

  /**
   * Moves the live version between link-only and public without new
   * pictures: the same version, name and link, only who can find it. A
   * blank design goes into Vote only once its owner confirms, as in the
   * review (beta audit, 10 Dec: a plain garment led Ranking).
   */
  async function switchAudience({ blankOk = false }: { blankOk?: boolean } = {}) {
    if (!designId || !publication || publication.seq === null || !liveAudience) {
      return
    }

    const next = otherAudience({ audience: liveAudience })

    if (next === 'public' && blank && !blankOk) {
      setConfirmBlankSwitch(true)
      return
    }

    setConfirmBlankSwitch(false)
    setBusy('switching')
    setMessage(null)
    setNotice(null)
    const result = await publishDesign({
      designId,
      seq: publication.seq,
      ...(publication.displayName ? { displayName: publication.displayName } : {}),
      audience: next,
    })
    setBusy(null)

    if (!result.ok) {
      setMessage(failureSentence({ lead: 'Nothing changed', reason: result.message }))
      return
    }

    void track({ name: 'publication_audience_changed', properties: { audience: next } })
    setNotice(AUDIENCE_COPY[next].switched)
    await refreshStatus({ force: true })
  }

  async function unpublish() {
    if (!designId) {
      return
    }

    setBusy('unpublishing')
    setMessage(null)
    setNotice(null)
    const result = await unpublishDesign({ designId })
    setBusy(null)
    setConfirmUnpublish(false)

    if (!result.ok) {
      setMessage(failureSentence({ lead: 'Still published', reason: result.message }))
      return
    }

    setNotice('Unpublished. The public link has stopped working.')
    await refreshStatus({ force: true })
    // The Unpublish button is gone now; don't drop keyboard users on the page.
    ;(reviewRef.current ?? openRef.current)?.focus()
  }

  /**
   * Share: the device's share sheet where it has one, else the link copied
   * with a word that it was (beta audit, 10 Dec). Closing the sheet is a
   * choice, not a failure; a sheet that fails falls back to copying.
   */
  async function shareLive({ url }: { url: string }) {
    setSharedByCopy(false)

    if (nativeShare) {
      const result = await shareNatively({ url, title: cloud?.title ?? '' })

      if (result === 'shared') {
        void track({ name: 'shared', properties: { source: 'studio', via: 'device' } })
        return
      }

      if (result === 'cancelled') {
        return
      }
    }

    void track({ name: 'share_link_copied', properties: { source: 'studio' } })
    setSharedByCopy(true)
    void copy(url)
  }

  const copyFeedback =
    copyStatus === 'copied'
      ? PUBLISH_SUCCESS_COPY.copied
      : copyStatus === 'failed'
        ? 'The link could not be copied. Select it above and copy it yourself.'
        : null
  // The preview starting is a normal wait, not a problem.
  const quietStatus =
    copyStatus === 'copied' ||
    (copyStatus === 'idle' && saved && !message && (rendering || Boolean(notice) || webglStatus === 'checking'))
  const publishedHead = live && publication?.seq === headSeq
  // Pictures from an older studio: the live version can be re-drawn when it
  // is the saved one; otherwise publishing the newer edits draws new ones.
  const outdated = live && publication?.picturesOutdated === true
  const liveUrl = publication ? shareUrl({ slug: publication.slug }) : ''
  const previewSrc =
    publication && liveAudience ? livePreviewSrc({ slug: publication.slug, seq: publication.seq, audience: liveAudience }) : ''

  return (
    <section className="flv-panel flex w-full flex-col gap-3 p-3" aria-label="Publish" data-hint-anchor="publish">
      {/* The same bold title as every other panel (client, 15 Dec: Publish had none). */}
      <h2 className={panelTitleClass()}>Publish</h2>
      {live ? null : <ToolIntro tool="publish" />}
      {!statusKnown ? (
        <div className="flex flex-col gap-2">
          <p role="status" className="flex min-h-5 items-center gap-2 font-body text-sm text-flv-muted">
            {publicationStatus.status === 'failed'
              ? 'Couldn’t check whether this design is published. Check your connection.'
              : 'Checking whether this design is published…'}
          </p>
          {publicationStatus.status === 'failed' ? (
            <button type="button" className={quietClass} onClick={() => void refreshStatus({ force: true })}>
              Check again
            </button>
          ) : null}
        </div>
      ) : live && publication ? (
        <div
          ref={liveRef}
          tabIndex={-1}
          role="group"
          aria-label="Published"
          data-testid="publication-live"
          data-published-seq={publication.seq ?? undefined}
          data-audience={liveAudience ?? undefined}
          className="flex flex-col gap-2 outline-none"
        >
          {/*
            The payoff (beta audit, 10 Dec): the picture people will see, a
            headline, one big Share. Link-only says plainly it takes no votes,
            with the one tap that puts it in Vote.
          */}
          {publishedHead ? (
            // Below lg the picture sits beside the headline, so Share stays in the short sheet's view.
            <div className="flex items-center gap-3 lg:flex-col lg:items-stretch">
              {liveAudience && previewFailed !== previewSrc ? (
                <img
                  src={previewSrc}
                  alt={PUBLISH_SUCCESS_COPY.previewAlt[liveAudience]}
                  data-testid="publish-success-preview"
                  onError={() => setPreviewFailed(previewSrc)}
                  className="h-20 w-auto max-w-[45%] shrink-0 rounded-xl border border-flv-line object-contain sm:h-24 lg:h-auto lg:max-h-40 lg:max-w-full lg:self-center"
                />
              ) : null}
              <h2 className="font-display text-2xl font-bold tracking-tight text-flv-ink" data-testid="publish-success-headline">
                {PUBLISH_SUCCESS_COPY.headline}
              </h2>
            </div>
          ) : null}
          <p className="flex items-start gap-2 font-body text-sm font-medium text-flv-ink" data-testid="publish-live-audience">
            {liveAudience === 'link' ? (
              <Link2 aria-hidden className="mt-0.5 size-4 shrink-0 text-flv-accent" />
            ) : (
              <Globe aria-hidden className="mt-0.5 size-4 shrink-0 text-flv-accent" />
            )}
            {publishedHead ? (
              <span>{AUDIENCE_COPY[liveAudience ?? 'public'].live}</span>
            ) : (
              <span>
                Published v{publication.seq}. Your newer edits (v{headSeq}) stay private until you publish them.
                {outdated ? ' Publishing them also gives its public pictures the studio’s new look.' : null}
              </span>
            )}
          </p>
          {liveAudience === 'public' ? (
            <p className="font-body text-sm text-flv-muted">{PUBLISH_SUCCESS_COPY.sendToFriends}</p>
          ) : null}
          {liveAudience === 'link' && publishedHead ? (
            <p className="font-body text-sm text-flv-muted" data-testid="publish-where-yours">
              {AUDIENCE_COPY.link.whereYours}
            </p>
          ) : null}
          {outdated && publishedHead ? (
            <div
              role="group"
              aria-labelledby="refresh-pictures-note"
              data-testid="refresh-pictures"
              className="flex flex-col gap-2 rounded-xl border border-flv-line bg-flv-soft p-3"
            >
              <p id="refresh-pictures-note" className="font-body text-sm text-flv-ink">
                The studio has a new look since you published this. Refresh its public pictures to show the new figures
                and framing. Its link, votes and published date stay the same.
              </p>
              <button
                type="button"
                className={primaryClass}
                disabled={!saved || Boolean(renderBlocked) || busy !== null}
                onClick={() => void publish({ refresh: true })}
              >
                {busy === 'refreshing' ? 'Refreshing pictures…' : 'Refresh pictures'}
              </button>
            </div>
          ) : null}
          {liveAudience === 'link' ? (
            <button
              type="button"
              className={secondaryWideClass}
              disabled={busy !== null}
              data-testid="switch-audience"
              onClick={() => void switchAudience()}
            >
              <Globe aria-hidden className="size-4" />
              {busy === 'switching' ? 'Putting it in Vote…' : AUDIENCE_COPY.public.switchTo}
            </button>
          ) : null}
          <button
            type="button"
            className={primaryClass}
            data-testid="publish-share"
            onClick={() => void shareLive({ url: liveUrl })}
          >
            {/* Without a share sheet, Share copies the link and says so. */}
            {sharedByCopy && copyStatus === 'copied' ? <Check aria-hidden className="size-4" /> : <Share2 aria-hidden className="size-4" />}
            {sharedByCopy && copyStatus === 'copied' ? 'Link copied' : PUBLISH_SUCCESS_COPY.share}
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={secondaryClass}
              onClick={() => {
                setSharedByCopy(false)
                void track({ name: 'share_link_copied', properties: { source: 'studio' } })
                void copy(liveUrl)
              }}
            >
              {copyStatus === 'copied' && !sharedByCopy ? 'Link copied' : 'Copy link'}
            </button>
            <a href={liveUrl} target="_blank" rel="noreferrer" className={cn(secondaryClass, 'gap-1.5')}>
              View page
              <ExternalLink aria-hidden className="size-3.5" />
            </a>
          </div>
          <a href={liveUrl} target="_blank" rel="noreferrer" className="font-body text-xs break-all text-flv-muted underline">
            {liveUrl}
          </a>
          {/* Plain links to each network: nothing of theirs loads until one is clicked (`share-links.ts`). */}
          <ul aria-label="Share on" className="flex flex-wrap items-center gap-2">
            {shareTargets({
              url: liveUrl,
              title: cloud.title,
              image: liveAudience === 'public' ? shareCardUrl({ origin: window.location.origin, slug: publication.slug }) : null,
            }).map((target) => (
              <li key={target.id}>
                <a
                  href={target.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Share on ${target.label} (opens in a new tab)`}
                  className="inline-flex size-10 items-center justify-center rounded-full border border-flv-ink/30 bg-white text-flv-ink transition-colors hover:border-flv-ink hover:bg-flv-ink hover:text-white focus-visible:bg-flv-ink focus-visible:text-white"
                  onClick={() => void track({ name: 'shared', properties: { source: 'studio', via: target.id } })}
                >
                  <BrandGlyph id={target.id} className="size-4 shrink-0" />
                </a>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-x-2 border-t border-flv-line pt-2">
            <button
              type="button"
              className={smallQuietClass}
              disabled={busy !== null}
              onClick={() => setConfirmUnpublish(true)}
            >
              {busy === 'unpublishing' ? 'Unpublishing…' : 'Unpublish'}
            </button>
            {liveAudience === 'public' ? (
              <button
                type="button"
                className={smallQuietClass}
                disabled={busy !== null}
                data-testid="switch-audience"
                onClick={() => void switchAudience()}
              >
                {busy === 'switching' ? 'Changing…' : AUDIENCE_COPY.link.switchTo}
              </button>
            ) : null}
          </div>
          <ConfirmDialog
            open={confirmBlankSwitch}
            title="Put a blank design in Vote?"
            confirmLabel="Put it in Vote"
            busyLabel="Putting it in Vote…"
            cancelLabel="Keep it link-only"
            busy={busy === 'switching'}
            onConfirm={() => void switchAudience({ blankOk: true })}
            onCancel={() => setConfirmBlankSwitch(false)}
          >
            <p>It has nothing on it yet: it would go into Vote and Ranking as plain cloth, with no words, images, prints or drawing.</p>
          </ConfirmDialog>
          <ConfirmDialog
            open={confirmUnpublish}
            title="Unpublish this design?"
            confirmLabel="Yes, unpublish"
            busyLabel="Unpublishing…"
            cancelLabel="Keep it published"
            busy={busy === 'unpublishing'}
            onConfirm={() => void unpublish()}
            onCancel={() => setConfirmUnpublish(false)}
          >
            <p>
              {liveAudience === 'link'
                ? 'Its link stops working straight away.'
                : 'Its public link stops working straight away and it leaves the board. Its votes are kept if you publish it again.'}
            </p>
          </ConfirmDialog>
        </div>
      ) : (
        <p className="flex items-center gap-2 font-body text-sm text-flv-ink">
          <Lock aria-hidden className="size-4 text-flv-muted" />
          Private until you publish.
        </p>
      )}
      <UploadPrintNote />

      {/*
        Above the actions: on a phone the panel is anchored to the bottom of
        the tool sheet, so a line below them coming or going (the 3D preview
        starting, Saved to cloud) moved the button out from under a click in progress.
      */}
      <p
        role="status"
        aria-live="polite"
        className={cn('min-h-5 font-body text-xs', quietStatus ? 'text-flv-muted' : 'text-flv-accent')}
      >
        {copyFeedback ??
          (rendering
            ? progress
            : !saved
              ? 'Publishing is available once the design shows Saved.'
              : (message ?? notice ?? renderBlocked))}
      </p>
      {rendering ? (
        <div aria-hidden className="h-1 w-full overflow-hidden rounded-full bg-flv-soft">
          <div className="flv-progress-indeterminate h-full w-1/3 rounded-full bg-flv-accent" />
        </div>
      ) : null}

      {!statusKnown ? null : reviewing ? (
        <div
          ref={reviewRef}
          tabIndex={-1}
          role="group"
          aria-label="Publish review"
          data-publish-review
          className="flex flex-col gap-3 border-t border-flv-line pt-3"
        >
          <p className="font-body text-sm">
            {live ? (
              <>
                Publishing your latest edits (<strong>v{headSeq}</strong>) of “{cloud.title}” in place of v
                {publication?.seq}.{' '}
              </>
            ) : untitled ? null : (
              <>Publishing “{cloud.title}”. </>
            )}
            Anyone with the link can view its five views ({publishedViewsPhrase({ garmentId })}), and public images
            can be copied.{' '}
            {extrasPhrase ? `It also shows ${extrasPhrase}. ` : ''}
            Later edits stay private until you publish again.
          </p>
          {untitled && !live ? (
            <div className="flex flex-col gap-1 font-body text-sm">
              <label htmlFor="publish-design-name">Name your design</label>
              <input
                id="publish-design-name"
                aria-describedby="publish-design-name-hint"
                value={designName}
                maxLength={80}
                placeholder={suggestedName ?? cloud.title}
                disabled={busy !== null}
                onChange={(event) => setDesignName(event.target.value)}
                className="min-h-11 rounded-xl border border-flv-line bg-white px-3 text-base"
              />
              <span id="publish-design-name-hint" className="text-xs text-flv-muted">
                Shown on its public page. Leave it blank to publish as “{suggestedName ?? cloud.title}”.
              </span>
              {/* Into Vote as "Untitled tee" is a name nobody remembers (beta audit, 10 Dec). */}
              {audience === 'public' && !designName.trim() && !suggestedName ? (
                <span className="text-xs font-medium text-flv-accent" data-testid="publish-name-nudge">
                  {PUBLISH_SUCCESS_COPY.nameNudge}
                </span>
              ) : null}
            </div>
          ) : null}
          <fieldset className="flex flex-col gap-1 font-body text-sm" data-testid="publish-audience">
            <legend className="mb-1">{AUDIENCE_COPY.legend}</legend>
            {(['link', 'public'] as const).map((option) => (
              <label key={option} className="flex min-h-11 items-start gap-2 py-1">
                <input
                  type="radio"
                  name="publish-audience"
                  value={option}
                  checked={audience === option}
                  disabled={busy !== null}
                  aria-labelledby={`publish-audience-${option}-label`}
                  aria-describedby={`publish-audience-${option}-hint`}
                  // Link-only reserves all rights: a CC pick doesn't survive going there and back.
                  // A blank design's tick was for the other audience's words: asked again.
                  onChange={() => {
                    setChoices(withAudience({ choices, audience: option }))
                    setBlankConfirmed(false)
                  }}
                  className="mt-1 accent-[var(--color-flv-accent)]"
                />
                <span className="flex flex-col">
                  {/* What each means for votes, in the name itself (beta audit, 10 Dec). */}
                  <span id={`publish-audience-${option}-label`}>
                    <span className="font-medium">{AUDIENCE_COPY[option].label}</span> — {AUDIENCE_COPY[option].labelDetail}
                  </span>
                  <span id={`publish-audience-${option}-hint`} className="text-xs text-flv-muted">
                    {AUDIENCE_COPY[option].hint}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="flex flex-col gap-1 font-body text-sm">
            Public display name (optional)
            <input
              value={displayName}
              maxLength={40}
              disabled={busy !== null}
              onChange={(event) => setDisplayName(event.target.value)}
              className="min-h-11 rounded-xl border border-flv-line bg-white px-3 text-base"
            />
          </label>
          {/*
            Only for a public publish: link-only grants nothing. A select with
            one hint line, not three radios, so the review stays short.
          */}
          {audience === 'public' ? (
            <div className="flex flex-col gap-1 font-body text-sm" data-testid="publish-licence">
              <label htmlFor="publish-licence">{LICENCE_COPY.legend}</label>
              <select
                id="publish-licence"
                value={licence}
                disabled={busy !== null}
                aria-describedby="publish-licence-hint"
                onChange={(event) => {
                  if (isPublicationLicence(event.target.value)) setChoices({ ...choices, licence: event.target.value })
                }}
                className="min-h-11 rounded-xl border border-flv-line bg-white px-3 text-base"
              >
                {licenceOptions.map((option) => (
                  <option key={option.licence} value={option.licence} disabled={!option.allowed}>
                    {LICENCE_COPY.options[option.licence].label}
                  </option>
                ))}
              </select>
              <span id="publish-licence-hint" className="text-xs text-flv-muted">
                {LICENCE_COPY.options[licence].hint}
                {licenceDeedUrl ? (
                  <>
                    {' '}
                    <a href={licenceDeedUrl} target="_blank" rel="noreferrer" className="text-flv-ink underline hover:text-flv-accent">
                      {LICENCE_COPY.deedLink}
                    </a>
                  </>
                ) : null}
                {capped ? ` ${LICENCE_COPY.remixCapped}` : null}
              </span>
            </div>
          ) : null}
          {/* One line: the review sits in the sticky publish panel, and a taller one covers the tools. */}
          {audience === 'public' ? (
            <label className="inline-flex min-h-11 items-center gap-2 font-body text-sm">
              <input
                type="checkbox"
                checked={allowRemix}
                // A CC licence already grants adaptation, so remixing comes with it.
                disabled={busy !== null || licenceIncludesRemix}
                aria-describedby="publish-allow-remix-hint"
                onChange={(event) => setChoices({ ...choices, allowRemix: event.target.checked })}
                className="accent-[var(--color-flv-accent)]"
              />
              <span>
                {REMIX_COPY.allowLabel}
                {licenceIncludesRemix ? <span className="text-flv-muted">, {LICENCE_COPY.remixIncluded}</span> : null}
              </span>
              <span id="publish-allow-remix-hint" className="sr-only">
                {REMIX_COPY.allowHint}
              </span>
            </label>
          ) : null}
          <p className="font-body text-xs text-flv-muted" data-testid="publish-no-reuse">
            {audience === 'link' ? AUDIENCE_COPY.noReuseLinkOnly : licenceIncludesRemix ? LICENCE_COPY.noReuseCc : AUDIENCE_COPY.noReuse}
          </p>
          {blank ? (
            <BlankPublishWarning
              confirmed={blankConfirmed}
              audience={audience}
              disabled={busy !== null}
              onConfirmedChange={({ confirmed }) => setBlankConfirmed(confirmed)}
            />
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={primaryClass}
              disabled={!saved || Boolean(renderBlocked) || busy !== null || blankUnconfirmed}
              onClick={() => void publish()}
            >
              {busy === 'publishing' ? 'Publishing…' : live ? `Publish v${headSeq}` : 'Confirm publish'}
            </button>
            <button
              type="button"
              className={quietClass}
              disabled={busy === 'publishing'}
              onClick={() => {
                reviewToggled.current = true
                setReviewing(false)
                setBlankConfirmed(false)
                // Cancel forgets the picks: the next review starts from the publication.
                setChoices(NO_CHOICES)
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        // The two ways on, side by side at the end of the step (client review,
        // 21 Dec): publishing is not the only one. "Save privately" keeps it to
        // yourself for now; it saves as you work, so this waits for the save
        // and goes to My Studio, where it can be published later.
        <div className="flex items-stretch gap-2 *:min-w-0 *:flex-1" data-publish-choices>
          {publishedHead ? null : (
            <button
              ref={openRef}
              type="button"
              className={cn(primaryClass, 'px-3!')}
              disabled={!saved}
              onClick={() => {
                reviewToggled.current = true
                setReviewing(true)
              }}
            >
              {live ? 'Publish latest' : 'Publish…'}
            </button>
          )}
          <button
            type="button"
            className={cn(secondaryWideClass, 'px-3!')}
            disabled={!saved}
            onClick={() => {
              // "Saved. Only you can see it" would be wrong for a published design.
              void navigate({ to: '/studio', search: live ? {} : { saved: true } })
            }}
          >
            {saved ? (live ? 'Done, back to My Studio' : 'Save privately') : 'Saving…'}
          </button>
        </div>
      )}
    </section>
  )
}
