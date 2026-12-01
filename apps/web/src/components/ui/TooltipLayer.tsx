import { useEffect, useRef, useState } from 'react'

/**
 * One tooltip for the whole studio (1 Dec). Any control with `data-tip`
 * shows it after a short hover, or at once when reached by keyboard, with
 * `data-shortcut` beside it ("Duplicate ⌘D"), so shortcuts are learnt by
 * using the app. It never carries anything the control's own name doesn't:
 * a phone has no hover, and screen readers read the name. The browser's own
 * `title` was slow, unstyled and never showed a shortcut.
 */
const HOVER_DELAY_MS = 350
const GAP = 8
const EDGE = 8

type Tip = { text: string; shortcut: string | null; left: number; top: number; below: boolean }

function tipTarget(node: EventTarget | null) {
  return node instanceof Element ? node.closest<HTMLElement>('[data-tip]') : null
}

export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null)
  const bubble = useRef<HTMLDivElement>(null)
  const timer = useRef(0)
  const anchor = useRef<HTMLElement | null>(null)

  useEffect(() => {
    function place(target: HTMLElement) {
      const text = target.dataset.tip?.trim()

      if (!text) {
        return
      }

      const box = target.getBoundingClientRect()
      // Above the control, or below it when there is no room at the top.
      const below = box.top < 48
      anchor.current = target
      setTip({
        text,
        shortcut: target.dataset.shortcut ?? null,
        left: box.left + box.width / 2,
        top: below ? box.bottom + GAP : box.top - GAP,
        below,
      })
    }

    function hide() {
      window.clearTimeout(timer.current)
      anchor.current = null
      setTip(null)
    }

    function onOver(event: PointerEvent) {
      if (event.pointerType !== 'mouse') {
        return
      }

      const target = tipTarget(event.target)

      if (!target || target === anchor.current) {
        return
      }

      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => place(target), tip ? 0 : HOVER_DELAY_MS)
    }

    function onOut(event: PointerEvent) {
      const target = tipTarget(event.target)

      if (target && !target.contains(event.relatedTarget as Node | null)) {
        hide()
      }
    }

    function onFocus(event: FocusEvent) {
      const target = tipTarget(event.target)

      if (target && target.matches(':focus-visible')) {
        window.clearTimeout(timer.current)
        place(target)
      }
    }

    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        hide()
      }
    }

    document.addEventListener('pointerover', onOver)
    document.addEventListener('pointerout', onOut)
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('focusin', onFocus)
    document.addEventListener('focusout', hide)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      window.clearTimeout(timer.current)
      document.removeEventListener('pointerover', onOver)
      document.removeEventListener('pointerout', onOut)
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('focusin', onFocus)
      document.removeEventListener('focusout', hide)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
    // `tip` only decides whether a move between controls waits again.
  }, [tip])

  // Kept on screen: measured once drawn, then nudged in from the edges.
  const [nudge, setNudge] = useState(0)
  useEffect(() => {
    const element = bubble.current

    if (!element || !tip) {
      setNudge(0)
      return
    }

    const box = element.getBoundingClientRect()
    const width = document.documentElement.clientWidth
    setNudge(box.left < EDGE ? EDGE - box.left : box.right > width - EDGE ? width - EDGE - box.right : 0)
  }, [tip])

  if (!tip) {
    return null
  }

  return (
    <div
      ref={bubble}
      aria-hidden
      data-tooltip
      className="pointer-events-none fixed z-[200] flex max-w-64 items-center gap-2 rounded-lg bg-flv-ink px-2.5 py-1.5 font-body text-xs leading-snug text-white shadow-[0_6px_20px_rgb(0_0_0/0.18)]"
      style={{
        left: tip.left + nudge,
        top: tip.top,
        transform: `translate(-50%, ${tip.below ? '0' : '-100%'})`,
      }}
    >
      <span>{tip.text}</span>
      {tip.shortcut ? <kbd className="rounded bg-white/15 px-1 font-body text-[11px] text-white/85">{tip.shortcut}</kbd> : null}
    </div>
  )
}
