'use client';

import { useId } from 'react';
import type { EmployerArtName } from './catalog';

/**
 * The employer plans' matching illustrations (20 Nov 2026): one hand-authored
 * SVG per capability (catalog.ts), 280×160 and transparent, in the language
 * of the employer auth page's visual cards and Candidate Premium's set:
 * white cards with soft strokes, gradient tiles, a little motion (a match
 * filling, a bell ringing, a person stepping in) only when `animate`, which
 * the caller sets from the device's motion preference.
 */

export type ArtProps = { animate: boolean };

/** An arc of a ring as a dash: `share` of the circle of radius `r`. */
const arc = (r: number, share: number) => {
  const c = 2 * Math.PI * r;
  return `${(c * share).toFixed(1)} ${c.toFixed(1)}`;
};

/** A person (head and shoulders) in white, centred on cx, cy. */
function Person({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  return (
    <>
      <circle cx={cx} cy={cy - r * 0.22} r={r * 0.36} fill="#fff" />
      <path
        d={`M${cx - r * 0.62} ${cy + r * 0.62}a${r * 0.62} ${r * 0.62} 0 0 1 ${r * 1.24} 0z`}
        fill="#fff"
      />
    </>
  );
}

function Tick({ cx, cy, r, fill }: { cx: number; cy: number; r: number; fill: string }) {
  return (
    <>
      <circle cx={cx} cy={cy} r={r} fill={fill} />
      <path
        d={`M${cx - r * 0.45} ${cy}l${r * 0.33} ${r * 0.33} ${r * 0.62} -${r * 0.66}`}
        stroke="#fff"
        strokeWidth={Math.max(1.3, r * 0.3)}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </>
  );
}

function Cross({ cx, cy, r, fill }: { cx: number; cy: number; r: number; fill: string }) {
  const d = r * 0.36;
  return (
    <>
      <circle cx={cx} cy={cy} r={r} fill={fill} />
      <path
        d={`M${cx - d} ${cy - d}l${d * 2} ${d * 2}M${cx + d} ${cy - d}l-${d * 2} ${d * 2}`}
        stroke="#fff"
        strokeWidth={Math.max(1.3, r * 0.28)}
        strokeLinecap="round"
      />
    </>
  );
}

function Dash({ cx, cy, r, fill }: { cx: number; cy: number; r: number; fill: string }) {
  return (
    <>
      <circle cx={cx} cy={cy} r={r} fill={fill} />
      <line
        x1={cx - r * 0.45}
        y1={cy}
        x2={cx + r * 0.45}
        y2={cy}
        stroke="#fff"
        strokeWidth={Math.max(1.3, r * 0.3)}
        strokeLinecap="round"
      />
    </>
  );
}

/* Applicant breakdown: an applicant checked against the job, a verdict */
function BreakdownArt({ animate }: ArtProps) {
  const id = useId();
  const tile = `${id}-tile`;
  const ring = `${id}-ring`;
  const rows: Array<{ y: number; s: 'met' | 'close' | 'missing'; w: number }> = [
    { y: 78, s: 'met', w: 70 },
    { y: 95, s: 'met', w: 58 },
    { y: 112, s: 'close', w: 64 },
    { y: 129, s: 'missing', w: 50 },
  ];
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={tile} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#60a5fa" />
          <stop offset="1" stopColor="#1d4ed8" />
        </linearGradient>
        <linearGradient id={ring} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#93c5fd" />
          <stop offset="1" stopColor="#2563eb" />
        </linearGradient>
      </defs>
      <rect
        x="22"
        y="26"
        width="140"
        height="118"
        rx="14"
        fill="#dbeafe"
        transform="rotate(-4 92 85)"
      />
      <rect
        x="28"
        y="18"
        width="140"
        height="126"
        rx="14"
        fill="#fff"
        stroke="#bfdbfe"
        strokeWidth="1.5"
      />
      <rect x="40" y="30" width="26" height="26" rx="13" fill={`url(#${tile})`} />
      <Person cx={53} cy={44} r={11} />
      <rect x="74" y="33" width="60" height="6" rx="3" fill="#1e3a8a" opacity="0.6" />
      <rect x="74" y="44" width="40" height="4" rx="2" fill="#bfdbfe" />
      <line x1="40" y1="64" x2="156" y2="64" stroke="#eff6ff" strokeWidth="1.5" />
      {rows.map(({ y, s, w }) => (
        <g key={y}>
          {s === 'met' && <Tick cx={46} cy={y} r={5} fill="#22c55e" />}
          {s === 'close' && <Dash cx={46} cy={y} r={5} fill="#f59e0b" />}
          {s === 'missing' && <Cross cx={46} cy={y} r={5} fill="#f43f5e" />}
          <rect x="57" y={y - 2.5} width={w} height="5" rx="2.5" fill="#dbeafe" />
        </g>
      ))}
      {/* The match */}
      <circle cx="214" cy="60" r="24" fill="#fff" />
      <circle cx="214" cy="60" r="24" stroke="#dbeafe" strokeWidth="6" />
      <circle
        cx="214"
        cy="60"
        r="24"
        stroke={`url(#${ring})`}
        strokeWidth="6"
        strokeLinecap="round"
        strokeDasharray={arc(24, 0.78)}
        transform="rotate(-90 214 60)"
      >
        {animate && (
          <animate
            attributeName="stroke-dasharray"
            values={`${arc(24, 0.2)};${arc(24, 0.78)};${arc(24, 0.78)}`}
            keyTimes="0;0.5;1"
            dur="3.4s"
            repeatCount="indefinite"
          />
        )}
      </circle>
      <rect x="203" y="55" width="22" height="10" rx="3" fill="#1d4ed8" opacity="0.85" />
      {/* The verdict */}
      <g>
        <rect x="178" y="100" width="82" height="26" rx="13" fill="#dcfce7" stroke="#86efac" />
        <Tick cx={192} cy={113} r={7} fill="#16a34a" />
        <rect x="204" y="110" width="46" height="6" rx="3" fill="#15803d" opacity="0.7" />
        {animate && (
          <animateTransform
            attributeName="transform"
            type="translate"
            values="0 4;0 0;0 0;0 4"
            keyTimes="0;0.2;0.85;1"
            dur="3.4s"
            repeatCount="indefinite"
          />
        )}
      </g>
      <circle cx="252" cy="28" r="3" fill="#93c5fd" />
      <circle cx="170" cy="22" r="2" fill="#bfdbfe" />
    </svg>
  );
}

/* Job coach: the talent pool in bands, a change lifting it */
function CoachArt({ animate }: ArtProps) {
  const id = useId();
  const tile = `${id}-tile`;
  const bars = [
    { x: 46, h: 30, c: '#ddd6fe' },
    { x: 70, h: 46, c: '#c4b5fd' },
    { x: 94, h: 62, c: '#a78bfa' },
    { x: 118, h: 40, c: '#8b5cf6' },
  ];
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={tile} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a78bfa" />
          <stop offset="1" stopColor="#6d28d9" />
        </linearGradient>
      </defs>
      <rect
        x="28"
        y="20"
        width="132"
        height="124"
        rx="14"
        fill="#fff"
        stroke="#ddd6fe"
        strokeWidth="1.5"
      />
      <rect x="40" y="32" width="18" height="18" rx="6" fill={`url(#${tile})`} />
      <path d="M44 45a6 6 0 0 1 10 0" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M49 45l2.6-4" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
      <rect x="64" y="35" width="56" height="5" rx="2.5" fill="#4c1d95" opacity="0.6" />
      <rect x="64" y="43" width="34" height="4" rx="2" fill="#ddd6fe" />
      {bars.map((b, i) => (
        <rect key={b.x} x={b.x} y={130 - b.h} width="16" height={b.h} rx="4" fill={b.c}>
          {animate && i === 3 && (
            <animate
              attributeName="height"
              values="40;62;62;40"
              keyTimes="0;0.35;0.85;1"
              dur="3.6s"
              repeatCount="indefinite"
            />
          )}
          {animate && i === 3 && (
            <animate
              attributeName="y"
              values="90;68;68;90"
              keyTimes="0;0.35;0.85;1"
              dur="3.6s"
              repeatCount="indefinite"
            />
          )}
        </rect>
      ))}
      <line x1="40" y1="131" x2="148" y2="131" stroke="#ede9fe" strokeWidth="1.5" />
      {/* The change that reaches more */}
      <rect
        x="176"
        y="34"
        width="86"
        height="34"
        rx="10"
        fill="#fff"
        stroke="#ddd6fe"
        strokeWidth="1.5"
      />
      <rect x="186" y="44" width="40" height="5" rx="2.5" fill="#6d28d9" opacity="0.55" />
      <rect x="186" y="54" width="28" height="4" rx="2" fill="#ede9fe" />
      <rect x="230" y="43" width="24" height="16" rx="8" fill="#dcfce7" />
      <path d="M236 51h12M242 45v12" stroke="#16a34a" strokeWidth="2" strokeLinecap="round" />
      <path
        d="M176 96 C 160 104, 150 96, 142 82"
        stroke="#c4b5fd"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeDasharray="3 5"
      >
        {animate && (
          <animate
            attributeName="stroke-dashoffset"
            from="16"
            to="0"
            dur="1.2s"
            repeatCount="indefinite"
          />
        )}
      </path>
      <rect
        x="176"
        y="84"
        width="86"
        height="34"
        rx="10"
        fill="#f5f3ff"
        stroke="#ddd6fe"
        strokeWidth="1.5"
      />
      <rect x="186" y="94" width="48" height="5" rx="2.5" fill="#6d28d9" opacity="0.45" />
      <rect x="186" y="104" width="32" height="4" rx="2" fill="#ddd6fe" />
      <circle cx="268" cy="26" r="3" fill="#c4b5fd" />
    </svg>
  );
}

/* Close fits: a person one step from inside the match */
function CloseFitsArt({ animate }: ArtProps) {
  const id = useId();
  const tile = `${id}-tile`;
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={tile} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#34d399" />
          <stop offset="1" stopColor="#047857" />
        </linearGradient>
      </defs>
      {/* The good matches */}
      <circle
        cx="170"
        cy="82"
        r="56"
        fill="#ecfdf5"
        stroke="#a7f3d0"
        strokeWidth="2"
        strokeDasharray="5 6"
      />
      <circle cx="152" cy="64" r="13" fill={`url(#${tile})`} />
      <Person cx={152} cy={64} r={11} />
      <circle cx="190" cy="96" r="13" fill={`url(#${tile})`} />
      <Person cx={190} cy={96} r={11} />
      <circle cx="198" cy="56" r="11" fill="#6ee7b7" />
      <Person cx={198} cy={56} r={9} />
      {/* The close fit, stepping in */}
      <g>
        <circle cx="62" cy="100" r="16" fill="#fff" stroke="#6ee7b7" strokeWidth="2" />
        <circle cx="62" cy="100" r="12" fill="#10b981" />
        <Person cx={62} cy={100} r={10} />
        {animate && (
          <animateTransform
            attributeName="transform"
            type="translate"
            values="0 0;34 -10;34 -10;0 0"
            keyTimes="0;0.4;0.8;1"
            dur="3.6s"
            repeatCount="indefinite"
          />
        )}
      </g>
      <path
        d="M82 92c10-6 20-8 32-8"
        stroke="#34d399"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeDasharray="2 5"
      />
      {/* The change */}
      <rect
        x="22"
        y="22"
        width="96"
        height="30"
        rx="10"
        fill="#fff"
        stroke="#a7f3d0"
        strokeWidth="1.5"
      />
      <rect x="32" y="30" width="18" height="14" rx="5" fill={`url(#${tile})`} />
      <path d="M37 37h8M41 33v8" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="56" y="31" width="48" height="5" rx="2.5" fill="#065f46" opacity="0.6" />
      <rect x="56" y="40" width="30" height="4" rx="2" fill="#d1fae5" />
      <rect x="212" y="120" width="54" height="22" rx="11" fill="#dcfce7" />
      <rect x="220" y="128" width="16" height="6" rx="3" fill="#f59e0b" opacity="0.8" />
      <path d="M239 131h6" stroke="#16a34a" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="248" y="128" width="12" height="6" rx="3" fill="#16a34a" opacity="0.85" />
    </svg>
  );
}

/* Instant alerts: a bell, a strong match arriving */
function AlertsArt({ animate }: ArtProps) {
  const id = useId();
  const tile = `${id}-tile`;
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={tile} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fbbf24" />
          <stop offset="1" stopColor="#ea580c" />
        </linearGradient>
      </defs>
      <circle cx="74" cy="80" r="44" fill="#fffbeb" stroke="#fde68a" strokeWidth="1.5" />
      <g>
        <path
          d="M74 50c-12 0-20 9-20 21v13l-6 8h52l-6-8V71c0-12-8-21-20-21z"
          fill={`url(#${tile})`}
        />
        <circle cx="74" cy="98" r="6" fill="#ea580c" />
        {animate && (
          <animateTransform
            attributeName="transform"
            type="rotate"
            values="0 74 50;-12 74 50;10 74 50;-6 74 50;0 74 50;0 74 50"
            keyTimes="0;0.08;0.16;0.24;0.32;1"
            dur="2.8s"
            repeatCount="indefinite"
          />
        )}
      </g>
      <path
        d="M118 52a26 26 0 0 1 0 28M126 46a36 36 0 0 1 0 40"
        stroke="#fcd34d"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      {/* The alert */}
      <g>
        <rect
          x="146"
          y="44"
          width="116"
          height="52"
          rx="12"
          fill="#fff"
          stroke="#fde68a"
          strokeWidth="1.5"
        />
        <rect x="156" y="54" width="24" height="24" rx="8" fill={`url(#${tile})`} />
        <path d="M168 58l-5 9h6l-3 8 8-11h-6l3-6z" fill="#fff" />
        <rect x="186" y="56" width="58" height="5" rx="2.5" fill="#92400e" opacity="0.6" />
        <rect x="186" y="66" width="40" height="4" rx="2" fill="#fde68a" />
        <rect x="186" y="76" width="30" height="10" rx="5" fill="#dcfce7" />
        <rect x="190" y="79" width="22" height="4" rx="2" fill="#16a34a" opacity="0.8" />
        {animate && (
          <animateTransform
            attributeName="transform"
            type="translate"
            values="0 -8;0 0;0 0;0 -8"
            keyTimes="0;0.15;0.85;1"
            dur="2.8s"
            repeatCount="indefinite"
          />
        )}
      </g>
      <rect
        x="160"
        y="106"
        width="96"
        height="30"
        rx="10"
        fill="#fffbeb"
        stroke="#fef3c7"
        strokeWidth="1.5"
      />
      <rect x="170" y="116" width="48" height="4" rx="2" fill="#fcd34d" />
      <rect x="170" y="124" width="30" height="4" rx="2" fill="#fef3c7" />
      <circle cx="258" cy="30" r="3" fill="#fcd34d" />
    </svg>
  );
}

/* Hiring priorities: three picked, the list reordered */
function PrioritiesArt({ animate }: ArtProps) {
  const id = useId();
  const tile = `${id}-tile`;
  const picks = [
    { y: 36, w: 74 },
    { y: 64, w: 60 },
    { y: 92, w: 68 },
  ];
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={tile} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2dd4bf" />
          <stop offset="1" stopColor="#0f766e" />
        </linearGradient>
      </defs>
      {picks.map(({ y, w }, i) => (
        <g key={y}>
          <rect
            x="20"
            y={y}
            width={w + 40}
            height="22"
            rx="11"
            fill="#fff"
            stroke="#99f6e4"
            strokeWidth="1.5"
          />
          <circle cx="32" cy={y + 11} r="8" fill={`url(#${tile})`} />
          <text x="32" y={y + 14.5} textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff">
            {i + 1}
          </text>
          <rect x="46" y={y + 8.5} width={w} height="5" rx="2.5" fill="#134e4a" opacity="0.5" />
        </g>
      ))}
      <path d="M140 72h18" stroke="#5eead4" strokeWidth="2.2" strokeLinecap="round" />
      <path
        d="M154 67l6 5-6 5"
        stroke="#5eead4"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* The list, leaning their way */}
      <rect
        x="168"
        y="22"
        width="96"
        height="118"
        rx="14"
        fill="#fff"
        stroke="#99f6e4"
        strokeWidth="1.5"
      />
      {[0, 1, 2, 3].map((i) => (
        <g key={i}>
          <circle cx="184" cy={44 + i * 26} r="9" fill={i === 0 ? '#14b8a6' : '#ccfbf1'} />
          <Person cx={184} cy={44 + i * 26} r={7.5} />
          <rect
            x="198"
            y={40 + i * 26}
            width={i === 0 ? 50 : 40}
            height="4.5"
            rx="2.2"
            fill="#134e4a"
            opacity={i === 0 ? 0.6 : 0.3}
          />
          <rect x="198" y={48 + i * 26} width="28" height="3.5" rx="1.7" fill="#ccfbf1" />
        </g>
      ))}
      <rect x="172" y="31" width="88" height="26" rx="9" stroke="#14b8a6" strokeWidth="1.5">
        {animate && (
          <animate
            attributeName="opacity"
            values="0.2;1;1;0.2"
            keyTimes="0;0.3;0.8;1"
            dur="3s"
            repeatCount="indefinite"
          />
        )}
      </rect>
    </svg>
  );
}

/* How your job compares: your bar among similar jobs */
function BenchmarkArt({ animate }: ArtProps) {
  const id = useId();
  const tile = `${id}-tile`;
  const bars = [44, 58, 36, 70, 52, 62, 40];
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={tile} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#818cf8" />
          <stop offset="1" stopColor="#4338ca" />
        </linearGradient>
      </defs>
      <rect
        x="22"
        y="18"
        width="236"
        height="124"
        rx="14"
        fill="#fff"
        stroke="#c7d2fe"
        strokeWidth="1.5"
      />
      {/* The top quarter band */}
      <rect x="34" y="34" width="212" height="20" rx="4" fill="#eef2ff" />
      <rect x="40" y="41" width="40" height="5" rx="2.5" fill="#4338ca" opacity="0.45" />
      {bars.map((h, i) => {
        const x = 44 + i * 28;
        const mine = i === 3;
        return (
          <rect
            key={x}
            x={x}
            y={128 - h}
            width="18"
            height={h}
            rx="4"
            fill={mine ? `url(#${tile})` : '#e0e7ff'}
          >
            {animate && mine && (
              <animate
                attributeName="height"
                values="20;70;70;20"
                keyTimes="0;0.4;0.85;1"
                dur="3.4s"
                repeatCount="indefinite"
              />
            )}
            {animate && mine && (
              <animate
                attributeName="y"
                values="108;58;58;108"
                keyTimes="0;0.4;0.85;1"
                dur="3.4s"
                repeatCount="indefinite"
              />
            )}
          </rect>
        );
      })}
      <line x1="34" y1="129" x2="246" y2="129" stroke="#e0e7ff" strokeWidth="1.5" />
      <path d="M137 52v-8" stroke="#4338ca" strokeWidth="1.5" strokeLinecap="round" />
      <rect x="116" y="20" width="44" height="16" rx="8" fill="#4338ca" />
      <rect x="124" y="26" width="28" height="4" rx="2" fill="#fff" />
    </svg>
  );
}

/* Matched first: equal fits, the paid job leads */
function MatchedFirstArt({ animate }: ArtProps) {
  const id = useId();
  const tile = `${id}-tile`;
  const card = (y: number, lead: boolean) => (
    <g>
      <rect
        x="54"
        y={y}
        width="172"
        height="38"
        rx="11"
        fill="#fff"
        stroke={lead ? '#7dd3fc' : '#e0f2fe'}
        strokeWidth="1.5"
      />
      <rect
        x="64"
        y={y + 9}
        width="20"
        height="20"
        rx="6"
        fill={lead ? `url(#${tile})` : '#e0f2fe'}
      />
      <rect
        x="92"
        y={y + 11}
        width="62"
        height="5"
        rx="2.5"
        fill="#0c4a6e"
        opacity={lead ? 0.6 : 0.3}
      />
      <rect x="92" y={y + 21} width="40" height="4" rx="2" fill="#e0f2fe" />
      <rect x="176" y={y + 11} width="40" height="16" rx="8" fill="#e0f2fe" />
      <rect x="183" y={y + 17} width="26" height="4" rx="2" fill="#0284c7" opacity="0.7" />
    </g>
  );
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={tile} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#38bdf8" />
          <stop offset="1" stopColor="#0369a1" />
        </linearGradient>
      </defs>
      {card(98, false)}
      <g>
        {card(52, true)}
        {animate && (
          <animateTransform
            attributeName="transform"
            type="translate"
            values="0 46;0 0;0 0;0 46"
            keyTimes="0;0.3;0.85;1"
            dur="3.6s"
            repeatCount="indefinite"
          />
        )}
      </g>
      {/* The trophy */}
      <g transform="translate(222 22)">
        <path d="M8 6h20v8a10 10 0 0 1-20 0z" fill="#fbbf24" />
        <path d="M8 9H3a5 5 0 0 0 5 6M28 9h5a5 5 0 0 1-5 6" stroke="#fbbf24" strokeWidth="2" />
        <rect x="15" y="23" width="6" height="6" fill="#f59e0b" />
        <rect x="10" y="29" width="16" height="4" rx="2" fill="#f59e0b" />
      </g>
      <circle cx="40" cy="30" r="3" fill="#7dd3fc" />
      <circle cx="248" cy="132" r="2.5" fill="#bae6fd" />
    </svg>
  );
}

/* CV search by fit: a search, the results ranked with their match */
function CvToolsArt({ animate }: ArtProps) {
  const id = useId();
  const tile = `${id}-tile`;
  const rows = [
    { y: 62, w: 52, m: '#16a34a' },
    { y: 88, w: 44, m: '#2563eb' },
    { y: 114, w: 48, m: '#f59e0b' },
  ];
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={tile} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fb7185" />
          <stop offset="1" stopColor="#be123c" />
        </linearGradient>
      </defs>
      <rect
        x="26"
        y="16"
        width="176"
        height="128"
        rx="14"
        fill="#fff"
        stroke="#fecdd3"
        strokeWidth="1.5"
      />
      <rect x="38" y="28" width="152" height="20" rx="10" fill="#fff1f2" />
      <circle cx="50" cy="38" r="5" stroke="#e11d48" strokeWidth="2" />
      <path d="M54 42l4 4" stroke="#e11d48" strokeWidth="2" strokeLinecap="round" />
      <rect x="64" y="35.5" width="60" height="5" rx="2.5" fill="#9f1239" opacity="0.45" />
      {rows.map(({ y, w, m }) => (
        <g key={y}>
          <circle cx="48" cy={y + 6} r="9" fill="#ffe4e6" />
          <Person cx={48} cy={y + 6} r={7.5} />
          <rect x="62" y={y + 1} width={w} height="5" rx="2.5" fill="#881337" opacity="0.45" />
          <rect x="62" y={y + 9} width="34" height="4" rx="2" fill="#ffe4e6" />
          <rect
            x="148"
            y={y}
            width="40"
            height="13"
            rx="6.5"
            fill="#fff"
            stroke={m}
            strokeWidth="1.4"
          />
          <rect x="156" y={y + 4.5} width="24" height="4" rx="2" fill={m} opacity="0.8" />
        </g>
      ))}
      {/* The filters */}
      <rect x="214" y="34" width="50" height="22" rx="11" fill={`url(#${tile})`} />
      <rect x="224" y="42.5" width="30" height="5" rx="2.5" fill="#fff" />
      <rect
        x="214"
        y="64"
        width="50"
        height="22"
        rx="11"
        fill="#fff"
        stroke="#fda4af"
        strokeWidth="1.5"
      />
      <rect x="224" y="72.5" width="30" height="5" rx="2.5" fill="#fda4af" />
      <rect
        x="214"
        y="94"
        width="50"
        height="22"
        rx="11"
        fill="#fff"
        stroke="#fda4af"
        strokeWidth="1.5"
      >
        {animate && (
          <animate
            attributeName="fill"
            values="#fff;#ffe4e6;#fff"
            dur="2.4s"
            repeatCount="indefinite"
          />
        )}
      </rect>
      <rect x="224" y="102.5" width="30" height="5" rx="2.5" fill="#fda4af" />
    </svg>
  );
}

export const EMPLOYER_ART: Record<EmployerArtName, (props: ArtProps) => React.ReactElement> = {
  breakdown: BreakdownArt,
  coach: CoachArt,
  closeFits: CloseFitsArt,
  alerts: AlertsArt,
  priorities: PrioritiesArt,
  benchmark: BenchmarkArt,
  matchedFirst: MatchedFirstArt,
  cvTools: CvToolsArt,
};
