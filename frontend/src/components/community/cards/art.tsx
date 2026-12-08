/**
 * The drawings on the community feed's cards (docs/community-feed/PLAN.md
 * 5.1). They're only decoration. Each is made for its card's gradient
 * (lib/community/card-looks.ts), and all are the same size but Premium's.
 *
 * They move gently with the site's own card animations (globals.css), and
 * stay still for people who ask for less motion, and while they're off
 * screen (MovingSvg). A part that moves never carries a `transform` of its
 * own, which the animation would replace.
 */

import MovingSvg from '@/components/common/MovingSvg';

/** The float is shared with the homepage's Community Feed drawing */
export const FLOAT = 'animate-cta-float motion-reduce:animate-none';
const PING = 'animate-cta-ping transform-fill origin-center motion-reduce:animate-none';
const SWING = 'animate-cta-swing transform-fill origin-top motion-reduce:animate-none';

export interface ArtProps {
  className?: string;
}

export const svgProps = {
  'aria-hidden': true,
  focusable: false,
  xmlns: 'http://www.w3.org/2000/svg',
} as const;

export const line = {
  fill: 'none',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

/** A round badge with a tick */
export function Tick({ cx, cy, r, fill }: { cx: number; cy: number; r: number; fill: string }) {
  return (
    <g transform={`translate(${cx} ${cy}) scale(${r / 8})`}>
      <circle r="8" fill={fill} />
      <path d="M-3.4 0.3 l2.3 2.3 4.5-4.8" stroke="#ffffff" strokeWidth="2" {...line} />
    </g>
  );
}

/** A person's head and shoulders in a circle */
function Person({
  cx,
  cy,
  r,
  back,
  fill,
}: {
  cx: number;
  cy: number;
  r: number;
  back: string;
  fill: string;
}) {
  return (
    <g transform={`translate(${cx} ${cy}) scale(${r / 10})`}>
      <circle r="10" fill={back} />
      <circle cy="-2.4" r="3.6" fill={fill} />
      <path d="M-6.4 7.7 C-6 3.6 -3 2.4 0 2.4 S6 3.6 6.4 7.7 A10 10 0 0 1 -6.4 7.7 Z" fill={fill} />
    </g>
  );
}

/** Jobs by email: a job card coming out of an envelope, with a ringing bell */
export function AlertsArt({ className }: ArtProps) {
  return (
    <MovingSvg viewBox="0 0 120 100" className={className} {...svgProps}>
      <circle cx="58" cy="54" r="43" fill="#a9c9ee" opacity="0.45" />
      <circle cx="14" cy="30" r="4" fill="#f5880a" opacity="0.5" />
      <circle cx="108" cy="80" r="6" fill="#0ea5e9" opacity="0.3" />
      <path
        d="M22 52 L54.5 30 a6 6 0 0 1 7 0 L94 52 V84 a6 6 0 0 1-6 6 H28 a6 6 0 0 1-6-6 Z"
        fill="#133d7a"
      />
      <g className={FLOAT}>
        <rect x="33" y="19" width="50" height="66" rx="6" fill="#ffffff" stroke="#a9c9ee" />
        <rect x="39" y="26" width="11" height="11" rx="3" fill="#1e5caf" />
        <rect x="54" y="27" width="23" height="4" rx="2" fill="#64748b" />
        <rect x="54" y="34" width="15" height="3" rx="1.5" fill="#cbd5e1" />
        <rect x="39" y="43" width="38" height="3" rx="1.5" fill="#dce8f6" />
        <rect x="39" y="49" width="30" height="3" rx="1.5" fill="#dce8f6" />
        <rect x="39" y="56" width="18" height="6" rx="3" fill="#dcfce7" />
      </g>
      <path
        d="M22 53 L51 72.5 a12.5 12.5 0 0 0 14 0 L94 53 V84 a6 6 0 0 1-6 6 H28 a6 6 0 0 1-6-6 Z"
        fill="#1e5caf"
      />
      <path d="M26 86.5 L47 70.5 M90 86.5 L69 70.5" stroke="#6ba0dc" strokeWidth="2" {...line} />
      <g transform="translate(91 27)">
        <circle r="13" fill="#f5880a" opacity="0.35" className={PING} />
        <circle r="13" fill="#f5880a" stroke="#ffffff" strokeWidth="2" />
        <g className={SWING}>
          <path d="M-5 3 V-1 a5 5 0 0 1 10 0 V3 l1.7 2.2 H-6.7 Z" fill="#ffffff" />
          <circle cy="7" r="1.6" fill="#ffffff" />
        </g>
      </g>
    </MovingSvg>
  );
}

/** Premium: one profile lifted above the others, with a crown (for its dark card) */
export function StandOutArt({ className }: ArtProps) {
  const other = (x: number) => (
    <g key={x} opacity="0.32">
      <rect x={x} y="44" width="42" height="54" rx="8" fill="#ffffff" opacity="0.55" />
      <circle cx={x + 21} cy="60" r="8" fill="#ffffff" />
      <rect x={x + 9} y="75" width="24" height="3.5" rx="1.75" fill="#ffffff" />
      <rect x={x + 13} y="83" width="16" height="3" rx="1.5" fill="#ffffff" />
    </g>
  );
  return (
    <MovingSvg viewBox="0 0 160 116" className={className} {...svgProps}>
      <circle cx="80" cy="60" r="54" fill="#ffffff" opacity="0.07" />
      <circle cx="80" cy="60" r="40" fill="#f5880a" opacity="0.14" />
      {other(8)}
      {other(110)}
      <g className={FLOAT}>
        <rect x="49" y="27" width="62" height="80" rx="11" fill="#ffffff" />
        <path d="M49 38 a11 11 0 0 1 11-11 h40 a11 11 0 0 1 11 11 v9 H49 Z" fill="#dce8f6" />
        <Person cx={80} cy={50} r={14} back="#bcd3ef" fill="#1e5caf" />
        <circle cx="80" cy="50" r="14" stroke="#ffffff" strokeWidth="2.5" {...line} />
        <Tick cx={91} cy={60} r={5.5} fill="#16a34a" />
        <rect x="61" y="71" width="38" height="4.5" rx="2.25" fill="#334155" />
        <rect x="67" y="79" width="26" height="3.5" rx="1.75" fill="#cbd5e1" />
        <rect x="59" y="90" width="42" height="9" rx="4.5" fill="#f5880a" />
        <path
          d="M68 23 L65 9.5 L73 14.5 L80 5.5 L87 14.5 L95 9.5 L92 23 Z"
          fill="#f5880a"
          stroke="#ffd9a0"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <circle cx="80" cy="17.5" r="2" fill="#ffffff" />
      </g>
      <path
        d="M54 16 l-6-5 M50 25 l-8-1 M106 16 l6-5 M110 25 l8-1"
        stroke="#ffd9a0"
        strokeWidth="2"
        opacity="0.8"
        {...line}
      />
    </MovingSvg>
  );
}

/** The resume builder: a finished resume, and the pencil that's writing it */
export function ResumeArt({ className }: ArtProps) {
  return (
    <MovingSvg viewBox="0 0 120 100" className={className} {...svgProps}>
      <circle cx="60" cy="52" r="43" fill="#b9b2f5" opacity="0.4" />
      <circle cx="15" cy="72" r="5" fill="#38bdf8" opacity="0.4" />
      <rect x="34" y="14" width="54" height="76" rx="7" fill="#4338ca" opacity="0.18" />
      <rect x="29" y="10" width="54" height="76" rx="7" fill="#ffffff" stroke="#c9c4f7" />
      <path d="M29 17 a7 7 0 0 1 7-7 h40 a7 7 0 0 1 7 7 v17 H29 Z" fill="#4f46e5" />
      <Person cx={42} cy={24} r={8} back="#e0e7ff" fill="#4338ca" />
      <rect x="54" y="18" width="23" height="4" rx="2" fill="#ffffff" />
      <rect x="54" y="26" width="16" height="3" rx="1.5" fill="#c7d2fe" />
      <rect x="36" y="41" width="15" height="3.5" rx="1.75" fill="#6366f1" />
      <rect x="36" y="48" width="40" height="3" rx="1.5" fill="#e2e8f0" />
      <rect x="36" y="54" width="34" height="3" rx="1.5" fill="#e2e8f0" />
      <rect x="36" y="63" width="15" height="3.5" rx="1.75" fill="#6366f1" />
      <rect x="36" y="71" width="13" height="7" rx="3.5" fill="#e0e7ff" />
      <rect x="52" y="71" width="17" height="7" rx="3.5" fill="#e0e7ff" />
      <g className={FLOAT}>
        <g transform="rotate(42 88 62)">
          <rect x="83.5" y="38" width="9" height="34" fill="#f5880a" />
          <rect x="86.5" y="38" width="3" height="34" fill="#ffb454" />
          <rect x="83.5" y="35" width="9" height="4" fill="#cbd5e1" />
          <path d="M83.5 35 v-3 a4.5 4.5 0 0 1 9 0 v3 Z" fill="#f472b6" />
          <path d="M83.5 72 L88 82 L92.5 72 Z" fill="#fde7c7" />
          <path d="M86.4 78.4 L88 82 L89.6 78.4 Z" fill="#1e293b" />
        </g>
      </g>
      <Tick cx={85} cy={15} r={9} fill="#16a34a" />
    </MovingSvg>
  );
}

/** Open jobs: a briefcase with job cards in it, and a magnifying glass (for its dark card) */
export function OpenJobsArt({ className }: ArtProps) {
  return (
    <MovingSvg viewBox="0 0 120 100" className={className} {...svgProps}>
      <circle cx="58" cy="54" r="43" fill="#ffffff" opacity="0.1" />
      <circle cx="108" cy="24" r="4" fill="#f5880a" opacity="0.8" />
      <circle cx="10" cy="62" r="3" fill="#ffffff" opacity="0.5" />
      <g className={FLOAT}>
        <rect
          x="25"
          y="16"
          width="30"
          height="44"
          rx="5"
          fill="#bae6fd"
          transform="rotate(-9 40 38)"
        />
        <rect
          x="62"
          y="16"
          width="30"
          height="44"
          rx="5"
          fill="#ffd9a0"
          transform="rotate(9 77 38)"
        />
        <rect x="40" y="11" width="36" height="50" rx="5" fill="#ffffff" />
        <rect x="46" y="18" width="10" height="10" rx="3" fill="#1e5caf" />
        <rect x="59" y="19" width="12" height="3.5" rx="1.75" fill="#64748b" />
        <rect x="59" y="25" width="8" height="3" rx="1.5" fill="#cbd5e1" />
        <rect x="46" y="33" width="24" height="3" rx="1.5" fill="#dce8f6" />
        <rect x="46" y="39" width="19" height="3" rx="1.5" fill="#dce8f6" />
      </g>
      <rect x="16" y="50" width="84" height="40" rx="8" fill="#f5880a" />
      <path d="M16 58 a8 8 0 0 1 8-8 h68 a8 8 0 0 1 8 8 v6 c-26 9 -58 9 -84 0 Z" fill="#ffa63d" />
      <rect x="52" y="62" width="12" height="10" rx="3" fill="#ffffff" />
      <g transform="translate(92 74)">
        <path d="M8 8 L17 17" stroke="#e0f2fe" strokeWidth="6" {...line} />
        <circle r="13" fill="#0b3b6f" stroke="#e0f2fe" strokeWidth="4" />
        <path d="M-5.5 -1 a6 6 0 0 1 6 -5" stroke="#7dd3fc" strokeWidth="2.4" {...line} />
      </g>
    </MovingSvg>
  );
}

/** What's popular: a hashtag, a place and a rising chart */
export function PopularArt({ className }: ArtProps) {
  return (
    <MovingSvg viewBox="0 0 120 100" className={className} {...svgProps}>
      <circle cx="60" cy="54" r="42" fill="#bcd3ef" opacity="0.4" />
      <circle cx="104" cy="20" r="4" fill="#f5880a" opacity="0.5" />
      <rect x="20" y="30" width="80" height="58" rx="9" fill="#ffffff" stroke="#bcd3ef" />
      <rect x="30" y="66" width="10" height="13" rx="2.5" fill="#bcd3ef" />
      <rect x="46" y="58" width="10" height="21" rx="2.5" fill="#7fadde" />
      <rect x="62" y="50" width="10" height="29" rx="2.5" fill="#3f7bc8" />
      <rect x="78" y="41" width="10" height="38" rx="2.5" fill="#1e5caf" />
      <g className={FLOAT}>
        <path d="M30 54 L50 45 L64 38 L86 22" stroke="#f5880a" strokeWidth="3.5" {...line} />
        <path d="M78 19.5 L89.5 18 L87 29.5 Z" fill="#f5880a" />
      </g>
      <g transform="translate(27 25)">
        <rect
          x="-13"
          y="-13"
          width="26"
          height="26"
          rx="8"
          fill="#4338ca"
          stroke="#ffffff"
          strokeWidth="2"
        />
        <path
          d="M-1.6 -6 L-3.8 6 M4.4 -6 L2.2 6 M-6 -2.4 H6.6 M-6.6 2.4 H6"
          stroke="#ffffff"
          strokeWidth="2"
          {...line}
        />
      </g>
      <g className={FLOAT} style={{ animationDelay: '-2.2s' }}>
        <path
          d="M103 88 c-7-8 -10-12 -10-17 a10 10 0 0 1 20 0 c0 5 -3 9 -10 17 Z"
          fill="#e11d48"
          stroke="#ffffff"
          strokeWidth="1.5"
        />
        <circle cx="103" cy="71" r="3.8" fill="#ffffff" />
      </g>
    </MovingSvg>
  );
}

/** Spotting a fake job: a shield in front of a job with a warning on it */
export function FakeJobsArt({ className }: ArtProps) {
  return (
    <MovingSvg viewBox="0 0 120 100" className={className} {...svgProps}>
      <circle cx="60" cy="53" r="43" fill="#fbb6a6" opacity="0.4" />
      <circle cx="13" cy="34" r="4" fill="#f5880a" opacity="0.55" />
      <g transform="rotate(-7 48 50)">
        <rect x="22" y="14" width="52" height="68" rx="7" fill="#ffffff" stroke="#f3c3bb" />
        <rect x="29" y="22" width="12" height="12" rx="3.5" fill="#fca5a5" />
        <rect x="45" y="23" width="22" height="4" rx="2" fill="#94a3b8" />
        <rect x="45" y="30" width="15" height="3" rx="1.5" fill="#cbd5e1" />
        <rect x="29" y="41" width="38" height="3" rx="1.5" fill="#e2e8f0" />
        <rect x="29" y="47" width="31" height="3" rx="1.5" fill="#e2e8f0" />
        <rect x="29" y="56" width="38" height="13" rx="4" fill="#fee2e2" />
        <path
          d="M35 59.5 h7 M35 62.5 h7 M37 59.5 c3.4 0 3.4 4.6 0 4.6 h-1.4 l4.2 3"
          stroke="#b42318"
          strokeWidth="1.2"
          {...line}
        />
        <rect x="47" y="61" width="15" height="3" rx="1.5" fill="#f87171" />
      </g>
      <g className={FLOAT}>
        <path
          d="M82 36 c8 5 14 6.5 21 7 c0 22 -5 35 -21 43 c-16 -8 -21 -21 -21 -43 c7 -0.5 13 -2 21 -7 Z"
          fill="#b42318"
          stroke="#ffffff"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <path d="M82 41.5 c6 3.5 10.5 4.8 16 5.4 c-0.3 17 -4.5 26.6 -16 33.1 Z" fill="#8f1a12" />
        <path d="M82 53 v13" stroke="#ffffff" strokeWidth="4.5" {...line} />
        <circle cx="82" cy="73.5" r="2.7" fill="#ffffff" />
      </g>
    </MovingSvg>
  );
}

/** The WhatsApp channel: new messages arriving on a phone (for its dark card) */
export function ChannelArt({ className }: ArtProps) {
  return (
    <MovingSvg viewBox="0 0 120 100" className={className} {...svgProps}>
      <circle cx="62" cy="52" r="43" fill="#ffffff" opacity="0.09" />
      <rect x="42" y="7" width="48" height="86" rx="9" fill="#022c22" />
      <rect x="45" y="10" width="42" height="80" rx="6.5" fill="#ecfdf5" />
      <path
        d="M45 16.5 a6.5 6.5 0 0 1 6.5-6.5 h29 a6.5 6.5 0 0 1 6.5 6.5 V25 H45 Z"
        fill="#0c8f72"
      />
      <circle cx="53" cy="17.5" r="4" fill="#ffffff" />
      <rect x="60" y="15.5" width="19" height="4" rx="2" fill="#ffffff" opacity="0.9" />
      <rect x="49" y="30" width="30" height="15" rx="5" fill="#ffffff" stroke="#bbf0d5" />
      <rect x="53" y="34" width="20" height="3" rx="1.5" fill="#94a3b8" />
      <rect x="53" y="39" width="13" height="3" rx="1.5" fill="#cbd5e1" />
      <rect x="49" y="69" width="26" height="12" rx="5" fill="#ffffff" stroke="#bbf0d5" />
      <rect x="53" y="73.5" width="16" height="3" rx="1.5" fill="#cbd5e1" />
      <g className={FLOAT}>
        <path
          d="M19 45 h44 a7 7 0 0 1 7 7 v8 a7 7 0 0 1-7 7 H29 l-9 7 v-7.2 a7 7 0 0 1-8-6.8 v-8 a7 7 0 0 1 7-7 Z"
          fill="#25d366"
        />
        <rect x="20" y="51" width="9" height="9" rx="3" fill="#04291d" />
        <rect x="33" y="51.5" width="30" height="3.5" rx="1.75" fill="#04291d" />
        <rect x="33" y="58" width="20" height="3" rx="1.5" fill="#04291d" opacity="0.55" />
      </g>
      <g transform="translate(92 22)">
        <circle r="10" fill="#f5880a" opacity="0.4" className={PING} />
        <circle r="10" fill="#f5880a" stroke="#ffffff" strokeWidth="2" />
        <path d="M-2 -3 L1 -5.5 V5" stroke="#ffffff" strokeWidth="2.4" {...line} />
      </g>
      <path
        d="M98 48 a14 14 0 0 1 0 20 M104 42 a22 22 0 0 1 0 32"
        stroke="#b7f7cf"
        strokeWidth="2.4"
        opacity="0.75"
        {...line}
      />
    </MovingSvg>
  );
}

/** Post a job: a job on a board, and the people who have come for it */
export function HiringArt({ className }: ArtProps) {
  return (
    <MovingSvg viewBox="0 0 120 100" className={className} {...svgProps}>
      <circle cx="60" cy="51" r="43" fill="#f8cf91" opacity="0.45" />
      <circle cx="109" cy="40" r="4" fill="#1e5caf" opacity="0.4" />
      <rect x="18" y="10" width="84" height="58" rx="7" fill="#133d7a" />
      <rect x="23" y="15" width="74" height="48" rx="4" fill="#f0f5fc" />
      <rect x="29" y="22" width="24" height="33" rx="3" fill="#ffffff" stroke="#bcd3ef" />
      <rect x="33" y="28" width="16" height="3" rx="1.5" fill="#94a3b8" />
      <rect x="33" y="34" width="11" height="3" rx="1.5" fill="#cbd5e1" />
      <circle cx="41" cy="21.5" r="2.5" fill="#e11d48" />
      <g className={SWING}>
        <rect x="59" y="22" width="32" height="34" rx="3" fill="#f5880a" />
        <circle cx="75" cy="21.5" r="2.5" fill="#133d7a" />
        <path d="M75 31 v16 M67 39 h16" stroke="#ffffff" strokeWidth="4.5" {...line} />
      </g>
      <g className={FLOAT}>
        <circle cx="38" cy="80" r="12.5" fill="#ffffff" />
        <circle cx="60" cy="80" r="12.5" fill="#ffffff" />
        <circle cx="82" cy="80" r="12.5" fill="#ffffff" />
        <Person cx={38} cy={80} r={11} back="#dce8f6" fill="#1e5caf" />
        <Person cx={60} cy={80} r={11} back="#dcfce7" fill="#15803d" />
        <Person cx={82} cy={80} r={11} back="#ffe4e6" fill="#be123c" />
      </g>
    </MovingSvg>
  );
}

/** Pay: a wallet with notes and a rupee coin */
export function PayArt({ className }: ArtProps) {
  return (
    <MovingSvg viewBox="0 0 120 100" className={className} {...svgProps}>
      <circle cx="60" cy="53" r="43" fill="#8fdcae" opacity="0.4" />
      <circle cx="12" cy="40" r="4" fill="#f5880a" opacity="0.5" />
      <g className={FLOAT} style={{ animationDelay: '-2.5s' }}>
        <rect
          x="28"
          y="26"
          width="52"
          height="30"
          rx="4"
          fill="#86d9a6"
          transform="rotate(-8 54 41)"
        />
        <rect x="32" y="24" width="52" height="30" rx="4" fill="#4ebf7c" />
        <circle cx="58" cy="38" r="7.5" fill="#d3f5df" />
        <rect x="36" y="28" width="7" height="3" rx="1.5" fill="#d3f5df" />
        <rect x="73" y="28" width="7" height="3" rx="1.5" fill="#d3f5df" />
      </g>
      <rect x="18" y="45" width="76" height="45" rx="9" fill="#166534" />
      <path d="M18 54 a9 9 0 0 1 9-9 h58 a9 9 0 0 1 9 9 v2 H18 Z" fill="#0f4d27" />
      <path d="M94 60 H76 a7.5 7.5 0 0 0 0 15 h18 Z" fill="#22a652" />
      <circle cx="77.5" cy="67.5" r="3" fill="#ffffff" />
      <path d="M26 82 h30" stroke="#3f9a61" strokeWidth="2" strokeDasharray="3 4" {...line} />
      <g className={FLOAT}>
        <circle cx="90" cy="28" r="17" fill="#c96a00" />
        <circle cx="90" cy="26" r="17" fill="#f5a524" />
        <circle cx="90" cy="26" r="12.5" stroke="#fff3d6" strokeWidth="1.5" {...line} />
        <path
          d="M84.5 19.5 h11 M84.5 24 h11 M87.5 19.5 c5.5 0 5.5 9 0 9 h-2.5 l7.5 6.5"
          stroke="#5f3300"
          strokeWidth="2.2"
          {...line}
        />
      </g>
    </MovingSvg>
  );
}

/** Walk-ins: an open door, the day, and where it is */
export function WalkInArt({ className }: ArtProps) {
  return (
    <MovingSvg viewBox="0 0 120 100" className={className} {...svgProps}>
      <circle cx="58" cy="52" r="43" fill="#ffc48f" opacity="0.45" />
      <circle cx="108" cy="30" r="4" fill="#e11d48" opacity="0.35" />
      <rect x="10" y="86" width="98" height="5" rx="2.5" fill="#e8a56b" />
      <rect x="18" y="20" width="42" height="67" rx="4" fill="#7c2d12" />
      <rect x="23" y="25" width="32" height="62" fill="#fff0d9" />
      <path d="M33 87 L55 76 V87 Z" fill="#ffd9a0" />
      <path d="M23 25 L43 32 V94 L23 87 Z" fill="#c2410c" />
      <path d="M27 33 L39 37 V55 L27 52 Z M27 59 L39 63 V84 L27 80 Z" fill="#e0621f" />
      <circle cx="39.5" cy="59" r="1.9" fill="#ffe1b8" />
      <g>
        <rect x="66" y="44" width="40" height="40" rx="7" fill="#ffffff" stroke="#f5c79f" />
        <path d="M66 51 a7 7 0 0 1 7-7 h26 a7 7 0 0 1 7 7 v5 H66 Z" fill="#c2410c" />
        <path d="M76 40.5 v7 M96 40.5 v7" stroke="#7c2d12" strokeWidth="3" {...line} />
        <circle cx="74" cy="63" r="2" fill="#f1c7a6" />
        <circle cx="82" cy="63" r="2" fill="#f1c7a6" />
        <circle cx="90" cy="63" r="2" fill="#f1c7a6" />
        <circle cx="98" cy="63" r="2" fill="#f1c7a6" />
        <circle cx="74" cy="76" r="2" fill="#f1c7a6" />
        <circle cx="98" cy="76" r="2" fill="#f1c7a6" />
        <Tick cx={86} cy={74} r={7} fill="#16a34a" />
      </g>
      <g className={FLOAT}>
        <path
          d="M80 38 c-9-10 -13-15 -13-21 a13 13 0 0 1 26 0 c0 6 -4 11 -13 21 Z"
          fill="#e11d48"
          stroke="#ffffff"
          strokeWidth="2"
        />
        <circle cx="80" cy="17" r="5" fill="#ffffff" />
      </g>
    </MovingSvg>
  );
}

/** How you work: a home and an office, with a laptop between them */
export function WorkPlacesArt({ className }: ArtProps) {
  const windows = [0, 1, 2, 3, 4, 5].map((i) => (
    <rect
      key={i}
      x={85 + (i % 2) * 9}
      y={33 + Math.floor(i / 2) * 11}
      width="5.5"
      height="6"
      rx="1"
      fill="#cff3f2"
    />
  ));
  return (
    <MovingSvg viewBox="0 0 120 100" className={className} {...svgProps}>
      <circle cx="60" cy="52" r="43" fill="#7dd8d8" opacity="0.38" />
      <path
        d="M30 30 C42 10 74 6 90 18"
        stroke="#0e7490"
        strokeWidth="2.2"
        strokeDasharray="1 5.5"
        {...line}
      />
      <circle cx="60" cy="12.5" r="4.5" fill="#f5880a" />
      <rect x="10" y="82" width="100" height="5" rx="2.5" fill="#8ccfd2" />
      <rect x="80" y="25" width="25" height="58" rx="3" fill="#155e75" />
      {windows}
      <rect x="88.5" y="70" width="8" height="13" rx="1.5" fill="#67c7cf" />
      <path d="M10 54 L30 36 L50 54" stroke="#c2410c" strokeWidth="4.5" {...line} />
      <path d="M15 53 L30 40 L45 53 V83 H15 Z" fill="#ffffff" />
      <rect x="25.5" y="66" width="9" height="17" rx="1.5" fill="#f5880a" />
      <rect x="25.5" y="51" width="9" height="8" rx="1.5" fill="#bae6fd" />
      <g className={FLOAT}>
        <rect x="44" y="46" width="34" height="24" rx="3.5" fill="#1e293b" />
        <rect x="47" y="49" width="28" height="18" rx="1.5" fill="#ecfeff" />
        <rect x="50" y="53" width="14" height="3" rx="1.5" fill="#0e7490" />
        <rect x="50" y="59" width="21" height="2.5" rx="1.25" fill="#a5d8de" />
        <path d="M40 71 h42 l-3 4.5 a3 3 0 0 1-2.5 1.3 H45.5 a3 3 0 0 1-2.5-1.3 Z" fill="#94a3b8" />
      </g>
    </MovingSvg>
  );
}

/** First-job interview questions: a question, an answer, and a graduate's cap */
export function InterviewArt({ className }: ArtProps) {
  return (
    <MovingSvg viewBox="0 0 120 100" className={className} {...svgProps}>
      <circle cx="60" cy="52" r="43" fill="#f7d35f" opacity="0.42" />
      <circle cx="13" cy="70" r="4" fill="#1e5caf" opacity="0.4" />
      <path
        d="M19 20 h40 a9 9 0 0 1 9 9 v18 a9 9 0 0 1-9 9 H35 l-11 9 v-9 h-5 a9 9 0 0 1-9-9 V29 a9 9 0 0 1 9-9 Z"
        fill="#92400e"
      />
      <path
        d="M33 33 a6.5 6.5 0 1 1 9.5 5.8 c-2.2 1.2 -3.2 2.3 -3.2 4.7"
        stroke="#ffffff"
        strokeWidth="3.6"
        {...line}
      />
      <circle cx="39.3" cy="49.8" r="2.3" fill="#ffffff" />
      <path
        d="M56 49 h44 a9 9 0 0 1 9 9 v17 a9 9 0 0 1-9 9 h-4 v8 l-10-8 H56 a9 9 0 0 1-9-9 V58 a9 9 0 0 1 9-9 Z"
        fill="#ffffff"
        stroke="#ecd27a"
      />
      <rect x="56" y="58" width="43" height="3.5" rx="1.75" fill="#94a3b8" />
      <rect x="56" y="65" width="35" height="3.5" rx="1.75" fill="#cbd5e1" />
      <rect x="56" y="72" width="22" height="3.5" rx="1.75" fill="#cbd5e1" />
      <Tick cx={96} cy={74} r={6} fill="#16a34a" />
      <g className={FLOAT}>
        <path d="M76 28 v9 c5 4.5 17 4.5 22 0 v-9 Z" fill="#133d7a" />
        <path d="M87 13 L111 23.5 L87 34 L63 23.5 Z" fill="#1e5caf" />
        <path d="M87 23.5 L106 27 V38" stroke="#f5880a" strokeWidth="2" {...line} />
        <circle cx="106" cy="40" r="2.8" fill="#f5880a" />
      </g>
    </MovingSvg>
  );
}

/** The anonymous profile: its work shows, the person doesn't (for its dark card) */
export function AnonymousArt({ className }: ArtProps) {
  return (
    <MovingSvg viewBox="0 0 120 100" className={className} {...svgProps}>
      <circle cx="58" cy="52" r="43" fill="#ffffff" opacity="0.09" />
      <circle cx="12" cy="36" r="3" fill="#ddd2ff" opacity="0.7" />
      <rect x="24" y="12" width="66" height="78" rx="10" fill="#ffffff" />
      <path d="M24 22 a10 10 0 0 1 10-10 h46 a10 10 0 0 1 10 10 v12 H24 Z" fill="#ddd2ff" />
      <circle cx="57" cy="36" r="17" fill="#ffffff" />
      <circle cx="57" cy="36" r="15" fill="#c4b5fd" />
      <circle cx="57" cy="35" r="7" fill="#ffe0bd" />
      <path d="M47 50 c1-6 5-8 10-8 s9 2 10 8 a15 15 0 0 1-20 0 Z" fill="#2e2163" />
      <path d="M44.5 31.5 h25 l-3.5-2.8 c-0.8-6 -3-8.7 -9-8.7 s-8.2 2.7 -9 8.7 Z" fill="#1c1538" />
      <path d="M50.5 34.5 h13" stroke="#1c1538" strokeWidth="1.5" {...line} />
      <rect x="50" y="33" width="6" height="4.5" rx="2.2" fill="#1c1538" />
      <rect x="58" y="33" width="6" height="4.5" rx="2.2" fill="#1c1538" />
      <rect x="37" y="57" width="40" height="6" rx="3" fill="#2e2163" />
      <rect x="32" y="69" width="22" height="4" rx="2" fill="#8b7bd8" />
      <rect x="58" y="69" width="25" height="4" rx="2" fill="#cbd5e1" />
      <rect x="32" y="78" width="14" height="4" rx="2" fill="#8b7bd8" />
      <rect x="50" y="78" width="28" height="4" rx="2" fill="#cbd5e1" />
      <g className={FLOAT}>
        <circle cx="92" cy="30" r="15" fill="#f5880a" stroke="#ffffff" strokeWidth="2.5" />
        <path d="M82.5 30 c5-7.5 14-7.5 19 0 c-5 7.5 -14 7.5 -19 0 Z" fill="#ffffff" />
        <circle cx="92" cy="30" r="3.2" fill="#1c1538" />
        <path d="M84 38 L100 22" stroke="#1c1538" strokeWidth="3" {...line} />
      </g>
    </MovingSvg>
  );
}

/** How useful the feed is: three faces, from unhappy to happy */
export function FeedbackArt({ className }: ArtProps) {
  return (
    <MovingSvg viewBox="0 0 120 100" className={className} {...svgProps}>
      <circle cx="60" cy="50" r="43" fill="#f7a8c8" opacity="0.36" />
      <circle cx="104" cy="22" r="4" fill="#7c3aed" opacity="0.35" />
      <circle cx="16" cy="28" r="3" fill="#f5880a" opacity="0.6" />
      <g>
        <circle cx="26" cy="58" r="16" fill="#cbd5e1" />
        <circle cx="21" cy="54" r="2" fill="#334155" />
        <circle cx="31" cy="54" r="2" fill="#334155" />
        <path d="M20 66 c3-4.5 9-4.5 12 0" stroke="#334155" strokeWidth="2.2" {...line} />
      </g>
      <g>
        <circle cx="94" cy="58" r="16" fill="#fcd34d" />
        <circle cx="89" cy="54" r="2" fill="#5f3300" />
        <circle cx="99" cy="54" r="2" fill="#5f3300" />
        <path d="M88 64 h12" stroke="#5f3300" strokeWidth="2.2" {...line} />
      </g>
      <g className={FLOAT}>
        <circle cx="60" cy="50" r="26" fill="#ffffff" />
        <circle cx="60" cy="50" r="23.5" fill="#f472a8" />
        <path
          d="M49.5 45 c1.5-3.5 5.5-3.5 7 0 M63.5 45 c1.5-3.5 5.5-3.5 7 0"
          stroke="#4a0d2b"
          strokeWidth="2.8"
          {...line}
        />
        <path d="M47.5 53 h25 c-1.2 8.5 -6 12.5 -12.5 12.5 s-11.3-4 -12.5-12.5 Z" fill="#4a0d2b" />
        <path d="M53 62.2 c3.8-3.2 10.2-3.2 14 0 c-3.8 4.4 -10.2 4.4 -14 0 Z" fill="#ffc2da" />
      </g>
      <rect x="22" y="84" width="76" height="5" rx="2.5" fill="#eebbd0" />
      <circle cx="60" cy="86.5" r="5.5" fill="#9d174d" stroke="#ffffff" strokeWidth="2" />
    </MovingSvg>
  );
}
