import { garmentCredit } from '../../lib/garments'

export function GownCredit({
  garmentId,
}: {
  garmentId?: string | null
}) {
  const credit = garmentCredit({ garmentId })

  if (!credit) {
    return null
  }

  return (
    <p className="font-body text-[10px] tracking-[0.08em] text-flv-muted uppercase lg:text-xs">
      {/* One box, not split over two lines: the licence goes to the next line whole instead. */}
      <a
        href={credit.href}
        rel="noopener noreferrer"
        target="_blank"
        className="inline-block hover:text-flv-accent"
      >
        {credit.label}
      </a>
      {/* The licence tag never splits: "CC BY / 4.0" read as two things (visual audit, 6 Dec). */}
      {' '}
      <span className="whitespace-nowrap">
        {'· '}
        <a
          href={credit.licenseHref}
          rel="license noopener noreferrer"
          target="_blank"
          className="hover:text-flv-accent"
        >
          {credit.license}
        </a>
      </span>
    </p>
  )
}
