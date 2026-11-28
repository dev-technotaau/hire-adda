'use client';

import { useId } from 'react';
import type { PremiumArtName } from './catalog';
import {
  AnonymousArt,
  CareerMoveArt,
  FresherArt,
  PayArt,
  StageAlertsArt,
} from './premium-art-stage';

/**
 * Candidate Premium's illustrations (20 Nov 2026): one hand-authored SVG per
 * capability (catalog.ts), 280×160 and transparent, in the language of the
 * employer auth page's visual cards (auth/employer/EmployerTeamsIntegrations):
 * white cards with soft strokes, gradient tiles, a few sparkles. Each moves
 * a little (a score filling, a bell, a step taken) only when `animate`,
 * which the caller sets from the device's motion preference.
 */

export type ArtProps = { animate: boolean };

/** An arc of a ring as a dash: `share` of the circle of radius `r`. */
const arc = (r: number, share: number) => {
  const c = 2 * Math.PI * r;
  return `${(c * share).toFixed(1)} ${c.toFixed(1)}`;
};

/** A person in a circle (head and shoulders), white, centred on cx, cy. */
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

/** A small tick in a circle. */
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

/* ------------------------------------------------------------------ */
/* Match Coach: a job's requirements checked, the match rising          */
/* ------------------------------------------------------------------ */

function CoachArt({ animate }: ArtProps) {
  const id = useId();
  const tile = `${id}-tile`;
  const ring = `${id}-ring`;
  const rows: Array<{ y: number; state: 'met' | 'partly' | 'missing'; w: number }> = [
    { y: 72, state: 'met', w: 72 },
    { y: 90, state: 'met', w: 60 },
    { y: 108, state: 'partly', w: 54 },
    { y: 126, state: 'missing', w: 66 },
  ];
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={tile} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a78bfa" />
          <stop offset="1" stopColor="#6d28d9" />
        </linearGradient>
        <linearGradient id={ring} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c084fc" />
          <stop offset="1" stopColor="#7c3aed" />
        </linearGradient>
      </defs>

      {/* The job, its requirements checked */}
      <rect
        x="20"
        y="30"
        width="128"
        height="106"
        rx="14"
        fill="#ede9fe"
        transform="rotate(-5 84 83)"
      />
      <rect
        x="26"
        y="20"
        width="128"
        height="122"
        rx="14"
        fill="#fff"
        stroke="#ddd6fe"
        strokeWidth="1.5"
      />
      <rect x="38" y="32" width="18" height="18" rx="6" fill={`url(#${tile})`} />
      <rect x="42" y="38" width="10" height="8" rx="1.6" fill="#fff" />
      <path d="M45 38v-1.4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V38" stroke="#fff" strokeWidth="1.3" />
      <rect x="62" y="34" width="62" height="5" rx="2.5" fill="#4c1d95" opacity="0.62" />
      <rect x="62" y="43" width="38" height="4" rx="2" fill="#ddd6fe" />
      <line x1="38" y1="58" x2="142" y2="58" stroke="#f3effe" strokeWidth="1.5" />
      {rows.map(({ y, state, w }) => (
        <g key={y}>
          {state === 'met' && <Tick cx={44} cy={y} r={5} fill="#22c55e" />}
          {state === 'partly' && (
            <>
              <circle cx="44" cy={y} r="5" fill="#f59e0b" />
              <line
                x1="41.6"
                y1={y}
                x2="46.4"
                y2={y}
                stroke="#fff"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </>
          )}
          {state === 'missing' && (
            <>
              <circle cx="44" cy={y} r="5" fill="#f43f5e" />
              <path
                d={`M42.2 ${y - 1.8}l3.6 3.6M45.8 ${y - 1.8}l-3.6 3.6`}
                stroke="#fff"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </>
          )}
          <rect x="55" y={y - 2.5} width={w} height="5" rx="2.5" fill="#ede9fe" />
        </g>
      ))}

      {/* The match now, and after the steps */}
      <circle cx="186" cy="52" r="16" stroke="#ede9fe" strokeWidth="5" />
      <circle
        cx="186"
        cy="52"
        r="16"
        stroke="#c4b5fd"
        strokeWidth="5"
        strokeLinecap="round"
        strokeDasharray={arc(16, 0.62)}
        transform="rotate(-90 186 52)"
      />
      <path
        d="M190 74 C 192 92, 200 102, 210 106"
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
      <path
        d="M205 101.5l6 4.5-6.8 2.6"
        stroke="#a78bfa"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="232" cy="110" r="22" fill="#fff" />
      <circle cx="232" cy="110" r="22" stroke="#ede9fe" strokeWidth="6" />
      <circle
        cx="232"
        cy="110"
        r="22"
        stroke={`url(#${ring})`}
        strokeWidth="6"
        strokeLinecap="round"
        strokeDasharray={arc(22, 0.78)}
        transform="rotate(-90 232 110)"
      >
        {animate && (
          <animate
            attributeName="stroke-dasharray"
            values={`${arc(22, 0.62)};${arc(22, 0.78)};${arc(22, 0.78)}`}
            keyTimes="0;0.45;1"
            dur="3.2s"
            repeatCount="indefinite"
          />
        )}
      </circle>
      <Tick cx={232} cy={110} r={9} fill="#7c3aed" />

      {/* The note, ready */}
      <rect
        x="206"
        y="20"
        width="58"
        height="22"
        rx="11"
        fill="#fff"
        stroke="#ddd6fe"
        strokeWidth="1.5"
      />
      <path d="M216 35.5l1-3.6 6.6-6.6 2.6 2.6-6.6 6.6z" fill="#8b5cf6" />
      <rect x="230" y="29" width="26" height="4" rx="2" fill="#ddd6fe" />

      <circle cx="166" cy="96" r="2" fill="#ddd6fe" />
      <circle cx="262" cy="70" r="2.4" fill="#e9d5ff" />
      <circle cx="160" cy="24" r="1.6" fill="#c4b5fd" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* One step away: a step up to the job, the skill that gets you there   */
/* ------------------------------------------------------------------ */

function OneStepArt({ animate }: ArtProps) {
  const id = useId();
  const avatar = `${id}-avatar`;
  const route = 'M138 62 C 146 44, 156 40, 166 41';
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={avatar} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#34d399" />
          <stop offset="1" stopColor="#059669" />
        </linearGradient>
      </defs>

      {/* The steps */}
      <rect x="30" y="112" width="64" height="30" rx="7" fill="#d1fae5" />
      <rect x="94" y="88" width="64" height="54" rx="7" fill="#a7f3d0" />
      <rect x="158" y="64" width="64" height="78" rx="7" fill="#6ee7b7" />
      <line
        x1="22"
        y1="142"
        x2="236"
        y2="142"
        stroke="#a7f3d0"
        strokeWidth="2"
        strokeLinecap="round"
      />

      {/* You, one step below the job */}
      <circle cx="126" cy="74" r="13" fill="#fff" stroke="#a7f3d0" strokeWidth="1.5" />
      <circle cx="126" cy="74" r="10" fill={`url(#${avatar})`} />
      <Person cx={126} cy={74} r={10} />

      {/* The step to take */}
      <path
        d={route}
        stroke="#34d399"
        strokeWidth="2.4"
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
      {animate && (
        <circle r="3" fill="#10b981" opacity="0">
          <animateMotion dur="2s" repeatCount="indefinite" path={route} />
          <animate attributeName="opacity" values="0;1;1;0" dur="2s" repeatCount="indefinite" />
        </circle>
      )}

      {/* The job, a good match once there */}
      <rect
        x="168"
        y="24"
        width="84"
        height="32"
        rx="9"
        fill="#fff"
        stroke="#a7f3d0"
        strokeWidth="1.5"
      />
      <Tick cx={182} cy={40} r={7.5} fill="#10b981" />
      <rect x="195" y="33" width="46" height="5" rx="2.5" fill="#065f46" opacity="0.55" />
      <rect x="195" y="42" width="28" height="4" rx="2" fill="#a7f3d0" />

      {/* The skill to add, if they have it */}
      <g>
        {animate && (
          <animateTransform
            attributeName="transform"
            type="translate"
            values="0 0;0 -4;0 0"
            dur="2.8s"
            repeatCount="indefinite"
          />
        )}
        <rect
          x="34"
          y="50"
          width="70"
          height="24"
          rx="12"
          fill="#fff"
          stroke="#a7f3d0"
          strokeWidth="1.5"
        />
        <circle cx="47" cy="62" r="7.5" fill="#10b981" />
        <path d="M47 58.5v7M43.5 62h7" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
        <rect x="58" y="59.5" width="36" height="5" rx="2.5" fill="#6ee7b7" />
      </g>

      {/* How often their role asks it */}
      <rect x="34" y="84" width="56" height="5" rx="2.5" fill="#d1fae5" />
      <rect x="34" y="84" width="38" height="5" rx="2.5" fill="#34d399" />

      <circle cx="250" cy="78" r="2.4" fill="#a7f3d0" />
      <circle cx="22" cy="34" r="1.8" fill="#6ee7b7" />
      <circle cx="150" cy="24" r="2" fill="#d1fae5" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Instant alerts: a strong match lands on the phone, on every channel  */
/* ------------------------------------------------------------------ */

function AlertsArt({ animate }: ArtProps) {
  const id = useId();
  const bell = `${id}-bell`;
  const bolt = `${id}-bolt`;
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={bell} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fbbf24" />
          <stop offset="1" stopColor="#d97706" />
        </linearGradient>
        <linearGradient id={bolt} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fcd34d" />
          <stop offset="1" stopColor="#f59e0b" />
        </linearGradient>
      </defs>

      {/* Channels, each linked to the phone */}
      <g stroke="#fde68a" strokeWidth="2" strokeLinecap="round" strokeDasharray="3 5">
        <path d="M70 48 H100" />
        <path d="M70 98 H100" />
        <path d="M180 112 H214" />
      </g>
      <circle cx="54" cy="48" r="16" fill="#dcfce7" stroke="#86efac" strokeWidth="1.5" />
      <path
        d="M47.5 44.5c0 6 4 10 10 10l2.2-2.6-3.4-2-1.6 1.4c-1.6-.8-3-2.2-3.8-3.8l1.4-1.6-2-3.4z"
        fill="#16a34a"
      />
      <rect
        x="38"
        y="87"
        width="32"
        height="22"
        rx="5"
        fill="#fff"
        stroke="#fcd34d"
        strokeWidth="1.5"
      />
      <path
        d="M41 90.5l13 9 13-9"
        stroke="#f59e0b"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="228" cy="112" r="14" fill="#fff" stroke="#fde68a" strokeWidth="1.5" />
      <circle cx="228" cy="112" r="5" fill="#f59e0b" />

      {/* The phone */}
      <rect
        x="100"
        y="12"
        width="80"
        height="136"
        rx="16"
        fill="#fff"
        stroke="#fde68a"
        strokeWidth="1.5"
      />
      <rect x="106" y="24" width="68" height="114" rx="10" fill="#fffbeb" />
      <rect x="128" y="16" width="24" height="4" rx="2" fill="#fde68a" />

      {/* The strong match, arriving */}
      <g>
        {animate && (
          <>
            <animateTransform
              attributeName="transform"
              type="translate"
              values="0 -10;0 0;0 0;0 0"
              keyTimes="0;0.15;0.85;1"
              dur="3.6s"
              repeatCount="indefinite"
            />
            <animate
              attributeName="opacity"
              values="0;1;1;0.6"
              keyTimes="0;0.15;0.85;1"
              dur="3.6s"
              repeatCount="indefinite"
            />
          </>
        )}
        <rect
          x="110"
          y="32"
          width="60"
          height="32"
          rx="8"
          fill="#fff"
          stroke="#fcd34d"
          strokeWidth="1.5"
        />
        <circle cx="122" cy="48" r="7.5" fill={`url(#${bolt})`} />
        <path d="M123.4 42.5l-4.6 6.6h3.4l-1.2 4.4 4.6-6.6h-3.4z" fill="#fff" />
        <rect x="133" y="42" width="30" height="4" rx="2" fill="#92400e" opacity="0.55" />
        <rect x="133" y="50" width="20" height="3" rx="1.5" fill="#fde68a" />
      </g>
      <rect
        x="110"
        y="70"
        width="60"
        height="26"
        rx="8"
        fill="#fff"
        stroke="#fef3c7"
        strokeWidth="1.5"
      />
      <circle cx="121" cy="83" r="6" fill="#fde68a" />
      <rect x="131" y="78" width="30" height="4" rx="2" fill="#fde68a" />
      <rect x="131" y="85" width="18" height="3" rx="1.5" fill="#fef3c7" />
      <rect x="110" y="102" width="60" height="22" rx="8" fill="#fff" opacity="0.7" />

      {/* The bell, ringing */}
      <g transform="translate(222 48)">
        <g>
          {animate && (
            <animateTransform
              attributeName="transform"
              type="rotate"
              values="0 0 -16;-12 0 -16;10 0 -16;-6 0 -16;0 0 -16;0 0 -16"
              keyTimes="0;0.1;0.2;0.3;0.4;1"
              dur="2.4s"
              repeatCount="indefinite"
            />
          )}
          <path
            d="M0 -17c-7 0-11.5 5-11.5 11.5v7.5l-4 5.5h31l-4-5.5v-7.5C11.5-12 7-17 0-17z"
            fill={`url(#${bell})`}
          />
          <circle cx="0" cy="11" r="3.6" fill="#b45309" />
        </g>
        <circle cx="10" cy="-13" r="6" fill="#ef4444" stroke="#fff" strokeWidth="2" />
      </g>

      <circle cx="252" cy="78" r="2.2" fill="#fde68a" />
      <circle cx="84" cy="128" r="2" fill="#fcd34d" />
      <circle cx="26" cy="74" r="1.6" fill="#fde68a" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Priorities & search: a list ordered your way, a match filter         */
/* ------------------------------------------------------------------ */

function PrioritiesArt({ animate }: ArtProps) {
  const id = useId();
  const badge = `${id}-badge`;
  const rows = [
    { y: 58, w: 70 },
    { y: 86, w: 58 },
    { y: 114, w: 64 },
  ];
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={badge} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#60a5fa" />
          <stop offset="1" stopColor="#2563eb" />
        </linearGradient>
      </defs>

      {/* The list, ordered by what matters to you */}
      <rect
        x="70"
        y="28"
        width="134"
        height="118"
        rx="14"
        fill="#dbeafe"
        transform="rotate(4 137 87)"
      />
      <rect
        x="74"
        y="20"
        width="134"
        height="124"
        rx="14"
        fill="#fff"
        stroke="#bfdbfe"
        strokeWidth="1.5"
      />
      <path
        d="M88 30v12M84.5 38.5L88 42l3.5-3.5"
        stroke="#2563eb"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="98" y="32" width="50" height="5" rx="2.5" fill="#1e3a8a" opacity="0.55" />
      {rows.map(({ y, w }, i) => (
        <g key={y}>
          <circle cx="92" cy={y} r="9" fill={`url(#${badge})`} />
          <text x="92" y={y + 3.6} textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff">
            {i + 1}
          </text>
          <rect x="108" y={y - 5.5} width={w} height="5" rx="2.5" fill="#1e3a8a" opacity="0.4" />
          <rect x="108" y={y + 3} width={w - 26} height="4" rx="2" fill="#bfdbfe" />
          <rect x="182" y={y - 6} width="16" height="12" rx="6" fill="#dbeafe" />
        </g>
      ))}

      {/* A match filter, on */}
      <rect
        x="200"
        y="12"
        width="66"
        height="26"
        rx="13"
        fill="#fff"
        stroke="#93c5fd"
        strokeWidth="1.5"
      />
      <circle cx="215" cy="25" r="6.5" stroke="#dbeafe" strokeWidth="3" />
      <circle
        cx="215"
        cy="25"
        r="6.5"
        stroke="#2563eb"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={arc(6.5, 0.7)}
        transform="rotate(-90 215 25)"
      />
      <rect x="226" y="22.5" width="32" height="5" rx="2.5" fill="#93c5fd" />

      {/* A switch: only jobs you qualify for */}
      <rect x="16" y="40" width="42" height="24" rx="12" fill="#3b82f6" />
      <circle cx="46" cy="52" r="8.5" fill="#fff" />
      <Tick cx={46} cy={52} r={5} fill="#3b82f6" />

      {/* A slider, set */}
      <rect x="14" y="126" width="72" height="6" rx="3" fill="#dbeafe" />
      <rect x="14" y="126" width="46" height="6" rx="3" fill="#3b82f6">
        {animate && (
          <animate attributeName="width" values="30;58;30" dur="4s" repeatCount="indefinite" />
        )}
      </rect>
      <circle cx="60" cy="129" r="7.5" fill="#fff" stroke="#3b82f6" strokeWidth="2.5">
        {animate && (
          <animate attributeName="cx" values="44;72;44" dur="4s" repeatCount="indefinite" />
        )}
      </circle>

      <circle cx="232" cy="66" r="2.4" fill="#bfdbfe" />
      <circle cx="40" cy="96" r="1.8" fill="#93c5fd" />
      <circle cx="252" cy="122" r="2" fill="#dbeafe" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* How you compare: your band among applicants, first among equals      */
/* ------------------------------------------------------------------ */

function CompareArt({ animate }: ArtProps) {
  const id = useId();
  const you = `${id}-you`;
  const bars = [
    { x: 24, h: 30 },
    { x: 40, h: 50 },
    { x: 56, h: 40 },
    { x: 72, h: 76, you: true },
    { x: 88, h: 58 },
    { x: 104, h: 36 },
  ];
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={you} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#818cf8" />
          <stop offset="1" stopColor="#4338ca" />
        </linearGradient>
      </defs>

      {/* The applicants, by match: yours among the best */}
      <line
        x1="18"
        y1="134"
        x2="124"
        y2="134"
        stroke="#e0e7ff"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {bars.map(({ x, h, you: mine }) => (
        <rect
          key={x}
          x={x}
          y={134 - h}
          width="12"
          height={h}
          rx="4"
          fill={mine ? `url(#${you})` : x % 32 === 8 ? '#c7d2fe' : '#e0e7ff'}
        />
      ))}
      {/* A cup over yours */}
      <path d="M71 44h14v5a7 7 0 0 1-14 0z" fill="#fbbf24" />
      <path d="M71 46h-3a3 3 0 0 0 3 4M85 46h3a3 3 0 0 1-3 4" stroke="#f59e0b" strokeWidth="1.6" />
      <rect x="76.5" y="55" width="3" height="4" fill="#f59e0b" />
      <rect x="73" y="58.5" width="10" height="3" rx="1.5" fill="#f59e0b" />
      <rect x="54" y="24" width="48" height="14" rx="7" fill="#4f46e5" />
      <rect x="61" y="29.5" width="34" height="3" rx="1.5" fill="#fff" opacity="0.85" />

      {/* An employer's list: equal fits, yours first */}
      <rect
        x="146"
        y="22"
        width="120"
        height="116"
        rx="14"
        fill="#fff"
        stroke="#c7d2fe"
        strokeWidth="1.5"
      />
      <rect x="158" y="33" width="52" height="5" rx="2.5" fill="#312e81" opacity="0.55" />
      <rect
        x="154"
        y="48"
        width="104"
        height="26"
        rx="9"
        fill="#eef2ff"
        stroke="#a5b4fc"
        strokeWidth="1.5"
      >
        {animate && (
          <animate
            attributeName="stroke-opacity"
            values="1;0.35;1"
            dur="2.4s"
            repeatCount="indefinite"
          />
        )}
      </rect>
      <circle cx="168" cy="61" r="8" fill={`url(#${you})`} />
      <Person cx={168} cy={61} r={8} />
      <rect x="181" y="56" width="40" height="4" rx="2" fill="#312e81" opacity="0.5" />
      <rect x="181" y="64" width="26" height="3" rx="1.5" fill="#c7d2fe" />
      <circle cx="245" cy="61" r="7" fill="#f59e0b" />
      <path d="M245 56.2l1.5 3 3.3.4-2.4 2.3.6 3.3-3-1.6-3 1.6.6-3.3-2.4-2.3 3.3-.4z" fill="#fff" />
      {[86, 112].map((y) => (
        <g key={y}>
          <circle cx="168" cy={y} r="8" fill="#e0e7ff" />
          <rect x="181" y={y - 5} width="44" height="4" rx="2" fill="#c7d2fe" />
          <rect x="181" y={y + 3} width="28" height="3" rx="1.5" fill="#e0e7ff" />
        </g>
      ))}

      <circle cx="132" cy="40" r="2" fill="#c7d2fe" />
      <circle cx="20" cy="60" r="1.8" fill="#a5b4fc" />
      <circle cx="132" cy="112" r="2.2" fill="#e0e7ff" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Top visibility & boost: top of the search, a boost underway          */
/* ------------------------------------------------------------------ */

function VisibilityArt({ animate }: ArtProps) {
  const id = useId();
  const you = `${id}-you`;
  const flame = `${id}-flame`;
  // Seven days of boost: seven segments around the rocket
  const ring = 2 * Math.PI * 30;
  const segment = ring / 7;
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={you} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#38bdf8" />
          <stop offset="1" stopColor="#0284c7" />
        </linearGradient>
        <linearGradient id={flame} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fbbf24" />
          <stop offset="1" stopColor="#f97316" />
        </linearGradient>
      </defs>

      {/* A recruiter's search */}
      <rect
        x="22"
        y="16"
        width="168"
        height="24"
        rx="12"
        fill="#fff"
        stroke="#bae6fd"
        strokeWidth="1.5"
      />
      <circle cx="37" cy="27.5" r="5" stroke="#0284c7" strokeWidth="2.2" />
      <line
        x1="40.8"
        y1="31.3"
        x2="44.5"
        y2="35"
        stroke="#0284c7"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <rect x="52" y="25.5" width="74" height="4" rx="2" fill="#bae6fd" />

      {/* You, at the top */}
      <rect
        x="22"
        y="48"
        width="168"
        height="30"
        rx="10"
        fill="#fff"
        stroke="#38bdf8"
        strokeWidth="2"
      >
        {animate && (
          <animate
            attributeName="stroke-opacity"
            values="1;0.4;1"
            dur="2.6s"
            repeatCount="indefinite"
          />
        )}
      </rect>
      <circle cx="40" cy="63" r="9" fill={`url(#${you})`} />
      <Person cx={40} cy={63} r={9} />
      <rect x="55" y="57" width="58" height="5" rx="2.5" fill="#0c4a6e" opacity="0.55" />
      <rect x="55" y="66" width="36" height="4" rx="2" fill="#bae6fd" />
      <rect x="150" y="56" width="32" height="14" rx="7" fill="#0ea5e9" />
      <path
        d="M166 66v-6M163 62.5l3-3 3 3"
        stroke="#fff"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {[86, 114].map((y) => (
        <g key={y}>
          <rect
            x="26"
            y={y}
            width="160"
            height="24"
            rx="9"
            fill="#f8fafc"
            stroke="#e0f2fe"
            strokeWidth="1.5"
          />
          <circle cx="42" cy={y + 12} r="7" fill="#e0f2fe" />
          <rect x="55" y={y + 7} width="50" height="4" rx="2" fill="#cbd5e1" opacity="0.7" />
          <rect x="55" y={y + 14} width="30" height="3" rx="1.5" fill="#e2e8f0" />
        </g>
      ))}

      {/* The boost: seven days around a rocket */}
      <circle
        cx="236"
        cy="84"
        r="30"
        stroke="#bae6fd"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={`${(segment * 0.62).toFixed(1)} ${(segment * 0.38).toFixed(1)}`}
        transform="rotate(-90 236 84)"
      />
      <g>
        {animate && (
          <animateTransform
            attributeName="transform"
            type="translate"
            values="0 0;0 -4;0 0"
            dur="2.2s"
            repeatCount="indefinite"
          />
        )}
        <path
          d="M236 60c9 7 12 18 9 30h-18c-3-12 0-23 9-30z"
          fill="#fff"
          stroke="#7dd3fc"
          strokeWidth="1.5"
        />
        <circle cx="236" cy="76" r="5" fill="#0ea5e9" />
        <path d="M227 84l-7 9h8zM245 84l7 9h-8z" fill="#38bdf8" />
        <path d="M231 92c1 7 3 10 5 12 2-2 4-5 5-12z" fill={`url(#${flame})`}>
          {animate && (
            <animate attributeName="opacity" values="1;0.6;1" dur="0.5s" repeatCount="indefinite" />
          )}
        </path>
      </g>

      <circle cx="206" cy="24" r="2.2" fill="#bae6fd" />
      <circle cx="268" cy="44" r="1.8" fill="#7dd3fc" />
      <circle cx="204" cy="136" r="2" fill="#e0f2fe" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Verified badge: your profile, checked                               */
/* ------------------------------------------------------------------ */

function VerifiedArt({ animate }: ArtProps) {
  const id = useId();
  const avatar = `${id}-avatar`;
  const shield = `${id}-shield`;
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={avatar} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2dd4bf" />
          <stop offset="1" stopColor="#0d9488" />
        </linearGradient>
        <linearGradient id={shield} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5eead4" />
          <stop offset="1" stopColor="#0f766e" />
        </linearGradient>
      </defs>

      {/* The ID, checked once */}
      <rect
        x="28"
        y="44"
        width="104"
        height="70"
        rx="10"
        fill="#ccfbf1"
        transform="rotate(-8 80 79)"
      />
      <rect
        x="40"
        y="58"
        width="22"
        height="26"
        rx="4"
        fill="#99f6e4"
        transform="rotate(-8 80 79)"
      />

      {/* The profile recruiters see */}
      <rect
        x="46"
        y="28"
        width="132"
        height="100"
        rx="14"
        fill="#fff"
        stroke="#99f6e4"
        strokeWidth="1.5"
      />
      <circle cx="74" cy="60" r="16" fill={`url(#${avatar})`} />
      <Person cx={74} cy={60} r={16} />
      <rect x="98" y="51" width="56" height="6" rx="3" fill="#134e4a" opacity="0.6" />
      <Tick cx={163} cy={54} r={6} fill="#14b8a6" />
      <rect x="98" y="63" width="40" height="4" rx="2" fill="#99f6e4" />
      <rect x="58" y="92" width="44" height="10" rx="5" fill="#f0fdfa" stroke="#ccfbf1" />
      <rect x="108" y="92" width="34" height="10" rx="5" fill="#f0fdfa" stroke="#ccfbf1" />
      <rect x="58" y="108" width="96" height="4" rx="2" fill="#ccfbf1" />

      {/* The badge */}
      {animate && (
        <circle cx="216" cy="76" r="36" stroke="#5eead4" strokeWidth="2">
          <animate attributeName="r" values="36;46" dur="2.4s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.7;0" dur="2.4s" repeatCount="indefinite" />
        </circle>
      )}
      <path d="M216 40l30 11v22c0 19-13 31-30 36-17-5-30-17-30-36V51z" fill={`url(#${shield})`} />
      <path
        d="M203 74l9 9 17-18"
        stroke="#fff"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <circle cx="252" cy="122" r="2.4" fill="#99f6e4" />
      <circle cx="186" cy="22" r="1.8" fill="#5eead4" />
      <circle cx="30" cy="132" r="2" fill="#ccfbf1" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Premium Resume Builder: 15 templates, your colours, from your profile */
/* ------------------------------------------------------------------ */

function ResumeArt({ animate }: ArtProps) {
  const id = useId();
  const band = `${id}-band`;
  const clip = `${id}-clip`;
  const swatches = ['#1e5caf', '#0f766e', '#8c1d40', '#6b2d5c', '#a3401e'];
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={band} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#e879f9" />
          <stop offset="1" stopColor="#a21caf" />
        </linearGradient>
        <clipPath id={clip}>
          <rect x="104" y="20" width="82" height="114" rx="9" />
        </clipPath>
      </defs>

      {/* The templates, fanned */}
      <rect
        x="40"
        y="34"
        width="74"
        height="100"
        rx="9"
        fill="#fae8ff"
        transform="rotate(-12 77 84)"
      />
      <rect
        x="70"
        y="26"
        width="76"
        height="104"
        rx="9"
        fill="#fdf4ff"
        stroke="#f5d0fe"
        strokeWidth="1.5"
        transform="rotate(-5 108 78)"
      />

      {/* The one in front, from your profile */}
      <rect
        x="104"
        y="20"
        width="82"
        height="114"
        rx="9"
        fill="#fff"
        stroke="#f0abfc"
        strokeWidth="1.5"
      />
      <g clipPath={`url(#${clip})`}>
        <rect x="104" y="20" width="82" height="26" fill={`url(#${band})`} />
        <circle cx="119" cy="33" r="7" fill="#fff" opacity="0.9" />
        <rect x="131" y="28" width="40" height="4.5" rx="2.25" fill="#fff" />
        <rect x="131" y="36" width="26" height="3.5" rx="1.75" fill="#fff" opacity="0.7" />
        {[56, 66, 76, 92, 102, 112].map((y, i) => (
          <rect
            key={y}
            x="114"
            y={y}
            width={i % 3 === 0 ? 34 : i % 3 === 1 ? 62 : 50}
            height="4"
            rx="2"
            fill={i % 3 === 0 ? '#c026d3' : '#f5d0fe'}
            opacity={i % 3 === 0 ? 0.55 : 1}
          />
        ))}
      </g>

      {/* Your colour: the palette, one chosen */}
      <rect
        x="200"
        y="22"
        width="58"
        height="40"
        rx="10"
        fill="#fff"
        stroke="#f0abfc"
        strokeWidth="1.5"
      />
      {swatches.map((c, i) => (
        <circle key={c} cx={211 + (i % 3) * 18} cy={i < 3 ? 34 : 50} r="5.5" fill={c}>
          {animate && i === 1 && (
            <animate attributeName="r" values="5.5;7;5.5" dur="2.4s" repeatCount="indefinite" />
          )}
        </circle>
      ))}
      <circle
        cx="247"
        cy="50"
        r="5.5"
        fill="none"
        stroke="#d946ef"
        strokeWidth="1.5"
        strokeDasharray="2 2"
      />

      {/* Spacing and fonts: a slider and "Aa" */}
      <rect
        x="200"
        y="72"
        width="58"
        height="30"
        rx="10"
        fill="#fff"
        stroke="#f0abfc"
        strokeWidth="1.5"
      />
      <rect x="209" y="86" width="40" height="3" rx="1.5" fill="#f5d0fe" />
      <rect x="209" y="86" width="22" height="3" rx="1.5" fill="#d946ef" />
      <circle cx="231" cy="87.5" r="4" fill="#fff" stroke="#c026d3" strokeWidth="1.5">
        {animate && (
          <animate attributeName="cx" values="221;239;221" dur="3.2s" repeatCount="indefinite" />
        )}
      </circle>
      <path
        d="M206 104 C 198 104, 194 100, 190 96"
        stroke="#e879f9"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="3 4"
      />

      {/* Five resume versions */}
      {[204, 214, 224, 234, 244].map((cx, i) => (
        <circle key={cx} cx={cx} cy="138" r="3.5" fill={i === 0 ? '#d946ef' : '#f5d0fe'} />
      ))}

      <circle cx="28" cy="28" r="2" fill="#f5d0fe" />
      <circle cx="196" cy="72" r="1.8" fill="#f0abfc" />
      <circle cx="40" cy="146" r="2.2" fill="#fae8ff" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Direct lines: the recruiter's contact, Call or WhatsApp HR, support  */
/* ------------------------------------------------------------------ */

function ContactArt({ animate }: ArtProps) {
  const id = useId();
  const avatar = `${id}-avatar`;
  const call = `${id}-call`;
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={avatar} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fb7185" />
          <stop offset="1" stopColor="#be123c" />
        </linearGradient>
        <linearGradient id={call} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fda4af" />
          <stop offset="1" stopColor="#e11d48" />
        </linearGradient>
      </defs>

      <g stroke="#fecdd3" strokeWidth="2" strokeLinecap="round" strokeDasharray="3 5">
        <path d="M142 66 C 148 54, 150 50, 152 48" />
        <path d="M188 50 C 200 54, 206 62, 210 70" />
      </g>

      {/* The recruiter's contact, once shortlisted */}
      <rect
        x="22"
        y="40"
        width="120"
        height="86"
        rx="14"
        fill="#fff"
        stroke="#fecdd3"
        strokeWidth="1.5"
      />
      <circle cx="48" cy="66" r="13" fill={`url(#${avatar})`} />
      <Person cx={48} cy={66} r={13} />
      <rect x="68" y="58" width="58" height="5" rx="2.5" fill="#881337" opacity="0.5" />
      <rect x="68" y="68" width="36" height="4" rx="2" fill="#fecdd3" />
      <circle cx="40" cy="96" r="5.5" fill="#fff1f2" stroke="#fda4af" />
      <path
        d="M37.5 94.5c0 2.2 1.5 3.8 3.6 3.8l.8-1-1.2-.7-.6.5c-.6-.3-1.1-.8-1.4-1.4l.5-.6-.7-1.2z"
        fill="#e11d48"
      />
      <rect x="50" y="94" width="58" height="4" rx="2" fill="#fecdd3" />
      <rect x="34.5" y="107.5" width="11" height="8" rx="1.5" fill="#fff1f2" stroke="#fda4af" />
      <path d="M35.5 108.5l4.5 3.4 4.5-3.4" stroke="#e11d48" strokeWidth="1" />
      <rect x="50" y="110" width="66" height="4" rx="2" fill="#fecdd3" />

      {/* Call HR */}
      {animate && (
        <circle cx="170" cy="44" r="18" stroke="#fda4af" strokeWidth="2">
          <animate attributeName="r" values="18;28" dur="2s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.7;0" dur="2s" repeatCount="indefinite" />
        </circle>
      )}
      <circle cx="170" cy="44" r="18" fill={`url(#${call})`} />
      <path
        d="M162 38.5c0 8 5.5 13.5 13.5 13.5l3-3.5-4.6-2.7-2.2 1.9c-2.2-1.1-4-2.9-5.1-5.1l1.9-2.2-2.7-4.6z"
        fill="#fff"
      />

      {/* WhatsApp HR, a reply on its way */}
      <rect
        x="196"
        y="70"
        width="66"
        height="40"
        rx="14"
        fill="#dcfce7"
        stroke="#86efac"
        strokeWidth="1.5"
      />
      <path
        d="M206 108l-6 10 13-6"
        fill="#dcfce7"
        stroke="#86efac"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {[215, 229, 243].map((cx, i) => (
        <circle key={cx} cx={cx} cy="90" r="3.6" fill="#16a34a">
          {animate && (
            <animate
              attributeName="opacity"
              values="0.25;1;0.25"
              dur="1.2s"
              begin={`${i * 0.2}s`}
              repeatCount="indefinite"
            />
          )}
        </circle>
      ))}

      {/* Priority support */}
      <circle cx="174" cy="128" r="15" fill="#fff" stroke="#fecdd3" strokeWidth="1.5" />
      <path
        d="M166 129v-2a8 8 0 0 1 16 0v2"
        stroke="#e11d48"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <rect x="164" y="127" width="4.5" height="7" rx="2" fill="#e11d48" />
      <rect x="179.5" y="127" width="4.5" height="7" rx="2" fill="#e11d48" />

      <circle cx="262" cy="40" r="2.2" fill="#fecdd3" />
      <circle cx="148" cy="100" r="1.8" fill="#fda4af" />
      <circle cx="252" cy="138" r="2" fill="#ffe4e6" />
    </svg>
  );
}

/** Each capability's illustration (catalog.ts `art`). */
export const PREMIUM_ART: Record<PremiumArtName, (props: ArtProps) => React.JSX.Element> = {
  coach: CoachArt,
  oneStep: OneStepArt,
  alerts: AlertsArt,
  priorities: PrioritiesArt,
  compare: CompareArt,
  visibility: VisibilityArt,
  verified: VerifiedArt,
  resume: ResumeArt,
  contact: ContactArt,
  fresher: FresherArt,
  careerMove: CareerMoveArt,
  stageAlerts: StageAlertsArt,
  pay: PayArt,
  anonymous: AnonymousArt,
};
