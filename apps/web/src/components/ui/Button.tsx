import { ArrowRight } from 'lucide-react'
import type { ButtonHTMLAttributes } from 'react'

import { cn } from '../../lib/cn'

/**
 * The site's one button style (docs/ux-review-2026-11-26.md, #4): a rounded
 * pill in sentence case, at least 44px tall. Don't hand-roll `flv-cta`,
 * square outlines or uppercase tracked labels for an action.
 *
 * - `primary`: the one main action on a screen (red gradient).
 * - `secondary`: every other action (white, outlined).
 * - `danger`: an action that destroys or takes something down (unpublish,
 *   delete); outlined in red, so the red fill stays for the main action.
 * - `quiet`: a low-key text action (Cancel, Use a different email).
 *
 * The class works on links too, so a link that looks like a button stays a
 * link: `<Link to="/" className={buttonClass()}>`.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger'

/** `md` (44px) everywhere; `lg` (56px) for a page's headline call to action. */
export type ButtonSize = 'md' | 'lg'

export function buttonClass({
  variant = 'primary',
  wide = false,
  size = 'md',
}: {
  variant?: ButtonVariant
  wide?: boolean
  size?: ButtonSize
} = {}) {
  return cn(
    'inline-flex items-center justify-center gap-2 rounded-full font-body font-medium transition-[filter,border-color,color,background-color,transform] duration-150 select-none active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50 disabled:active:translate-y-0',
    {
      'min-h-11 px-5 text-sm': size === 'md',
      'min-h-14 px-7 text-base': size === 'lg',
      'flv-cta': variant === 'primary',
      'border border-flv-line bg-white text-flv-ink hover:border-flv-ink active:bg-flv-soft': variant === 'secondary',
      'border border-flv-accent/50 bg-white text-flv-accent hover:border-flv-accent active:bg-flv-soft': variant === 'danger',
      'text-flv-muted underline-offset-4 hover:text-flv-ink hover:underline': variant === 'quiet',
      'w-full': wide,
    },
  )
}

/**
 * The one chip: a filter or a pick from a small set (`aria-pressed`). Same
 * 44px height and pill shape as the buttons; chosen reads as filled ink, so
 * the red stays for the primary action.
 */
/**
 * A chip in the orange accent (client mockup, 11 Dec: "Compare two" on
 * Vote): a filled tint with orange words, `flv-flare-ink` so they read at
 * 4.5:1 on the tint. For one way in on a page, not for every choice.
 */
export function flareChipClass() {
  return 'inline-flex min-h-11 items-center justify-center rounded-full border border-flv-flare/40 bg-flv-flare/10 px-4 font-body text-sm font-semibold text-flv-flare-ink transition-colors duration-150 hover:border-flv-flare-ink hover:bg-flv-flare/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flv-flare-ink'
}

export function chipClass({ selected = false }: { selected?: boolean } = {}) {
  return cn(
    'inline-flex min-h-11 items-center justify-center rounded-full border px-4 font-body text-sm transition-[border-color,color,background-color] duration-150 disabled:cursor-not-allowed disabled:opacity-50',
    {
      'border-flv-ink bg-flv-ink text-white': selected,
      'border-flv-line bg-white text-flv-ink hover:border-flv-ink': !selected,
    },
  )
}

export function Button({
  variant,
  wide,
  size,
  arrow = false,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  wide?: boolean
  size?: ButtonSize
  arrow?: boolean
}) {
  return (
    <button type="button" {...props} className={cn(buttonClass({ variant, wide, size }), className)}>
      {children}
      {arrow ? <ArrowRight aria-hidden className="size-4" /> : null}
    </button>
  )
}
