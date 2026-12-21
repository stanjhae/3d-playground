import { Link, createFileRoute, redirect, useLocation, useNavigate, useRouter } from '@tanstack/react-router'
import { type CSSProperties, type ReactNode, Suspense, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { AvatarRail } from '../components/editor/AvatarRail'
import { BackgroundChoice } from '../components/editor/BackgroundChoice'
import { CameraPresetBar, StageNote } from '../components/editor/CameraPresetBar'
import { ColorPatternPanel } from '../components/editor/ColorPatternPanel'
import { ColourwaySwitch, ColourwaysPanel } from '../components/editor/ColourwaysPanel'
import { StudioRail } from '../components/editor/StudioRail'
import { CommandPalette, useCommandPalette } from '../components/editor/CommandPalette'
import { IS_APPLE_KEYBOARD, STUDIO_SHORTCUT } from '../lib/studio-keys'
import { ChevronDown, Search } from 'lucide-react'
import { StudioExit } from '../components/editor/StudioExit'
import { StudioHeading } from '../components/editor/StudioHeading'
import { UndoRedo } from '../components/editor/UndoRedo'
import { GuestSaveStatus, SaveButton } from '../components/editor/SaveButton'
import { KeepDesignPrompt, SaveAndExitButton, SignUpDialog, openSignUp } from '../components/editor/SaveAndExit'
import { BetaBadge } from '../components/ui/BetaBadge'
import { DualStudio } from '../components/editor/DualStudio'
import { PaintCanvas } from '../components/editor/PaintCanvas'
import { pageTitle } from '../lib/page-title'
import { StudioFileDrop } from '../components/editor/StudioFileDrop'
import { StudioHint } from '../components/editor/StudioHint'
import { NextToolButton, ToolIntro } from '../components/editor/StudioGuide'
import { AdvancedStepHeader } from '../components/editor/steps/AdvancedStepHeader'
import PatternsStepPanel from '../components/editor/steps/PatternsStepPanel'
import SewingStepPanel from '../components/editor/steps/SewingStepPanel'
import SketchStepPanel from '../components/editor/steps/SketchStepPanel'
import { type DesignTool, activeEntry, entryAccessibleName } from '../lib/studio-entries'
import { AdvancedShape, GuestFirstRun, isGuestFirstRun, nothingOnGarment } from '../components/editor/GuestFirstRun'
import { GraphicLibrary } from '../components/editor/GraphicLibrary'
import { LayerRail } from '../components/editor/LayerRail'
import { StudioAnnouncer } from '../components/editor/StudioAnnouncer'
import { PaintToolbar } from '../components/editor/PaintToolbar'
import { StructureRail } from '../components/editor/StructureRail'
import { TemplateUpgradeBanner } from '../components/editor/TemplateUpgradeBanner'
import { Button, buttonClass } from '../components/ui/Button'
import { Splitter } from '../components/ui/Splitter'
import { StudioViewToggle } from '../components/editor/StudioViewToggle'
import { TechInspector } from '../components/editor/TechInspector'
import { HistoryPanel } from '../components/editor/HistoryPanel'
import { GownCredit } from '../components/editor/GownCredit'
import {
  PublishBar,
  PublishThumbnailSync,
} from '../components/editor/PublishBar'
import { RidingSelectionActions, SelectionActions } from '../components/editor/SelectionActions'
import { SilhouetteSwitch } from '../components/editor/SilhouetteSwitch'
import { AtelierScene } from '../components/scene/AtelierScene'
import { TermsGate } from '../components/auth/TermsGate'
import { DownloadImage, DownloadImageButton } from '../components/editor/DownloadImage'
import { CloudPublish } from '../components/editor/CloudPublish'
import {
  CloudSaveProblem,
  CloudSaveStatus,
  RecoveryPrompt,
  useCloudAutosave,
  useRecoveryStore,
} from '../components/editor/CloudSave'
import { CloudDescription, CloudTitle } from '../components/editor/CloudTitle'
import { RemixCredit } from '../components/editor/RemixCredit'
import { sessionExpiredOnStudio } from '../lib/auth/session-expiry'
import { accountGuard, useSessionStore, waitForSession } from '../lib/auth/session-store'
import {
  RECOVERY_WARNINGS,
  type RecoveryRead,
  deleteRecovery,
  RECOVERY_READ_TIMEOUT_MS,
  adoptPendingRecovery,
  readRecovery,
  withRecoveryTimeout,
  recoveryOffer,
} from '../lib/cloud-recovery'
import { resolveUploadedSources, uploadedAssetIds } from '../lib/uploaded-images'
import { AUTH_REQUIRED, getSupabaseClient } from '../lib/auth/supabase-client'
import { isCanonicalGarment } from '../lib/concept-flags'
import { loadCloudDesign } from '../lib/cloud-design-load'
import { reportCaught } from '../lib/error-reporter'
import { FLV_COPY } from '../lib/flv-copy'
import {
  allowsDrawView,
  showsPaintPane,
  showsDualStudio,
  showsColorRail,
  showsDesignRails,
  showsPreviewRails,
  showsShareRail,
  showsSilhouetteRail,
  showsStructureRail,
} from '../lib/create-steps'
import { parseCreateSearch, parseCreateStep } from '../lib/create-search'
import { takeMadeInPlace } from '../lib/design-start'
import { DesignStart, DraftPublish } from '../components/editor/DesignStart'
import { takeGuestAdoptFailure } from '../lib/guest-adopt'
import { currentGuestDraft, openLandingHandoff, restoreGuestDraft } from '../lib/guest-draft'
import { loadPublicationStatus, resetPublicationStatus } from '../lib/publication-status'
import { loadDraft, saveDraft } from '../lib/design-draft'
import { askToKeepGuestStorage, useGuestSave } from '../lib/guest-save'
import { createDesign, getDesign } from '../lib/designs-api'
import { getAssetSources, getCanonicalDocument, useCanEditShape, useEditorStore, usePatternAvailable } from '../lib/editor-store'
import { garmentCanPaint } from '../lib/garments'
import {
  STUDIO_BAR_HEIGHT_VAR,
  STUDIO_CHROME_BOTTOM_VAR,
  STUDIO_TOOLS_HEIGHT_VAR,
  STUDIO_TOP_VAR,
  panelTitleClass,
  railFrameClass,
  studioBarEndClass,
  studioBarStartClass,
  studioHeaderClass,
  studioOverlayClass,
  STUDIO_LEFT_FOLDED,
  STUDIO_LEFT_OPEN,
  STUDIO_LEFT_VAR,
  STUDIO_RIGHT_BOARD,
  STUDIO_RIGHT_NONE,
  STUDIO_RIGHT_VAR,
  studioCameraBarClass,
  studioRailClass,
  studioPhoneDrawClass,
  studioSectionClass,
  studioToolColumnClass,
} from '../lib/studio-chrome'
import { STUDIO_WIDE_ATTRIBUTE, useStudioWide } from '../lib/viewport'
import { resolveFetchedLook } from '../lib/fetched-look'
import { HOUSE_COPY, remixCaption } from '../lib/house-copy'
import { consumeLandingHandoff } from '../lib/landing-handoff'
import {
  SHEET_STOP_WORDS,
  emptyStepClass,
  nextSheetStop,
  pinnedStageHeight,
  restingSheetHeight,
  sheetHeightRange,
  sheetStopAt,
  sheetStops,
  studioLayersDockBodyClass,
  studioLayersDockClass,
  studioLayersDockHeaderClass,
  studioPhoneBarClass,
  studioPhonePublishClass,
  studioPhonePublishInToolsClass,
  studioPhoneStageClass,
  studioPhoneToolsClass,
} from '../lib/studio-chrome'
import { trackAssumptionOnce } from '../lib/assumption-events'
import { useStudioMode } from '../lib/studio-mode'
import { useMoodBoard } from '../lib/mood-board-shared'
import { toolPanel } from '../components/ui/ToolBoundary'
import { layersDockCollapsed, useStudioChromePrefs } from '../lib/studio-chrome-prefs'
import { MOOD_BOARD, STUDIO_LAYOUT } from '../lib/studio-flags'
import { cn } from '../lib/cn'
import { announce } from '../lib/studio-announcer'

// The mood board loads only when it is opened: the studio's first load doesn't pay for it.
// Only in a build with it on: `MOOD_BOARD` (studio-flags.ts) written out, since
// only the literal env read is folded early enough to leave the chunk out.
const MoodBoard = import.meta.env.VITE_FLP_MOOD_BOARD === 'true' ? toolPanel(() => import('../components/editor/MoodBoard')) : null
// The virtual shoot (FLV2-09 pilot), the same way: only in a build with `VITE_FLP_SHOOT`, loaded on Preview.
const VirtualShoot = import.meta.env.VITE_FLP_SHOOT === 'true' ? toolPanel(() => import('../components/editor/VirtualShoot')) : null

/** The design tools whose panel is a step slot (`StepSlot`). */
const SLOT_TOOLS: ReadonlySet<DesignTool> = new Set(['patterns', 'sketch', 'trims'])

/**
 * The panel slot of a step bar entry that has one (Foundation, 19 Dec). The
 * slot components live in their own files so a later session replaces the
 * file, not this switch; an advanced entry's slot is wrapped in a section
 * named for it ("Edit sketch, advanced") under its "Advanced" header.
 */
function StepSlot({ tool }: { tool: DesignTool }) {
  if (!SLOT_TOOLS.has(tool)) {
    return null
  }

  const entry = activeEntry({ step: 'design', tool })
  const slot = tool === 'patterns' ? <PatternsStepPanel /> : tool === 'sketch' ? <SketchStepPanel /> : <SewingStepPanel />

  if (!entry.advanced) {
    return slot
  }

  return (
    <section aria-label={entryAccessibleName({ entry })} data-advanced-step={entry.id} className="flex flex-col gap-3">
      <AdvancedStepHeader id={entry.id} />
      <Suspense fallback={null}>{slot}</Suspense>
    </section>
  )
}

export const Route = createFileRoute('/create')({
  validateSearch: (
    search: Record<string, unknown>,
  ) => parseCreateSearch({ search }),
  beforeLoad: async ({ location }) => {
    if (!AUTH_REQUIRED) {
      return
    }

    const session = await waitForSession({ client: getSupabaseClient() })

    // A signed-out visitor designs here. Saving to an account and publishing
    // ask them to sign in. A signed-in visit with no design starts one.
    if (session.status !== 'signed-in') {
      return
    }

    // No cloud design yet. A sketch made while signed out is saved to the
    // account. A blank visit starts a new design in My Studio.
    const search = location.search as { cloud?: string; design?: string; step?: unknown }

    // A garment tile's fresh start (`design-start.ts`): a draft, not a
    // design, until its first change. A create that was in flight when the
    // page reloaded is sent again and opens; otherwise the draft opens.
    if (!search.cloud && !search.design && parseCreateSearch({ search: location.search as Record<string, unknown> }).fresh) {
      const { resumeDesignStart } = await import('../lib/design-start')
      const resumed = await resumeDesignStart()

      if (resumed) {
        throw redirect({ to: '/create', search: { cloud: resumed.designId, step: parseCreateStep({ value: search.step }) ?? 'select' } })
      }

      return
    }

    if (!search.cloud && !search.design) {
      // Loaded here, not imported above: this check runs in the app's entry
      // (route checks aren't split out), and adopting reaches the editor
      // store, which every other page would then download first.
      const { adoptGuestSketch } = await import('../lib/guest-adopt')
      const adopted = await adoptGuestSketch({
        step: parseCreateStep({ value: search.step }) ?? 'design',
      })

      if (adopted.action === 'cloud') {
        // Save & exit as a guest: the design is in the new account now, so on to My Studio.
        const { takeExitAfterSignUp } = await import('../lib/guest-save')

        if (takeExitAfterSignUp()) {
          throw redirect({ to: '/studio', search: {} })
        }

        throw redirect({ to: '/create', search: { cloud: adopted.designId, step: adopted.step } })
      }

      if (adopted.action === 'studio') {
        throw redirect({ to: '/studio', search: { new: true } })
      }
    }
  },
  component: GuardedAtelier,
})

let studioOpenedThisPage = false

/**
 * True for the studio's first opening after the page was reloaded (the
 * browser's own, or `location.reload()`): only then is the link the one the
 * designer was already on. A garment picked later in the same page is new.
 */
function reloadedIntoStudio() {
  const first = !studioOpenedThisPage
  studioOpenedThisPage = true

  try {
    const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
    return first && navigation?.type === 'reload'
  } catch {
    return false
  }
}

function GuardedAtelier() {
  if (!AUTH_REQUIRED) {
    return <AtelierHome />
  }

  return (
    <StudioSession>
      <TermsGate>
        <AtelierHome />
      </TermsGate>
    </StudioSession>
  )
}

/** Sends an expired session to sign-in without unmounting the open design. */
function StudioSession({ children }: { children: ReactNode }) {
  const status = useSessionStore((state) => state.status)
  const location = useLocation()
  const router = useRouter()
  const wasSignedIn = useRef(status === 'signed-in')

  useEffect(() => {
    if (status === 'signed-in') {
      wasSignedIn.current = true
    }
  }, [status])

  useEffect(() => {
    if (!sessionExpiredOnStudio({ authRequired: AUTH_REQUIRED, wasSignedIn: wasSignedIn.current, status })) {
      return
    }

    void router.navigate({
      to: '/sign-in',
      search: { returnTo: location.href },
    })
  }, [location.href, router, status])

  return children
}

function AtelierHome() {
  const navigate = useNavigate()
  const signedIn = useSessionStore((state) => state.status === 'signed-in')
  // The tab names the open design, so several designs in several tabs can
  // be told apart (audit, 11 Dec: every one read "Create").
  const openTitle = useEditorStore((state) => state.cloud?.title ?? null)
  useEffect(() => {
    if (openTitle) {
      document.title = pageTitle({ label: openTitle })
    }
  }, [openTitle])
  const [adoptError] = useState(() => takeGuestAdoptFailure())
  const search = Route.useSearch()
  const {
    cloud: cloudId,
    design: remixId,
    step: entryStep,
    garment: entryGarment,
    color: entryColor,
    neck: entryNeck,
    hem: entryHem,
    sleeve: entrySleeve,
  } = search
  const mode = useEditorStore((state) => state.mode)
  const garmentId = useEditorStore((state) => state.garmentId)
  const shapeEditable = useCanEditShape()
  // Garments without shape sliders (all but the tee) are edited in Pattern.
  const patternable = usePatternAvailable()
  const createStep = useEditorStore((state) => state.createStep)
  const designTool = useEditorStore((state) => state.designTool)
  const selectedLayerId = useEditorStore((state) => state.selectedLayerId)
  const panelOpen = useStudioMode((state) => state.panelOpen)
  const sheetHeight = useStudioMode((state) => state.sheetHeight)
  const setSheetHeight = useStudioMode((state) => state.setSheetHeight)
  const setPanelOpen = useStudioMode((state) => state.setPanelOpen)
  const setCreateStep = useEditorStore((state) => state.setCreateStep)
  const setGarmentId = useEditorStore((state) => state.setGarmentId)
  const applyBaseColor = useEditorStore((state) => state.applyBaseColor)
  const setStructural = useEditorStore((state) => state.setStructural)
  const studioView = useEditorStore((state) => state.studioView)
  const canPaint = garmentCanPaint({ garmentId })
  const blank = useEditorStore((state) => nothingOnGarment({ layers: state.document.layers }))
  const guestFirstRun = isGuestFirstRun({ signedIn, opened: Boolean(cloudId || remixId), step: createStep, canPaint, blank })
  const lgUp = useStudioWide()
  const moodBoardOpen = useMoodBoard((state) => state.open)
  const cloudDesignId = useEditorStore((state) => state.cloud?.designId ?? null)

  // The board belongs to one design: it closes when another opens or the studio is left.
  useEffect(() => {
    useMoodBoard.getState().setOpen({ open: false })
  }, [cloudDesignId])
  useEffect(() => () => useMoodBoard.getState().setOpen({ open: false }), [])
  const layersDockFolded = useStudioChromePrefs((state) => layersDockCollapsed({ dock: state.layersDock }))
  const toggleLayersDock = useStudioChromePrefs((state) => state.toggleLayersDock)
  const layersDockId = useId()

  // Graphics opened: its "new" dot goes and, at lg, the Layers dock folds
  // the first time so the tiles get the room (collaborator, 5 Dec).
  useEffect(() => {
    if (mode === 'design' && createStep === 'design' && designTool === 'graphics') {
      useStudioChromePrefs.getState().noteGraphicsOpened({ lgUp })
    }
  }, [mode, createStep, designTool, lgUp])
  const drawInFlow =
    !lgUp &&
    mode === 'design' &&
    canPaint &&
    showsPaintPane({ step: createStep }) &&
    studioView === 'draw'
  const sectionRef = useRef<HTMLElement | null>(null)
  const headerRef = useRef<HTMLDivElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const overlayRef = useRef<HTMLDivElement | null>(null)
  const toolColumnRef = useRef<HTMLDivElement | null>(null)
  const toolsRef = useRef<HTMLDivElement | null>(null)
  const publishRef = useRef<HTMLDivElement | null>(null)
  const [publishSlot, setPublishSlot] = useState<HTMLDivElement | null>(null)
  const [publishError, setPublishError] = useState<string | null>(null)
  const [publishing, setPublishing] = useState(false)
  const [enteredLabel, setEnteredLabel] = useState<string | null>(null)
  const [remixTitle, setRemixTitle] = useState<string | null>(null)
  const [remixStatus, setRemixStatus] = useState<
    'idle' | 'loading' | 'loaded' | 'missing' | 'error'
  >('idle')
  useCloudAutosave()
  const draftLoad = useRef<'idle' | 'loading' | 'settled'>('idle')
  const landingHandoffApplied = useRef(false)
  const [openAttempt, setOpenAttempt] = useState(0)
  const [cloudStatus, setCloudStatus] = useState<
    'idle' | 'loading' | 'loaded' | 'missing' | 'unsupported' | 'error'
  >('idle')

  useEffect(() => {
    if (!cloudId) {
      setCloudStatus('idle')
      return
    }

    // Made from the open draft on its first change (`design-start.ts`): the
    // studio already holds it, with the edits since, so it isn't loaded over them.
    if (takeMadeInPlace({ designId: cloudId })) {
      resetPublicationStatus()
      useRecoveryStore.setState({ designId: cloudId, offer: null, warning: null })
      setCloudStatus('loaded')
      return
    }

    let cancelled = false
    setCloudStatus('loading')
    // Another design starts on Draw now, so a tool pressed while it opens stays.
    useEditorStore.getState().beginCloudOpen({ designId: cloudId })
    // Whether it is published is read beside opening it, so the Publish
    // panel knows on arrival instead of seconds later (third test pass).
    resetPublicationStatus()
    void loadPublicationStatus({ designId: cloudId })
    const stillSameAccount = accountGuard()
    const ownerId = useSessionStore.getState().account?.userId ?? null
    const storage = useRecoveryStore.getState().storage
    useRecoveryStore.setState({ designId: null, offer: null, warning: null })

    // Local recovery is looked up only under the signed-in owner (S05 #174).
    // Opening a design never waits on local storage for long: a slow or
    // stuck read opens the cloud version with the storage warning (#190).
    // Opening a design never waits on local storage for long (#190): after
    // RECOVERY_READ_TIMEOUT_MS the cloud version opens, and the local read
    // is applied whenever it answers, so a real copy is still offered.
    const fullRead: Promise<RecoveryRead> = ownerId
      ? adoptPendingRecovery({ store: window.localStorage, storage, ownerId, designId: cloudId })
          .catch(() => {})
          .then(() => readRecovery({ storage, ownerId, designId: cloudId }))
      : Promise.resolve({ status: 'none' })

    const applyRead = (read: RecoveryRead) => {
      const loaded = useEditorStore.getState().cloud
      const { settled, ...offer } = loaded
        ? recoveryOffer({
            read,
            cloudHeadSeq: loaded.headSeq,
            cloudDocument: getCanonicalDocument(),
          })
        : { kind: 'none' as const, settled: [] }

      // Local copies identical to the cloud need no question. Only those
      // records go; other tabs' differing copies stay for their own offer.
      if (settled.length > 0 && ownerId) {
        void deleteRecovery({ storage, keys: settled })
      }

      if (offer.kind !== 'none') {
        trackAssumptionOnce({ name: 'recovery_offered', scope: cloudId })
      }

      useRecoveryStore.setState({
        designId: cloudId,
        offer: offer.kind === 'none' ? null : offer,
        warning:
          read.status === 'unavailable'
            ? RECOVERY_WARNINGS[read.reason]
            : read.status === 'corrupt'
              ? RECOVERY_WARNINGS.corrupt
              : null,
      })
    }

    void Promise.all([
      loadCloudDesign({ designId: cloudId, isCurrent: () => !cancelled }),
      withRecoveryTimeout({ read: fullRead, ms: RECOVERY_READ_TIMEOUT_MS }),
    ]).then(([result, read]) => {
      if (cancelled) {
        return
      }

      // The account settled or changed while opening: open again for the
      // current one rather than staying on "Opening your design…".
      if (!stillSameAccount()) {
        console.warn('[cloud open] account changed while opening; opening again')
        setOpenAttempt((attempt) => attempt + 1)
        return
      }

      if (!result.ok) {
        setCloudStatus(result.reason === 'account-changed' ? 'idle' : result.reason)
        return
      }

      if (read.status === 'late') {
        useRecoveryStore.setState({ designId: cloudId, offer: null, warning: null })
        void fullRead.then((lateRead) => {
          if (!cancelled && stillSameAccount() && useEditorStore.getState().cloud?.designId === cloudId) {
            applyRead(lateRead)
          }
        })
      } else {
        applyRead(read)
      }

      setCloudStatus('loaded')
    }).catch((error: unknown) => {
      if (!cancelled) {
        reportCaught(error)
        setCloudStatus('error')
      }
    })

    return () => {
      cancelled = true
    }
  }, [cloudId, openAttempt])

  // Uploaded images in an opened (or recovered) cloud design: fetch bytes
  // for any asset id the renderer cannot draw yet.
  const revision = useEditorStore((state) => state.revision)
  const resolving = useRef(new Set<string>())

  useEffect(() => {
    if (cloudStatus !== 'loaded') {
      return
    }

    const stillSameAccount = accountGuard()
    const known = { ...getAssetSources() }
    const document = getCanonicalDocument()
    const missing = uploadedAssetIds({ document }).filter(
      (assetId) => !known[assetId] && !resolving.current.has(assetId),
    )

    if (missing.length === 0) {
      return
    }

    // Ids already being fetched count as known so each is fetched once.
    for (const assetId of resolving.current) {
      known[assetId] = 'pending'
    }

    for (const assetId of missing) {
      resolving.current.add(assetId)
    }

    void resolveUploadedSources({ document, known }).then((sources) => {
      for (const assetId of missing) {
        resolving.current.delete(assetId)
      }

      if (stillSameAccount() && Object.keys(sources).length > 0) {
        useEditorStore.getState().registerAssetSources({ sources })
      }
    })
  }, [cloudStatus, revision])

  useEffect(() => {
    if (remixId || cloudId) {
      return
    }

    const handoff = consumeLandingHandoff()

    if (!handoff) {
      return
    }

    landingHandoffApplied.current = true

    // The tee a new design opens on, with the sketch's colour already on it.
    if (openLandingHandoff({ handoff })) {
      return
    }

    useEditorStore.getState().hydrateDocument({
      document: handoff.document,
      garmentId: handoff.garmentId,
    })

    if (handoff.color) {
      useEditorStore.getState().applyBaseColor({ color: handoff.color })
    }

    if (handoff.neck || handoff.hem || handoff.sleeve) {
      useEditorStore.getState().setStructural({
        structural: {
          ...(handoff.neck ? { neck: handoff.neck } : {}),
          ...(handoff.hem ? { hem: handoff.hem } : {}),
          ...(handoff.sleeve ? { sleeve: handoff.sleeve } : {}),
        },
      })
    }
  }, [cloudId, remixId])

  useEffect(() => {
    if (!entryStep) {
      return
    }

    setCreateStep({ createStep: entryStep })
  }, [entryStep, setCreateStep])

  useEffect(() => {
    if (!entryGarment) {
      return
    }

    setGarmentId({ garmentId: entryGarment })
  }, [entryGarment, setGarmentId])

  useEffect(() => {
    if (!entryColor) {
      return
    }

    applyBaseColor({ color: entryColor })
  }, [applyBaseColor, entryColor])

  useEffect(() => {
    if (!entryNeck && !entryHem && !entrySleeve) {
      return
    }

    setStructural({
      structural: {
        ...(entryNeck ? { neck: entryNeck } : {}),
        ...(entryHem ? { hem: entryHem } : {}),
        ...(entrySleeve ? { sleeve: entrySleeve } : {}),
      },
    })
  }, [entryHem, entryNeck, entrySleeve, setStructural])

  useEffect(() => {
    // Compare with the store's current step, not this render's: the entry
    // effect above may have just applied ?step=, and a stale value here
    // made the two effects rewrite each other forever (frozen studio).
    const current = useEditorStore.getState().createStep

    if (search.step === current) {
      return
    }

    void navigate({
      to: '/create',
      search: (previous) => ({
        ...previous,
        step: current,
      }),
      // Each step the designer moves to is a history entry, so browser Back
      // returns to the previous step (the ?step= effect above applies it)
      // instead of leaving the studio. Filling in a missing step on entry
      // replaces, so Back from the first step still leaves.
      replace: search.step === undefined,
    })
  }, [createStep, navigate, search.step])

  // The guest draft opens once per visit, before anything saves over it.
  // `?step=` alone is not a fresh start: the URL carries it while designing,
  // so a reload skipped the draft and the autosave below then wrote the blank
  // garment over it (MVP pass, 8 Dec: reported by the design-tools pass).
  useEffect(() => {
    if (draftLoad.current !== 'idle') {
      return
    }

    draftLoad.current = 'loading'
    const reloaded = reloadedIntoStudio()

    void loadDraft()
      .then((draft) => {
        if (
          // The guest draft is shared by the browser; never into an account.
          useSessionStore.getState().status === 'signed-in' ||
          !draft ||
          // A design opened or asked for by the link, or the landing's
          // hand-off, is what this visit is about, not the old draft.
          landingHandoffApplied.current ||
          remixId ||
          cloudId ||
          // A reload is the same visit: the link's garment was applied the
          // first time, and the draft holds everything since. Skipping it
          // here put a blank garment over a guest's design (client review,
          // 21 Dec: the header says "Saved on this device").
          (!reloaded && (entryGarment || entryColor || entryNeck || entryHem || entrySleeve))
        ) {
          return
        }

        const step = useEditorStore.getState().createStep
        restoreGuestDraft({ draft })
        // Opening the draft keeps the step the link asked for.
        useEditorStore.getState().setCreateStep({ createStep: step })
      })
      .catch(() => {})
      .finally(() => {
        draftLoad.current = 'settled'
      })
  }, [cloudId, entryColor, entryGarment, entryHem, entryNeck, entrySleeve, remixId])

  useEffect(() => {
    let guestSavedRevision: number | null = null
    const interval = window.setInterval(() => {
      const state = useEditorStore.getState()

      // Cloud designs autosave to the account (S04 #173) with owner-scoped
      // recovery (S05 #174); the shared guest draft is for signed-out work.
      // Nothing is written until the draft has been read: a blank garment
      // saved first would replace it.
      if (state.cloud || useSessionStore.getState().status === 'signed-in' || draftLoad.current !== 'settled') {
        return
      }

      // The canonical document too, so a reload opens the same garment and marks.
      // The header says Saving… only for a change, not for every rewrite of the same draft.
      const changed = state.revision !== guestSavedRevision
      guestSavedRevision = state.revision

      if (changed) {
        useGuestSave.setState({ status: 'saving' })
      }

      void saveDraft(currentGuestDraft()).then((payload) => {
        if (payload === null) {
          useGuestSave.setState({ status: 'failed' })
        } else if (changed || useGuestSave.getState().status === 'failed') {
          useGuestSave.setState({ status: 'saved' })
        }
      })
      // Asked once a page load, so the browser does not clear the draft to free space.
      void askToKeepGuestStorage()
    }, 800)

    return () => {
      window.clearInterval(interval)
    }
  }, [])

  useEffect(() => {
    if (!remixId) {
      setRemixStatus('idle')
      setRemixTitle(null)
      return
    }

    let cancelled = false
    setRemixStatus('loading')

    void getDesign({ id: remixId })
      .then((design) => {
        if (cancelled) {
          return
        }

        const resolved = resolveFetchedLook({ failed: false, design })

        if (resolved.status === 'ready' && resolved.design) {
          useEditorStore.getState().loadDesign({ design: resolved.design })
          setRemixTitle(resolved.design.title)
          setRemixStatus('loaded')
          return
        }

        setRemixTitle(null)
        setRemixStatus(
          resolved.status === 'missing' ? 'missing' : 'error',
        )
      })
      .catch(() => {
        if (!cancelled) {
          setRemixTitle(null)
          setRemixStatus('error')
        }
      })

    return () => {
      cancelled = true
    }
  }, [remixId])

  // Try-on's rail shows wide, and on a phone too with the 11 Dec layout
  // (`STUDIO_LAYOUT`). Without it a phone shows the garment alone rather
  // than a figure with no way off; the figure stays saved with the design
  // (the share page wears it).
  useEffect(() => {
    useEditorStore.getState().setAvatarHidden({ hidden: !lgUp && !STUDIO_LAYOUT })
  }, [lgUp])

  // While the studio is wide its `lg:` classes apply from 768 px (`styles.css`).
  useLayoutEffect(() => {
    const root = document.documentElement
    root.toggleAttribute(STUDIO_WIDE_ATTRIBUTE, lgUp && STUDIO_LAYOUT)
    return () => root.removeAttribute(STUDIO_WIDE_ATTRIBUTE)
  }, [lgUp])

  // The lg studio grid starts below the header, however it wraps (#163).
  useLayoutEffect(() => {
    const section = sectionRef.current
    const header = headerRef.current

    if (!section || !header || typeof ResizeObserver === 'undefined') {
      return
    }

    const stage = stageRef.current

    const measure = () => {
      const box = section.getBoundingClientRect()
      const bottom = header.getBoundingClientRect().bottom - box.top
      section.style.setProperty(STUDIO_CHROME_BOTTOM_VAR, `${Math.ceil(bottom)}px`)
      // The site header is sticky above the section; fill only what is left.
      section.style.setProperty(STUDIO_TOP_VAR, `${Math.max(0, Math.round(box.top + window.scrollY))}px`)
      // Below lg the scene stops where the tools start, so they never cover the tee.
      // A camera bar riding the stage's bottom counts as tools: the tee is framed above it.
      const bar = stage?.querySelector('[data-stage-bar]')
      const floor = bar ? bar.getBoundingClientRect().top : stage?.getBoundingClientRect().bottom
      const tools = floor === undefined ? 0 : Math.max(0, box.bottom - floor)
      section.style.setProperty(STUDIO_TOOLS_HEIGHT_VAR, `${Math.floor(tools)}px`)
      // The phone's bar, for the pinned stage (`pinnedStageHeight`).
      const toolBar = section.querySelector<HTMLElement>('[data-studio-part="bar"]')
      if (toolBar) {
        section.style.setProperty(STUDIO_BAR_HEIGHT_VAR, `${Math.ceil(toolBar.getBoundingClientRect().height)}px`)
      }
    }
    const observer = new ResizeObserver(measure)
    observer.observe(section)
    observer.observe(header)
    if (stage) {
      observer.observe(stage)
    }
    measure()
    return () => {
      observer.disconnect()
    }
  }, [drawInFlow, createStep, lgUp])

  // On Preview & Publish the publish panel is pinned to the column's bottom
  // (`studioPhonePublishClass`). The column keeps its height as scroll
  // padding, so a button reached by keyboard scrolls clear of it, not under it.
  const singleScroll = showsShareRail({ step: createStep })
  useEffect(() => {
    const column = toolColumnRef.current
    const publish = publishRef.current

    if (!singleScroll || !column || !publish) {
      return
    }

    const pad = () => {
      // The open review sits in the flow (not pinned), so nothing to keep clear of.
      const pinned = getComputedStyle(publish).position === 'sticky'
      column.style.scrollPaddingBottom = pinned ? `${publish.offsetHeight + 8}px` : ''
    }
    pad()
    const observer = new ResizeObserver(pad)
    observer.observe(publish)
    return () => {
      observer.disconnect()
      column.style.scrollPaddingBottom = ''
    }
  }, [singleScroll])

  // Each step opens at the top of its panels: they are the same scrolling
  // boxes on every step, so without this the next step opened wherever the
  // last one was left (Color halfway down, Design at Layers).
  useLayoutEffect(() => {
    for (const box of [overlayRef, toolColumnRef, toolsRef, publishRef]) {
      if (box.current) {
        box.current.scrollTop = 0
      }
    }
  }, [createStep])

  // A new tool opens at the top of the panel too: after scrolling down to
  // History, Upload's controls were left scrolled out of sight (audit). The
  // stage is left alone, so the garment doesn't jump.
  useLayoutEffect(() => {
    for (const box of [toolColumnRef, toolsRef]) {
      if (box.current) {
        box.current.scrollTop = 0
      }
    }
  }, [designTool])

  // Nothing to edit: drawing here would reach no design and be lost.
  const cloudFailed = cloudStatus === 'missing' || cloudStatus === 'error' || cloudStatus === 'unsupported'
  const moodBoardShown = MOOD_BOARD && moodBoardOpen && cloudDesignId !== null && cloudStatus === 'loaded' && mode === 'design'
  const phoneViewToggle = mode === 'design' && canPaint && allowsDrawView({ step: createStep })
  // The phone's tool sheet: its resting height, or wherever it was dragged.
  const viewportHeight = typeof window === 'undefined' ? 800 : window.innerHeight
  const sheetRange = sheetHeightRange({ viewportHeight })
  const sheetValue = Math.min(sheetRange.max, Math.max(sheetRange.min, sheetHeight ?? restingSheetHeight({ viewportHeight })))
  // Its three stops (client review, 21 Dec): lowered, half and fully open.
  const stops = sheetStops({ viewportHeight })
  const sheetStop = sheetStopAt({ height: sheetValue, stops })
  // With the 11 Dec layout the stage is pinned instead, so the garment keeps its size from tool to tool.
  const pinned = STUDIO_LAYOUT && !lgUp && !drawInFlow && mode === 'design' && !cloudFailed
  // A phone's Publish step is one scroll that ends with Publish and Save
  // privately (client review, 21 Dec): the publish panel is drawn at the end
  // of the tools, not as a strip under them that scrolled on its own.
  const publishInTools = !lgUp && mode === 'design' && showsShareRail({ step: createStep })
  const sheetStyle: CSSProperties | undefined =
    !lgUp && !drawInFlow && !pinned && sheetHeight !== null ? { height: sheetValue, maxHeight: 'none' } : undefined

  return (
    <section
      ref={sectionRef}
      className={studioSectionClass({ drawInFlow })}
      // Where the stage starts at lg: past the rail, and past the panel while it is open.
      // Where it stops: short of the mood board while it is open, so the garment stays clear to drop on.
      style={
        {
          [STUDIO_LEFT_VAR]: panelOpen && !cloudFailed ? STUDIO_LEFT_OPEN : STUDIO_LEFT_FOLDED,
          [STUDIO_RIGHT_VAR]: lgUp && moodBoardShown ? STUDIO_RIGHT_BOARD : STUDIO_RIGHT_NONE,
        } as CSSProperties
      }
    >
      <div ref={overlayRef} className={studioOverlayClass({ drawInFlow })}>
        {adoptError ? (
          <p role="alert" className="px-4 pt-3 font-body text-sm text-flv-accent">
            {adoptError}
          </p>
        ) : null}
        {/*
          The studio bar (studio mode, 26 Nov): the site header is not shown
          here, and everything the bar holds is for designing. One row at lg:
          the way out, the name and save state; the steps; history and the
          step's buttons. Two short rows on a phone.
        */}
        <div ref={headerRef} className={studioHeaderClass()} data-studio-part="header">
          <div className={studioBarStartClass()}>
            <StudioHeading />
            {/* On a phone Save & exit is the way out (client review, 21 Dec): the row has room for one. */}
            <span className="contents max-sm:hidden">
              <StudioExit />
            </span>
            {/* On a phone the Garment panel says it instead: the row has no room (header overlap, 12 Dec). */}
            <BetaBadge className="max-sm:hidden" />
            {cloudStatus === 'loaded' ? <CloudTitle compact /> : null}
            {cloudStatus === 'loaded' ? <CloudSaveStatus /> : null}
            {/* A visible Save beside the state (client photo 1, 11 Dec); it still saves by itself. */}
            {cloudStatus === 'loaded' ? <SaveButton /> : null}
            {/* A guest's work is kept too, and they should know where (audit, 11 Dec). */}
            {AUTH_REQUIRED && !signedIn && !cloudId && !blank ? <GuestSaveStatus /> : null}
            {cloudStatus === 'loading' ? (
              <p className="font-body text-sm text-flv-muted">Opening your design…</p>
            ) : null}
          </div>
          {mode === 'design' && !cloudFailed ? (
            <div className={studioBarEndClass()}>
              {/* No steps to walk through: the rail opens any panel, and Publish is always one press away. */}
              <div className="ml-auto flex shrink-0 items-center gap-1 lg:col-start-3 lg:justify-self-end">
                {/* Every command by name: ⌘K, or this for anyone who doesn't know the key. */}
                <button
                  type="button"
                  aria-label="Search commands"
                  aria-keyshortcuts={IS_APPLE_KEYBOARD ? 'Meta+K' : 'Control+K'}
                  data-tip="Search commands"
                  data-shortcut={STUDIO_SHORTCUT.palette}
                  onClick={() => useCommandPalette.getState().setOpen({ open: true })}
                  // A phone's one-row bar has no room: search is under More in the tool bar there.
                  className="inline-flex min-h-11 min-w-11 items-center justify-center text-flv-muted hover:text-flv-accent max-sm:hidden"
                >
                  <Search aria-hidden className="size-4" />
                </button>
                {/* Colourways, when the design has any: the views switch between them. Phones have them on the camera bar. */}
                {lgUp ? <ColourwaySwitch /> : null}
                <UndoRedo />
                {/* Beside Publish at every step (client review, 21 Dec). */}
                {cloudStatus === 'loading' ? null : <SaveAndExitButton />}
                {showsShareRail({ step: createStep }) ? null : (
                  <Button
                    className="px-3! sm:px-4!"
                    onClick={() => {
                      setCreateStep({ createStep: 'share' })
                      setPanelOpen({ panelOpen: true })
                    }}
                  >
                    {HOUSE_COPY.publishOpen}
                  </Button>
                )}
              </div>
            </div>
          ) : null}
          <div className="flex basis-full flex-col gap-1 empty:hidden lg:col-span-3">
            {cloudStatus === 'loaded' ? <RemixCredit /> : null}
            {cloudStatus === 'loaded' ? <CloudSaveProblem /> : null}
            {cloudStatus === 'loaded' ? <RecoveryPrompt /> : null}
            {cloudStatus === 'loaded' && mode === 'design' ? <TemplateUpgradeBanner /> : null}
            {cloudFailed ? (
              <p role="alert" className="font-body text-sm text-flv-accent">
                {cloudStatus === 'missing'
                  ? 'This design is not available.'
                  : cloudStatus === 'unsupported'
                    ? 'This design uses a garment template this app cannot open.'
                    : 'This design could not open.'}{' '}
                <Link to="/studio" className="underline">
                  Back to My Studio
                </Link>
              </p>
            ) : null}
            {remixStatus === 'loading' ? (
              <p className="font-body text-sm text-flv-muted">
                {HOUSE_COPY.lookLoading}
              </p>
            ) : null}
            {remixStatus === 'loaded' && remixTitle ? (
              <p className="font-body text-xs tracking-[0.08em] text-flv-accent uppercase">
                {remixCaption({ title: remixTitle })}
              </p>
            ) : null}
            {remixStatus === 'missing' ? (
              <p className="font-body text-sm text-flv-muted">
                {HOUSE_COPY.lookGone} {HOUSE_COPY.studioOpen}
              </p>
            ) : null}
            {remixStatus === 'error' ? (
              <p className="font-body text-sm text-flv-muted">
                {HOUSE_COPY.lookFailed} {HOUSE_COPY.studioOpen}
              </p>
            ) : null}

          </div>
        </div>
        {lgUp && mode === 'design' && !cloudFailed ? (
          <div className={studioRailClass()}>
            <StudioRail variant="side" />
          </div>
        ) : null}
        {MoodBoard && moodBoardShown && cloudDesignId ? (
          <Suspense fallback={null}>
            <MoodBoard key={cloudDesignId} designId={cloudDesignId} />
          </Suspense>
        ) : null}
        {lgUp && mode === 'design' && showsPreviewRails({ step: createStep }) ? (
          <div className={studioCameraBarClass()}>
            <CameraPresetBar />
          </div>
        ) : null}
        {drawInFlow && !cloudFailed ? (
          <div className={studioPhoneDrawClass()} data-hint-anchor="garment draw">
            <div className="flex shrink-0 justify-center pb-2">
              <StudioViewToggle />
            </div>
            <div className="min-h-0 flex-1">
              <PaintCanvas layout="quad" />
            </div>
          </div>
        ) : (
          <div
            ref={stageRef}
            className={studioPhoneStageClass({ singleScroll: showsShareRail({ step: createStep }) })}
            style={pinned ? { flex: 'none', minHeight: '10rem', height: pinnedStageHeight({ sheet: sheetValue }) } : undefined}
            data-hint-keep-clear
            data-studio-part="stage"
          >
            {/*
              The camera views ride the bottom of the garment, as at lg, on
              every tool (15 Dec): the stage stops above them, so with them
              on Garment and Colour too the garment is the same size from
              tool to tool. Flat view / 3D view and the Draw note head the
              tool sheet instead of sitting over the stage, so the garment
              fills the stage (`PHONE_STAGE_FILL`) and nothing covers its hem.
            */}
            {/*
              One short row (client review, 21 Dec): Flat / 3D and the camera
              views together, so the garment gets the room the two rows took.
            */}
            {!lgUp && mode === 'design' ? (
              <div data-stage-bar className="pointer-events-auto absolute inset-x-2 bottom-2 flex flex-col items-center gap-1">
                {/* The design's colourways, when it has any: at lg they are in the studio bar. */}
                <ColourwaySwitch />
                <div
                  data-stage-row
                  className="flex max-w-full items-center gap-0.5 rounded-full border border-flv-line bg-flv-paper/92 p-0.5 shadow-sm"
                >
                  {phoneViewToggle && !drawInFlow ? (
                    <>
                      <StudioViewToggle compact />
                      <span aria-hidden className="mx-0.5 h-5 w-px shrink-0 bg-flv-line" />
                    </>
                  ) : null}
                  <CameraPresetBar compact note={false} />
                </div>
              </div>
            ) : null}
            {/* On a phone the publish column has no room to spare: Download image rides the stage. */}
            {!lgUp && mode === 'design' && showsShareRail({ step: createStep }) ? (
              <div className="pointer-events-auto absolute top-2 right-2">
                <DownloadImageButton />
              </div>
            ) : null}
          </div>
        )}
        {mode === 'design' && !cloudFailed ? (
          <div
            ref={toolColumnRef}
            className={studioToolColumnClass({
              open: panelOpen,
              singleScroll: showsShareRail({ step: createStep }),
            })}
          >
            {/*
              Below lg the tool sheet is a drawer (client review, 21 Dec): its
              handle drags it, and only the handle, between three stops, and a
              tap or Enter moves it up a stop (from the top, back to the
              lowest). The handle is 32 px tall, and its touch area reaches
              8 px past each edge: 48 px in all.
            */}
            {!lgUp && !drawInFlow ? (
              <Splitter
                label="Resize tools"
                orientation="horizontal"
                value={sheetValue}
                min={sheetRange.min}
                max={sheetRange.max}
                step={48}
                stops={pinned ? [stops.peek, stops.half, stops.full] : undefined}
                valueText={
                  sheetStop
                    ? `Tools ${SHEET_STOP_WORDS[sheetStop]}`
                    : `Tools ${Math.round((sheetValue / viewportHeight) * 100)}% of the screen`
                }
                onChange={({ value }) => {
                  setSheetHeight({ height: value })
                  const at = sheetStopAt({ height: value, stops })
                  if (at && at !== sheetStop) {
                    announce({ message: `Tools ${SHEET_STOP_WORDS[at]}` })
                  }
                }}
                onTap={
                  pinned
                    ? () => {
                        const next = nextSheetStop({ height: sheetValue, stops })
                        setSheetHeight({ height: stops[next] })
                        announce({ message: `Tools ${SHEET_STOP_WORDS[next]}` })
                      }
                    : undefined
                }
                fromDrag={({ start, dy }) => start - dy}
                className="pointer-events-auto relative z-10 h-8 shrink-0 bg-flv-paper before:absolute before:inset-x-0 before:-inset-y-2 before:content-['']"
              >
                <span
                  aria-hidden
                  data-drawer-handle
                  className="h-1.5 w-12 rounded-full bg-flv-muted transition-colors group-hover:bg-flv-accent group-focus-visible:bg-flv-accent group-active:bg-flv-accent"
                />
              </Splitter>
            ) : null}
            {/*
              Remove and the rest for what is picked ride beside the selection
              on the garment (client review, 21 Dec), as at lg. With no frame
              on screen (the garment turned away) the bar heads the panel.
            */}
            {pinned && canPaint && showsDualStudio({ step: createStep }) ? (
              <>
                <RidingSelectionActions />
                <SelectionActions className="mx-6 mb-1 self-center" />
              </>
            ) : null}
            <div
              ref={toolsRef}
              className={studioPhoneToolsClass({ drawInFlow, singleScroll: showsShareRail({ step: createStep }), pinned })}
              style={sheetStyle}
              data-hint-keep-clear
              data-studio-part="tools"
            >
              {/* Below lg the Draw note heads the tools, off the stage (15 Dec). Text's note is in its panel. */}
              {!lgUp && !drawInFlow ? <StageNote only="draw" line className="shrink-0" /> : null}
              {/* A garment tile's draft says so if its first save fails. */}
              <DesignStart fresh={Boolean(search.fresh)} />
              {/* A guest's blank first run has its own one line; the hints follow once something is on. */}
              {guestFirstRun ? <GuestFirstRun /> : null}
              {showsSilhouetteRail({ step: createStep }) ? (
                <SilhouetteSwitch />
              ) : null}
              {showsColorRail({ step: createStep }) ? (
                <ColorPatternPanel />
              ) : null}
              {showsStructureRail({ step: createStep }) &&
              (!isCanonicalGarment({ garmentId }) || shapeEditable || patternable) ? (
                // Folded away for a guest; a signed-in designer keeps them open.
                signedIn ? (
                  <StructureRail />
                ) : (
                  <AdvancedShape>
                    <StructureRail />
                  </AdvancedShape>
                )
              ) : null}
              {showsDesignRails({ step: createStep }) && canPaint ? (
                <>
                  {designTool === 'draw' ? <PaintToolbar tools="ink" /> : null}
                  {designTool === 'text' ? <PaintToolbar tools="text" /> : null}
                  {designTool === 'upload' ? <PaintToolbar tools="upload" /> : null}
                  {designTool === 'graphics' ? <GraphicLibrary /> : null}
                  {/*
                    The step bar's own panel slots (`studio-entries.ts`): each
                    file in components/editor/steps is its owner's to replace.
                    An advanced entry's panel opens with its "Advanced" tag.
                  */}
                  <StepSlot tool={designTool} />
                  {/* With Draw on, a mark tapped on the cloth still shows its controls; the slots have their own. */}
                  {(designTool === 'draw' && !selectedLayerId) || SLOT_TOOLS.has(designTool) ? null : <TechInspector />}
                </>
              ) : null}
              {/* The open tool's one tip, after its panel (12 Dec), so the panel's title and what it does come first. */}
              {/* With Draw picked on a first run, its tip shows too (client clip 2, 11 Dec). */}
              {guestFirstRun && designTool === 'draw' ? <StudioHint guest only="draw" /> : null}
              {/* Guests get the tips too (beginner audit, 10 Dec): only once an opened design has loaded. */}
              {!guestFirstRun && (cloudStatus === 'loaded' || (!cloudId && !signedIn)) ? <StudioHint guest={!signedIn} /> : null}
              {/* The guided first run (12 Dec): every panel ends with Next, in design order. One mounted button, so focus stays on it from panel to panel. */}
              <NextToolButton />
              {/* At lg they hold the column's foot instead (`studioLayersDockClass`). Below lg they follow Next. */}
              {/*
                Not on Edit sketch or Sewing pattern & pockets: those change the
                garment's cut and trims, not the marks on it, and Layers with
                "Start from a layout" under them read as part of those panels
                (client review, 21 Dec). At lg the dock is the column's foot, apart.
              */}
              {showsDesignRails({ step: createStep }) && canPaint && !lgUp && designTool !== 'sketch' && designTool !== 'trims' ? (
                <>
                  <LayerRail starters={!guestFirstRun} />
                  <HistoryPanel />
                </>
              ) : null}
              {showsDesignRails({ step: createStep }) && !canPaint ? (
                <div className={emptyStepClass()}>
                  <p className="font-body text-xs tracking-[0.14em] text-flv-accent uppercase">
                    {FLV_COPY.designEmptyTitle}
                  </p>
                  <p className="font-body text-sm text-flv-muted">
                    {FLV_COPY.designEmptyLead}
                  </p>
                </div>
              ) : null}
              {/* Try-on is a concept; on a phone it would push publishing off screen. */}
              {/* The design's note is publishing metadata, so it lives with publishing. */}
              {cloudStatus === 'loaded' && showsShareRail({ step: createStep }) ? (
                <div className={railFrameClass()}>
                  <CloudDescription />
                </div>
              ) : null}
              {/* Colourways are for voters, so they are set where publishing is (client review, 21 Dec). */}
              {showsShareRail({ step: createStep }) && isCanonicalGarment({ garmentId }) ? (
                <div className={railFrameClass()}>
                  <ColourwaysPanel />
                </div>
              ) : null}
              {(lgUp || STUDIO_LAYOUT) && showsPreviewRails({ step: createStep }) ? (
                <AvatarRail />
              ) : null}
              {/* With the 11 Dec layout off, a phone's figure picker stays off (it
                  would push publishing away), but the background shows: it is one
                  row and changes the stage you are looking at (client clip 14,
                  11 Dec). With the layout on, AvatarRail above carries Background
                  as one of its groups, so it isn't shown twice. */}
              {!lgUp && !STUDIO_LAYOUT && showsPreviewRails({ step: createStep }) ? (
                <section aria-label="Background" className={railFrameClass()}>
                  <h2 className={panelTitleClass()}>Background</h2>
                  <BackgroundChoice />
                </section>
              ) : null}
              {/*
                The downloads (a PNG of the look, the 3D model, the spec sheet,
                the pattern), signed in or not. They scroll with the tools: in
                the sticky publish panel below they made it taller than the
                window once the review opened, and it covered the tools.
              */}
              {lgUp && showsShareRail({ step: createStep }) ? <DownloadImage /> : null}
              {/* The garment's credit, out of the bar and at the foot of the tools. */}
              {mode === 'design' ? (
                <div className="px-1 pb-1">
                  <GownCredit garmentId={garmentId} />
                </div>
              ) : null}
              {/* On a phone's Publish step publishing ends the tools' one scroll (client review, 21 Dec). */}
              {publishInTools ? <div ref={setPublishSlot} className="contents" data-publish-slot /> : null}
            </div>
            {lgUp && showsDesignRails({ step: createStep }) && canPaint ? (
              <div className={studioLayersDockClass({ collapsed: layersDockFolded })} data-hint-keep-clear data-studio-part="layers">
                <button
                  type="button"
                  aria-expanded={!layersDockFolded}
                  aria-controls={layersDockId}
                  data-tip={layersDockFolded ? 'Show layers and history' : 'Fold layers and history away'}
                  onClick={toggleLayersDock}
                  className={studioLayersDockHeaderClass()}
                >
                  Layers & history
                  <ChevronDown aria-hidden className={cn('size-4 transition-transform', { '-rotate-90': layersDockFolded })} />
                </button>
                {layersDockFolded ? null : (
                  <div id={layersDockId} className={studioLayersDockBodyClass()}>
                    <LayerRail starters={!guestFirstRun} />
                    <HistoryPanel />
                  </div>
                )}
              </div>
            ) : null}
            <PublishPlace slot={publishInTools ? publishSlot : null}>
            <div
              ref={publishRef}
              className={publishInTools ? studioPhonePublishInToolsClass() : studioPhonePublishClass({ singleScroll: showsShareRail({ step: createStep }) })}
              // Under a pinned stage publishing shares the sheet with the tools above it, and leaves them room.
              style={pinned && !publishInTools ? { maxHeight: Math.round(sheetValue * 0.55) } : undefined}
              data-studio-part="publish"
              // On a phone it scrolls, and while the design saves (or is offline) its
              // buttons are disabled: a stop of its own keeps it in a keyboard's reach.
              {...(!lgUp && showsShareRail({ step: createStep }) ? { tabIndex: 0, role: 'group', 'aria-label': 'Publish panel' } : {})}
            >
              {publishError ? (
                <p className="font-body text-sm text-flv-muted">
                  {publishError}
                </p>
              ) : null}
              {enteredLabel ? (
                <p className="font-body text-xs tracking-[0.08em] text-flv-accent uppercase">
                  {enteredLabel}
                </p>
              ) : null}
              {showsShareRail({ step: createStep }) && cloudStatus === 'loaded' ? (
                <CloudPublish />
              ) : showsShareRail({ step: createStep }) && signedIn && search.fresh && !cloudId ? (
                <DraftPublish />
              ) : showsShareRail({ step: createStep }) && AUTH_REQUIRED && !signedIn ? (
                // A real call to action: on beta every guest ends up here, and a
                // trailing text link was easy to miss (MVP pass, 8 Dec).
                <section aria-label="Publish" className="flv-panel flex w-full flex-col gap-3 p-3" data-testid="guest-publish">
                  <h2 className={panelTitleClass()}>Publish</h2>
                  <ToolIntro tool="publish" />
                  <p className="font-body text-sm text-flv-ink">
                    Sign up to publish this design and collect votes. It saves to your account as you work.
                  </p>
                  <button type="button" className={buttonClass({ wide: true })} onClick={() => openSignUp({ reason: 'publish' })}>
                    Sign up to publish
                  </button>
                  <p className="font-body text-xs text-flv-muted">
                    No password: we email you a code. Your design comes with you.
                  </p>
                </section>
              ) : showsShareRail({ step: createStep }) ? (
                <PublishBar
                  publishing={publishing}
                  onPublish={async ({ design }) => {
                    setPublishError(null)
                    setPublishing(true)

                    try {
                      const created = await createDesign({ design })
                      useEditorStore.getState().publishLook({ design })
                      setEnteredLabel(HOUSE_COPY.entered)
                      await navigate({
                        to: '/vote',
                        search: { entered: created.id },
                      })
                    } catch {
                      setPublishError(
                        // Never the raw error ("Failed to fetch"): our own sentence.
                        HOUSE_COPY.publishFailed,
                      )
                    } finally {
                      setPublishing(false)
                    }
                  }}
                />
              ) : null}
            </div>
            </PublishPlace>
            {/*
              The Virtual shoot follows publishing: its chunk loads late, and
              mounted above the Publish button it pushed the button about
              560 px down under a press in progress, so the click missed
              (publish-review.spec, after the Publish step's options moved
              above publishing, 11 Dec).
            */}
            {VirtualShoot && lgUp && showsShareRail({ step: createStep }) ? (
              <div className="pointer-events-auto flex shrink-0 flex-col gap-2" data-studio-part="shoot">
                <Suspense fallback={null}>
                  <VirtualShoot />
                </Suspense>
              </div>
            ) : null}
            {/* Below lg the tools are a bar along the bottom: Colour, four tools and More. */}
            <div className={studioPhoneBarClass()} data-studio-part="bar">
              <StudioRail variant="bar" />
            </div>
          </div>
        ) : null}
      </div>
      {/*
        After the header and tools in the DOM so focus runs header →
        stepper → tools → panels → preview (#163); the overlay is z-20, so
        it still draws on top.
      */}
      {cloudFailed ? null : (
        <DualStudio>
          <AtelierScene>
            <PublishThumbnailSync />
          </AtelierScene>
        </DualStudio>
      )}
      <StudioAnnouncer />
      {/* Sign-up when it is worth something, never on arrival (client review, 21 Dec). */}
      {AUTH_REQUIRED && !signedIn ? <SignUpDialog /> : null}
      {AUTH_REQUIRED && !signedIn && !cloudId && mode === 'design' ? <KeepDesignPrompt /> : null}
      {mode === 'design' ? <CommandPalette /> : null}
      {mode === 'design' ? <StudioFileDrop /> : null}
    </section>
  )
}

/** Draws its children in `slot` when there is one (a portal), else where it stands. */
function PublishPlace({ slot, children }: { slot: HTMLElement | null; children: ReactNode }) {
  return slot ? createPortal(children, slot) : children
}
