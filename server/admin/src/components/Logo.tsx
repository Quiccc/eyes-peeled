import { useId } from 'react';

/** The app's mark (mobile/assets/logo/icon.svg): an orange tile with the peeled eye, tilted on its darker edge. */
export function Logo({ size = 40 }: { size?: number }) {
  const clip = useId();
  return (
    <span className="logo" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 120 120" width={size} height={size}>
        <defs>
          <clipPath id={clip}>
            <rect width="120" height="120" rx="28" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clip})`}>
          <rect width="120" height="120" fill="#FF8A00" />
          <path
            d="M60 60L160 60L152.4 98.3ZM60 60L130.7 130.7L98.3 152.4ZM60 60L60 160L21.7 152.4ZM60 60L-10.7 130.7L-32.4 98.3ZM60 60L-40 60L-32.4 21.7ZM60 60L-10.7 -10.7L21.7 -32.4ZM60 60L60 -40L98.3 -32.4ZM60 60L130.7 -10.7L152.4 21.7Z"
            fill="#FFA733"
          />
          <circle cx="63" cy="75" r="36" fill="#B35500" />
          <circle cx="60" cy="68" r="36" fill="#FFFFFF" stroke="#2B2118" strokeWidth="6" />
          <circle cx="66" cy="62" r="17" fill="#2D9CDB" stroke="#2B2118" strokeWidth="4" />
          <circle cx="66" cy="62" r="8" fill="#2B2118" />
          <circle cx="61" cy="57" r="4" fill="#FFFFFF" />
          <path d="M44 84Q62 98 80 84" fill="none" stroke="#2B2118" strokeWidth="5" strokeLinecap="round" />
          <path d="M36 28Q54 14 72 22" fill="none" stroke="#2B2118" strokeWidth="7" strokeLinecap="round" />
          <path d="M98 14l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill="#FFC83D" stroke="#2B2118" strokeWidth="2.5" strokeLinejoin="round" />
        </g>
      </svg>
    </span>
  );
}
