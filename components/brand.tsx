import type {CSSProperties} from 'react'

type BrandSize = 'sm' | 'md' | 'lg'

const SIZES: Record<BrandSize, { mark: number; radius: number; font: number; gap: number }> = {
  sm: { mark: 26, radius: 6, font: 14.5, gap: 7 },
  md: { mark: 34, radius: 7, font: 17, gap: 9 },
  lg: { mark: 40, radius: 9, font: 21, gap: 10 },
}

/** The logo's cats and MK letters, on the logo's own dark background so it works on light pages too. */
export function BrandMark({ size = 28, radius = 7 }: { size?: number; radius?: number }) {
  return <img className="brandmark" src="/brand/mark.webp" alt="" width={Math.round((size * 910) / 688)} height={size} style={{ borderRadius: radius }} />
}

/** The complete logo, for the home page and the sign-in screens. */
export function BrandFull() {
  return <img className="brandfull" src="/brand/logo.webp" alt="MK Gaming Supply" width={720} height={589} />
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
          MK <span className="brandpulse">Gaming Supply</span>
        </span>
      )}
    </>
  )
  if (href) {
    return (
      <a href={href} className={('brand ' + className).trim()} style={style} aria-label="MK Gaming Supply home">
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
