import { useId } from 'react';
import MovingSvg from '@/components/common/MovingSvg';
import { FLOAT, line, svgProps, Tick, type ArtProps } from '@/components/community/cards/art';

/**
 * The homepage's Community Feed drawing, light and calm (8 Dec 2026): the
 * feed with its search and filters, a
 * hiring post marked Open with its Show contact button, and a walk-in, on a
 * soft circle; one job group's message comes in from the side. In the feed
 * cards' style (components/community/cards/art.tsx).
 *
 * Only decoration (aria-hidden). The message moves gently, and keeps still
 * for people who ask for less motion and while off screen (MovingSvg).
 */
export default function CommunityFeedArt({ className }: ArtProps) {
  // Its shadow's id, safe inside url(#…) whatever useId's characters
  const shadow = `cfa${useId().replace(/[^\w-]/g, '')}-shadow`;
  return (
    <MovingSvg viewBox="0 0 440 360" className={className} {...svgProps}>
      <defs>
        <filter id={shadow} x="-25%" y="-20%" width="150%" height="145%">
          <feDropShadow dx="0" dy="12" stdDeviation="14" floodColor="#1e3a8a" floodOpacity="0.12" />
        </filter>
      </defs>

      {/* A soft circle behind */}
      <circle cx="232" cy="186" r="152" fill="#eaf2fc" />

      {/* The feed */}
      <rect
        x="108"
        y="34"
        width="250"
        height="300"
        rx="22"
        fill="#ffffff"
        stroke="#dbe6f4"
        filter={`url(#${shadow})`}
      />
      <path d="M108 56 a22 22 0 0 1 22-22 h206 a22 22 0 0 1 22 22 v28 H108 Z" fill="#1e5caf" />
      <circle cx="128" cy="50" r="3.5" fill="#34d399" />
      <rect x="137" y="46.5" width="56" height="7" rx="3.5" fill="#ffffff" opacity="0.95" />
      <rect x="124" y="60" width="182" height="17" rx="8.5" fill="#ffffff" />
      <circle cx="135.5" cy="68.5" r="3.8" stroke="#1e5caf" strokeWidth="1.7" {...line} />
      <path d="M138.4 71.4 L141.2 74.2" stroke="#1e5caf" strokeWidth="1.7" {...line} />
      <rect x="147" y="66" width="80" height="5" rx="2.5" fill="#cbd5e1" />
      <rect x="314" y="60" width="28" height="17" rx="7" fill="#ffffff" opacity="0.18" />
      <path
        d="M321 64.5 h14 M321 68.5 h14 M321 72.5 h14"
        stroke="#ffffff"
        strokeWidth="1.5"
        {...line}
      />

      {/* Quick filters: Walk-ins chosen */}
      <rect x="122" y="94" width="60" height="18" rx="9" fill="#1e5caf" />
      <rect x="133" y="100.5" width="38" height="5" rx="2.5" fill="#ffffff" opacity="0.95" />
      <rect x="188" y="94" width="50" height="18" rx="9" fill="#ffffff" stroke="#dbe6f4" />
      <circle cx="198.5" cy="103" r="2.6" fill="#e11d48" />
      <rect x="204" y="100.5" width="26" height="5" rx="2.5" fill="#94a3b8" />
      <rect x="244" y="94" width="46" height="18" rx="9" fill="#ffffff" stroke="#dbe6f4" />
      <rect x="254" y="100.5" width="26" height="5" rx="2.5" fill="#cbd5e1" />
      <rect x="296" y="94" width="46" height="18" rx="9" fill="#ffffff" stroke="#dbe6f4" />
      <rect x="306" y="100.5" width="26" height="5" rx="2.5" fill="#cbd5e1" />

      {/* A hiring post, Open, from the Hire Adda team */}
      <rect x="122" y="122" width="222" height="124" rx="14" fill="#ffffff" stroke="#e2e8f0" />
      <rect x="136" y="136" width="32" height="32" rx="10" fill="#1e5caf" />
      <rect
        x="143.5"
        y="146"
        width="17"
        height="13"
        rx="3"
        stroke="#ffffff"
        strokeWidth="2"
        {...line}
      />
      <path
        d="M148.5 146 v-2.2 a2 2 0 0 1 2-2 h3 a2 2 0 0 1 2 2 V146 M143.5 151.5 h17"
        stroke="#ffffff"
        strokeWidth="1.8"
        {...line}
      />
      <Tick cx={166} cy={165} r={6.5} fill="#16a34a" />
      <rect x="178" y="139" width="96" height="8" rx="4" fill="#1e293b" />
      <rect x="178" y="153" width="60" height="6" rx="3" fill="#94a3b8" />
      <rect x="284" y="136" width="46" height="18" rx="9" fill="#047857" />
      <circle cx="294" cy="145" r="3" fill="#6ee7b7" />
      <rect x="301" y="142.5" width="22" height="5" rx="2.5" fill="#ecfdf5" />
      <path d="M143 186 c-4-4.6 -6-7 -6-9.6 a6 6 0 0 1 12 0 c0 2.6 -2 5 -6 9.6 Z" fill="#e11d48" />
      <circle cx="143" cy="176.4" r="2" fill="#ffffff" />
      <rect x="154" y="175" width="56" height="6" rx="3" fill="#64748b" />
      <circle cx="228" cy="178" r="6" fill="#f5a524" />
      <path d="M225.6 175.6 h4.8 M225.6 178.2 h4.8" stroke="#7c4a03" strokeWidth="1.2" {...line} />
      <rect x="239" y="175" width="48" height="6" rx="3" fill="#64748b" />
      <rect x="136" y="194" width="194" height="5" rx="2.5" fill="#e2e8f0" />
      <rect x="136" y="204" width="156" height="5" rx="2.5" fill="#e2e8f0" />
      <rect x="136" y="218" width="110" height="22" rx="11" fill="#1e5caf" />
      <path
        d="M144.6 224.8 c0 4.4 3.6 8 8 8 l1.3-2 -2.7-1.5 -1.1 1.2 c-1.5-0.7 -2.7-1.9 -3.4-3.4 l1.2-1.1 -1.5-2.7 Z"
        fill="#ffffff"
      />
      <rect x="160" y="226.5" width="74" height="5" rx="2.5" fill="#ffffff" opacity="0.95" />
      <circle cx="262" cy="229" r="11" fill="#25d366" />
      <path
        d="M257.8 233.2 l0.8-2.8 a5 5 0 1 1 2 2 Z"
        stroke="#ffffff"
        strokeWidth="1.6"
        {...line}
      />
      <circle cx="290" cy="229" r="11" fill="#eaf2fc" />
      <rect
        x="284.5"
        y="224.8"
        width="11"
        height="8.4"
        rx="1.7"
        stroke="#1e5caf"
        strokeWidth="1.5"
        {...line}
      />
      <path d="M285 225.8 l5 3.7 5-3.7" stroke="#1e5caf" strokeWidth="1.5" {...line} />

      {/* A walk-in: its day, where, and the way there */}
      <rect x="122" y="256" width="222" height="66" rx="14" fill="#ffffff" stroke="#e2e8f0" />
      <rect x="136" y="268" width="32" height="38" rx="7" fill="#ffffff" stroke="#f5c79f" />
      <path d="M136 275 a7 7 0 0 1 7-7 h18 a7 7 0 0 1 7 7 v3 H136 Z" fill="#c2410c" />
      <path d="M144 265 v6 M160 265 v6" stroke="#7c2d12" strokeWidth="2.2" {...line} />
      <rect x="144" y="285" width="16" height="9" rx="2.5" fill="#7c2d12" />
      <rect x="147" y="297" width="10" height="4" rx="2" fill="#fdba74" />
      <rect x="180" y="271" width="92" height="7" rx="3.5" fill="#1e293b" />
      <rect x="180" y="284" width="118" height="5" rx="2.5" fill="#94a3b8" />
      <rect x="180" y="296" width="66" height="16" rx="8" fill="#fff1e0" stroke="#ffd9a0" />
      <ellipse cx="188.5" cy="302.6" rx="2" ry="2.9" fill="#c2410c" />
      <ellipse cx="193.6" cy="305.6" rx="2" ry="2.9" fill="#c2410c" />
      <rect x="200" y="301.5" width="38" height="5" rx="2.5" fill="#c2410c" opacity="0.8" />
      <circle cx="318" cy="290" r="11" fill="#eaf2fc" />
      <path
        d="M313.4 294.2 v-3.2 a2.8 2.8 0 0 1 2.8-2.8 h6.8 M320.4 285.2 l2.8 2.8 -2.8 2.8"
        stroke="#1e5caf"
        strokeWidth="1.7"
        {...line}
      />

      {/* A job group's message, coming into the feed */}
      <g className={FLOAT}>
        <path
          d="M46 150 h62 a12 12 0 0 1 12 12 v16 a12 12 0 0 1-12 12 H64 l-11 9 v-9 h-7 a12 12 0 0 1-12-12 v-16 a12 12 0 0 1 12-12 Z"
          fill="#25d366"
        />
        <rect x="44" y="162" width="13" height="13" rx="4" fill="#04291d" />
        <circle cx="50.5" cy="166.6" r="2.2" fill="#25d366" />
        <path
          d="M46.4 172.6 c0.9-2.1 2.4-2.8 4.1-2.8 s3.2 0.7 4.1 2.8"
          stroke="#25d366"
          strokeWidth="1.5"
          {...line}
        />
        <rect x="63" y="160" width="46" height="5" rx="2.5" fill="#04291d" />
        <rect x="63" y="169" width="34" height="4.5" rx="2.25" fill="#04291d" opacity="0.55" />
        <rect x="63" y="177" width="40" height="4.5" rx="2.25" fill="#04291d" opacity="0.55" />
        <circle cx="118" cy="151" r="9" fill="#ffffff" stroke="#25d366" strokeWidth="1.5" />
        <path
          d="M113.8 151.5 h7 M117.8 148.2 l3.4 3.3 -3.4 3.3"
          stroke="#128c7e"
          strokeWidth="1.7"
          {...line}
        />
      </g>
    </MovingSvg>
  );
}
