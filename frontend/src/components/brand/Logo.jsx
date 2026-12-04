import Link from 'next/link';

/**
 * Serviqo logo: leaf-and-figure mark + "Servi" (green-800) "qo" (green-500).
 * The wordmark is always Latin and LTR, in every language.
 * reversed: for dark-green surfaces (footer, CTA bands).
 */
export default function Logo({ href = '/', reversed = false, className = 'h-8 sm:h-11 lg:h-[52px]', label = 'Serviqo home' }) {
  const ink = reversed ? '#ffffff' : 'var(--green-800)';
  const leaf = reversed ? 'var(--green-400)' : 'var(--green-500)';
  const svg = (
    <svg viewBox="0 0 470 132" className={`${className} w-auto`} role="img" aria-label="Serviqo" dir="ltr" style={{ direction: 'ltr' }}>
      <image
        href={reversed ? '/brand/logo-mark-reversed.png' : '/brand/logo-mark.png'}
        x="0"
        y="2"
        width="124"
        height="128"
        preserveAspectRatio="xMidYMid meet"
      />
      <text
        x="140"
        y="94"
        textLength="322"
        lengthAdjust="spacingAndGlyphs"
        style={{ fontFamily: 'var(--font-sans)', fontWeight: 700, fontSize: 92, letterSpacing: '-1px' }}
      >
        <tspan fill={ink}>Servi</tspan>
        <tspan fill={leaf}>qo</tspan>
      </text>
    </svg>
  );

  if (!href) return <span className="inline-flex items-center">{svg}</span>;
  return (
    <Link href={href} aria-label={label} className="inline-flex shrink-0 items-center rounded-lg">
      {svg}
    </Link>
  );
}

/** Mark only — avatars, empty states, loaders. */
export function LogoMark({ className = 'h-10 w-10', reversed = false }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={reversed ? '/brand/logo-mark-reversed.png' : '/brand/logo-mark.png'}
      alt=""
      width={88}
      height={90}
      className={`${className} object-contain`}
    />
  );
}
