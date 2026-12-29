import type {CSSProperties} from 'react'

type BrandSize = 'sm' | 'md' | 'lg'

const SIZES: Record<BrandSize, { mark: number; radius: number; font: number; gap: number }> = {
  sm: { mark: 22, radius: 6, font: 14.5, gap: 7 },
  md: { mark: 28, radius: 7, font: 17, gap: 9 },
  lg: { mark: 34, radius: 9, font: 21, gap: 10 },
}

export const PULSE_PATH = 'M6 25h10l5-14 7 27 5-14h9'

export function BrandMark({ size = 28, radius = 7 }: { size?: number; radius?: number }) {
  const glyph = Math.round(size * 0.68)
  return (
    <span className="brandmark" style={{ width: size, height: size, borderRadius: radius }} aria-hidden="true">
      <svg viewBox="0 0 48 48" width={glyph} height={glyph} fill="none">
        <path d={PULSE_PATH} stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  )
}

export function BrandLogo({
  size = 'md',
  href,
  wordmark = true,
  className = '',
}: {
  size?: BrandSize
  href?: string
  wordmark?: boolean
  className?: string
}) {
  const s = SIZES[size]
  const style: CSSProperties = { fontSize: s.font, gap: s.gap }
  const content = (
    <>
      <BrandMark size={s.mark} radius={s.radius} />
      {wordmark && (
        <span className="brandword">
          Stock<span className="brandpulse">Pulse</span>
        </span>
      )}
    </>
  )
  if (href) {
    return (
      <a href={href} className={('brand ' + className).trim()} style={style} aria-label="StockPulse home">
        {content}
      </a>
    )
  }
  return (
    <span className={('brand ' + className).trim()} style={style}>
      {content}
    </span>
  )
}
