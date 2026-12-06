/**
 * Illustrations for the guest CTAs on the public job and company listings
 * (12 Nov 2026): small inline SVGs, decorative only (`aria-hidden`), drawn
 * in the brand's colours.
 *
 * Their motion is gentle (transform/opacity keyframes in globals.css:
 * cta-float, cta-swing, cta-ping), and stops for people who ask for less
 * motion (`motion-reduce:animate-none`). Inside an SVG it's drawn by the
 * page's main thread, not the compositor, so it keeps still while a drawing
 * is off screen (MovingSvg). A part that moves never carries a `transform`
 * attribute itself (the animation would replace it), and takes
 * `transform-fill` so it turns or grows about its own box.
 */

import MovingSvg from '@/components/common/MovingSvg';

/** The brand palette (globals.css @theme), fixed here so each drawing stands alone */
const C = {
  primary: '#1e5caf',
  primaryDark: '#133d7a',
  primary50: '#f0f5fc',
  primary100: '#dce8f6',
  primary200: '#bcd3ef',
  accent: '#0ea5e9',
  accentDark: '#0369a1',
  accent100: '#e0f2fe',
  secondary: '#f5880a',
  secondary100: '#fef0d6',
  success: '#22c55e',
  successDark: '#16a34a',
  success100: '#dcfce7',
  rose: '#f43f5e',
  ink200: '#e2e8f0',
  ink300: '#cbd5e1',
  ink400: '#94a3b8',
  white: '#ffffff',
};

const FLOAT = 'animate-cta-float motion-reduce:animate-none';
const PING = 'animate-cta-ping transform-fill origin-center motion-reduce:animate-none';
const SWING = 'animate-cta-swing transform-fill origin-top motion-reduce:animate-none';

interface ArtProps {
  className?: string;
}

const svgProps = {
  'aria-hidden': true,
  focusable: false,
  xmlns: 'http://www.w3.org/2000/svg',
} as const;

/** A row on a little job board: a logo, a title and a line */
function JobRow({ y, logo, done }: { y: number; logo: string; done?: boolean }) {
  return (
    <g>
      <rect x="42" y={y} width="12" height="12" rx="3" fill={logo} />
      <rect x="58" y={y + 1.5} width="38" height="4" rx="2" fill={C.ink300} />
      <rect x="58" y={y + 8} width="24" height="3" rx="1.5" fill={C.ink200} />
      {done ? (
        <g>
          <circle cx="108" cy={y + 6} r="5" fill={C.success100} />
          <path
            d={`M105.6 ${y + 6.2} l1.7 1.7 3.2-3.4`}
            fill="none"
            stroke={C.successDark}
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      ) : (
        <rect x="102" y={y + 3} width="12" height="6" rx="3" fill={C.primary100} />
      )}
    </g>
  );
}

/** A bell in an orange badge, ringing, with a ping behind it (centred on cx, cy) */
function BellBadge({ cx, cy }: { cx: number; cy: number }) {
  return (
    <g transform={`translate(${cx} ${cy})`}>
      <circle r="13" fill={C.secondary} opacity="0.35" className={PING} />
      <circle r="13" fill={C.secondary} />
      <g className={SWING}>
        <path d="M-5.2 3.2 V-1.2 a5.2 5.2 0 0 1 10.4 0 V3.2 l1.8 2.3 H-7 Z" fill={C.white} />
        <circle cx="0" cy="7.4" r="1.7" fill={C.white} />
      </g>
    </g>
  );
}

/** Job alerts: a small job board that floats, with a bell ringing on it */
export function JobAlertsArt({ className }: ArtProps) {
  return (
    <MovingSvg viewBox="0 0 160 120" className={className} {...svgProps}>
      <circle cx="78" cy="64" r="50" fill={C.primary100} opacity="0.75" />
      <circle cx="134" cy="98" r="11" fill={C.accent100} />
      <circle cx="24" cy="30" r="7" fill={C.secondary100} />
      <circle cx="20" cy="94" r="4" fill={C.primary200} />
      <g className={FLOAT}>
        <rect x="37" y="34" width="88" height="70" rx="11" fill={C.primary} opacity="0.12" />
        <rect x="34" y="30" width="88" height="70" rx="11" fill={C.white} stroke={C.primary200} />
        <path d="M34 41 a11 11 0 0 1 11-11 h66 a11 11 0 0 1 11 11 v1 H34 Z" fill={C.primary50} />
        <circle cx="43" cy="36.5" r="1.8" fill={C.ink300} />
        <circle cx="49" cy="36.5" r="1.8" fill={C.ink300} />
        <circle cx="55" cy="36.5" r="1.8" fill={C.ink300} />
        <JobRow y={48} logo={C.primary} done />
        <JobRow y={65} logo={C.accent} />
        <JobRow y={82} logo={C.secondary} />
      </g>
      <BellBadge cx={120} cy={30} />
    </MovingSvg>
  );
}

/** Following companies: two office blocks that float, with a heart on them */
export function CompaniesArt({ className }: ArtProps) {
  const windows = (x0: number, y0: number, cols: number, rows: number) =>
    Array.from({ length: cols * rows }, (_, i) => (
      <rect
        key={i}
        x={x0 + (i % cols) * 9}
        y={y0 + Math.floor(i / cols) * 9}
        width="5"
        height="5"
        rx="1"
        fill={C.white}
        opacity="0.85"
      />
    ));
  return (
    <MovingSvg viewBox="0 0 160 120" className={className} {...svgProps}>
      <circle cx="80" cy="64" r="50" fill={C.primary100} opacity="0.75" />
      <circle cx="132" cy="98" r="11" fill={C.secondary100} />
      <circle cx="26" cy="32" r="7" fill={C.accent100} />
      <rect x="28" y="100" width="104" height="3" rx="1.5" fill={C.primary200} />
      <g className={FLOAT}>
        <rect x="46" y="38" width="36" height="62" rx="5" fill={C.primary} />
        {windows(52, 46, 3, 5)}
        <rect x="58" y="89" width="12" height="11" rx="2" fill={C.primaryDark} />
        <rect x="86" y="58" width="30" height="42" rx="5" fill={C.accent} />
        {windows(92, 66, 2, 3)}
        <rect x="97" y="90" width="9" height="10" rx="2" fill={C.accentDark} />
        <circle cx="38" cy="90" r="8" fill={C.success} />
        <rect x="37" y="94" width="2" height="7" rx="1" fill={C.successDark} />
      </g>
      <g transform="translate(120 32)">
        <circle r="13" fill={C.rose} opacity="0.3" className={PING} />
        <circle r="13" fill={C.rose} />
        <path
          d="M0 5.6 C-6.5 1.4 -6.8 -4.9 -3.2 -5.6 C-1.6 -5.9 -0.4 -4.9 0 -3.8 C0.4 -4.9 1.6 -5.9 3.2 -5.6 C6.8 -4.9 6.5 1.4 0 5.6 Z"
          fill={C.white}
        />
      </g>
    </MovingSvg>
  );
}

/** More results waiting: fanned job cards and a padlock coming open (for a dark background) */
export function UnlockArt({ className }: ArtProps) {
  return (
    <MovingSvg viewBox="0 0 200 140" className={className} {...svgProps}>
      <circle cx="100" cy="72" r="62" fill={C.white} opacity="0.08" />
      <circle cx="172" cy="24" r="4" fill={C.white} opacity="0.5" />
      <circle cx="24" cy="112" r="3" fill={C.white} opacity="0.45" />
      <circle cx="30" cy="34" r="2.5" fill={C.white} opacity="0.4" />
      <rect
        x="62"
        y="28"
        width="66"
        height="86"
        rx="11"
        fill={C.white}
        opacity="0.16"
        transform="rotate(-14 95 71)"
      />
      <rect
        x="62"
        y="28"
        width="66"
        height="86"
        rx="11"
        fill={C.white}
        opacity="0.28"
        transform="rotate(10 95 71)"
      />
      <g className={FLOAT}>
        <rect x="62" y="26" width="66" height="86" rx="11" fill={C.white} />
        <rect x="72" y="37" width="14" height="14" rx="4" fill={C.primary} />
        <rect x="91" y="39" width="27" height="4" rx="2" fill={C.ink300} />
        <rect x="91" y="46" width="18" height="3" rx="1.5" fill={C.ink200} />
        <rect x="72" y="60" width="46" height="4" rx="2" fill={C.primary100} />
        <rect x="72" y="69" width="38" height="4" rx="2" fill={C.primary100} />
        <rect x="72" y="78" width="42" height="4" rx="2" fill={C.primary100} />
        <rect x="72" y="92" width="24" height="9" rx="4.5" fill={C.accent} />
      </g>
      <g>
        <g className={FLOAT} style={{ animationDelay: '-1.4s' }}>
          <path
            d="M131 86 v-10 a12 12 0 0 1 24 0"
            fill="none"
            stroke={C.secondary100}
            strokeWidth="5.5"
            strokeLinecap="round"
          />
        </g>
        <rect x="124" y="84" width="42" height="34" rx="8" fill={C.secondary} />
        <circle cx="145" cy="98" r="4.2" fill={C.white} />
        <rect x="143.4" y="99" width="3.2" height="9" rx="1.6" fill={C.white} />
      </g>
    </MovingSvg>
  );
}

/** Premium: a profile card with a verified badge, and a rising line (for a dark background) */
export function PremiumArt({ className }: ArtProps) {
  return (
    <MovingSvg viewBox="0 0 120 96" className={className} {...svgProps}>
      <circle cx="60" cy="50" r="44" fill={C.white} opacity="0.07" />
      <rect
        x="12"
        y="22"
        width="74"
        height="56"
        rx="11"
        fill={C.white}
        opacity="0.14"
        stroke={C.white}
        strokeOpacity="0.28"
      />
      <circle cx="33" cy="43" r="11" fill={C.white} opacity="0.92" />
      <circle cx="33" cy="40" r="4" fill={C.primary200} />
      <path d="M25.5 50.5 a7.5 6 0 0 1 15 0 Z" fill={C.primary200} />
      <rect x="50" y="37" width="28" height="4" rx="2" fill={C.white} opacity="0.85" />
      <rect x="50" y="45" width="19" height="3" rx="1.5" fill={C.white} opacity="0.5" />
      <rect x="22" y="62" width="54" height="4" rx="2" fill={C.white} opacity="0.35" />
      <g transform="translate(42 52)">
        <circle r="6" fill={C.secondary} opacity="0.4" className={PING} />
        <circle r="6" fill={C.secondary} />
        <path
          d="M-2.6 0.2 l1.8 1.8 3.4-3.6"
          fill="none"
          stroke={C.white}
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      <g className={FLOAT}>
        <path
          d="M64 84 L78 70 L88 76 L106 52"
          fill="none"
          stroke={C.secondary}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M98 50 L108 49 L107 59 Z" fill={C.secondary} />
      </g>
    </MovingSvg>
  );
}

/** Pay: a stack of coins and a rupee coin, rising */
export function SalaryArt({ className }: ArtProps) {
  const coin = (cy: number) => (
    <g key={cy}>
      <rect x="18" y={cy} width="40" height="6" fill={C.successDark} />
      <ellipse cx="38" cy={cy + 6} rx="20" ry="5.5" fill={C.successDark} />
      <ellipse cx="38" cy={cy} rx="20" ry="5.5" fill={C.success} />
    </g>
  );
  return (
    <MovingSvg viewBox="0 0 96 80" className={className} {...svgProps}>
      <circle cx="48" cy="42" r="34" fill={C.success100} />
      {coin(60)}
      {coin(52)}
      {coin(44)}
      <g className={FLOAT}>
        <circle cx="66" cy="30" r="15" fill={C.successDark} />
        <circle cx="66" cy="28.5" r="15" fill={C.success} />
        <circle cx="66" cy="28.5" r="10.5" fill="none" stroke={C.white} strokeOpacity="0.5" />
        <path
          d="M61 22.5 h10 M61 26.5 h10 M64 22.5 c4.5 0 4.5 8 0 8 h-2 l6.5 6"
          fill="none"
          stroke={C.white}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M84 16 v-8 M80.5 11.5 L84 8 L87.5 11.5"
          fill="none"
          stroke={C.successDark}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </MovingSvg>
  );
}

/** How you work: a laptop with a home on its screen */
export function WorkModeArt({ className }: ArtProps) {
  return (
    <MovingSvg viewBox="0 0 96 80" className={className} {...svgProps}>
      <circle cx="48" cy="40" r="34" fill={C.accent100} />
      <rect x="20" y="18" width="56" height="38" rx="5" fill={C.accentDark} />
      <rect x="24" y="22" width="48" height="30" rx="3" fill={C.white} />
      <path d="M12 58 h72 l-5 6 a3 3 0 0 1 -2.4 1.2 H19.4 a3 3 0 0 1 -2.4 -1.2 Z" fill={C.ink400} />
      <rect x="40" y="58" width="16" height="2" rx="1" fill={C.ink300} />
      <g className={FLOAT}>
        <path
          d="M37 37 L48 28 L59 37"
          fill="none"
          stroke={C.primary}
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="40" y="36" width="16" height="11" rx="1.5" fill={C.primary} />
        <rect x="46" y="40" width="4" height="7" rx="1" fill={C.white} />
      </g>
      <circle cx="80" cy="18" r="6" fill={C.success} />
      <path
        d="M77.6 18.2 l1.7 1.7 3.2-3.4"
        fill="none"
        stroke={C.white}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </MovingSvg>
  );
}

/** Alerts: a big bell ringing in soft rings (for a coloured background) */
export function BellArt({ className }: ArtProps) {
  return (
    <MovingSvg viewBox="0 0 120 90" className={className} {...svgProps}>
      <circle cx="60" cy="46" r="40" fill={C.white} opacity="0.1" />
      <circle cx="60" cy="46" r="28" fill={C.white} opacity="0.14" className={PING} />
      <circle cx="60" cy="46" r="28" fill={C.white} opacity="0.16" />
      <g className={SWING}>
        <path d="M48 52 V41 a12 12 0 0 1 24 0 V52 l4 5 H44 Z" fill={C.white} />
        <circle cx="60" cy="61.5" r="3.6" fill={C.white} />
        <rect x="58" y="23" width="4" height="6" rx="2" fill={C.white} />
      </g>
      <circle cx="71" cy="33" r="5" fill={C.secondary} stroke={C.white} strokeWidth="2" />
      <circle cx="22" cy="22" r="3" fill={C.white} opacity="0.55" />
      <circle cx="100" cy="72" r="3.5" fill={C.white} opacity="0.45" />
      <circle cx="98" cy="20" r="2" fill={C.white} opacity="0.5" />
    </MovingSvg>
  );
}
