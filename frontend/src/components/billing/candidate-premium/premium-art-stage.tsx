'use client';

import { useId } from 'react';
import type { ArtProps } from './premium-art';

/**
 * Candidate Premium's career-stage illustrations (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md §9.1): the Fresher toolkit,
 * the Career-move toolkit, stage alerts, pay insights and the anonymous
 * profile, in the language of premium-art.tsx: 280×160, transparent, white
 * cards with soft strokes, gradient tiles, a few dots. Each moves a little
 * only when `animate` (the device allows motion).
 */

/* ------------------------------------------------------------------ */
/* Fresher toolkit: the skill that opens the most jobs, a project for it */
/* ------------------------------------------------------------------ */

export function FresherArt({ animate }: ArtProps) {
  const id = useId();
  const cap = `${id}-cap`;
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={cap} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fb923c" />
          <stop offset="1" stopColor="#d97706" />
        </linearGradient>
      </defs>

      {/* The cap */}
      <rect x="26" y="26" width="48" height="48" rx="14" fill={`url(#${cap})`} />
      <path d="M50 38l15 7-15 7-15-7z" fill="#fff" />
      <path d="M41 49v6c0 2.5 4 4.5 9 4.5s9-2 9-4.5v-6l-9 4z" fill="#fff" opacity="0.9" />
      <path d="M64 46v9" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />

      {/* "Add SQL: 120 more jobs" */}
      <rect
        x="92"
        y="22"
        width="160"
        height="46"
        rx="12"
        fill="#fff"
        stroke="#fed7aa"
        strokeWidth="1.5"
      />
      <rect x="104" y="34" width="44" height="22" rx="11" fill="#ffedd5" />
      <path d="M113 45h10M118 40v10" stroke="#ea580c" strokeWidth="2.2" strokeLinecap="round" />
      <rect x="128" y="41" width="14" height="8" rx="4" fill="#ea580c" opacity="0.8" />
      <rect x="158" y="34" width="80" height="6" rx="3" fill="#9a3412" opacity="0.45" />
      <rect x="158" y="46" width="44" height="6" rx="3" fill="#fdba74" />
      <rect x="206" y="46" width="32" height="6" rx="3" fill="#fed7aa">
        {animate && (
          <animate
            attributeName="width"
            values="4;32;32"
            keyTimes="0;0.4;1"
            dur="3s"
            repeatCount="indefinite"
          />
        )}
      </rect>

      {/* The project that proves it */}
      <rect
        x="92"
        y="80"
        width="160"
        height="58"
        rx="12"
        fill="#fff"
        stroke="#fed7aa"
        strokeWidth="1.5"
      />
      <rect
        x="104"
        y="92"
        width="22"
        height="22"
        rx="7"
        fill="#fff7ed"
        stroke="#fdba74"
        strokeWidth="1.2"
      />
      <path d="M110 108l8-8M114 98l4 4" stroke="#ea580c" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="134" y="93" width="70" height="5" rx="2.5" fill="#9a3412" opacity="0.4" />
      <rect x="134" y="103" width="96" height="4" rx="2" fill="#fed7aa" />
      <rect x="134" y="111" width="82" height="4" rx="2" fill="#ffedd5" />
      <rect x="104" y="122" width="134" height="8" rx="4" fill="#fff7ed" />
      <circle cx="110" cy="126" r="2" fill="#f97316" />

      {/* Linked */}
      <path
        d="M74 60 C84 70 84 88 92 100"
        stroke="#fdba74"
        strokeWidth="2"
        strokeDasharray="3 5"
        strokeLinecap="round"
      />
      <circle cx="40" cy="120" r="12" fill="#fff" stroke="#fed7aa" strokeWidth="1.5" />
      <path
        d="M34.5 120l4 4 7.5-8"
        stroke="#16a34a"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <circle cx="264" cy="30" r="2.2" fill="#fdba74" />
      <circle cx="80" cy="140" r="1.8" fill="#fed7aa" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Career-move toolkit: the next level, and pay against your CTC         */
/* ------------------------------------------------------------------ */

export function CareerMoveArt({ animate }: ArtProps) {
  const id = useId();
  const up = `${id}-up`;
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={up} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#06b6d4" />
          <stop offset="1" stopColor="#0284c7" />
        </linearGradient>
      </defs>

      {/* The levels */}
      <rect
        x="26"
        y="108"
        width="44"
        height="30"
        rx="8"
        fill="#ecfeff"
        stroke="#a5f3fc"
        strokeWidth="1.5"
      />
      <rect
        x="76"
        y="84"
        width="44"
        height="54"
        rx="8"
        fill="#cffafe"
        stroke="#a5f3fc"
        strokeWidth="1.5"
      />
      <rect x="126" y="56" width="44" height="82" rx="8" fill={`url(#${up})`} />
      <rect x="135" y="66" width="26" height="5" rx="2.5" fill="#fff" opacity="0.9" />
      <rect x="135" y="76" width="18" height="4" rx="2" fill="#fff" opacity="0.6" />

      {/* You, stepping up */}
      <g>
        {animate && (
          <animateTransform
            attributeName="transform"
            type="translate"
            values="0 0;0 -6;0 0"
            keyTimes="0;0.5;1"
            dur="2.4s"
            repeatCount="indefinite"
          />
        )}
        <circle cx="98" cy="70" r="9" fill="#0891b2" />
        <circle cx="98" cy="67.5" r="3.2" fill="#fff" />
        <path d="M92.5 75a5.5 5.5 0 0 1 11 0z" fill="#fff" />
      </g>
      <path
        d="M108 64 C116 54 122 50 130 48"
        stroke="#22d3ee"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="3 4"
      />
      <path
        d="M126 44l6 4-6.5 3"
        stroke="#22d3ee"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* "+25–40% over your CTC" */}
      <rect
        x="184"
        y="24"
        width="76"
        height="44"
        rx="12"
        fill="#fff"
        stroke="#a5f3fc"
        strokeWidth="1.5"
      />
      <rect x="194" y="34" width="38" height="12" rx="6" fill="#dcfce7" />
      <path
        d="M199 43l4-4 3 3 5-5"
        stroke="#16a34a"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="216" y="38" width="12" height="4" rx="2" fill="#16a34a" opacity="0.7" />
      <rect x="194" y="52" width="54" height="5" rx="2.5" fill="#a5f3fc" />

      {/* The step that gets you there */}
      <rect
        x="184"
        y="80"
        width="76"
        height="40"
        rx="12"
        fill="#fff"
        stroke="#cffafe"
        strokeWidth="1.5"
      />
      <rect
        x="194"
        y="92"
        width="16"
        height="16"
        rx="5"
        fill="#ecfeff"
        stroke="#67e8f9"
        strokeWidth="1.2"
      />
      <path d="M198 100h8M202 96v8" stroke="#0891b2" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="216" y="94" width="34" height="4" rx="2" fill="#155e75" opacity="0.45" />
      <rect x="216" y="102" width="24" height="4" rx="2" fill="#cffafe" />

      <circle cx="40" cy="30" r="2.2" fill="#a5f3fc" />
      <circle cx="262" cy="136" r="2" fill="#67e8f9" />
      <circle cx="176" cy="146" r="1.6" fill="#a5f3fc" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Stage alerts: a walk-in near you, your notice, your batch            */
/* ------------------------------------------------------------------ */

export function StageAlertsArt({ animate }: ArtProps) {
  const id = useId();
  const tile = `${id}-tile`;
  const rows = [
    { y: 30, fill: '#fae8ff', stroke: '#f0abfc', icon: 'pin' },
    { y: 70, fill: '#f3e8ff', stroke: '#d8b4fe', icon: 'cal' },
    { y: 110, fill: '#ede9fe', stroke: '#c4b5fd', icon: 'cap' },
  ] as const;
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={tile} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a855f7" />
          <stop offset="1" stopColor="#c026d3" />
        </linearGradient>
      </defs>

      {/* The bell */}
      <rect x="26" y="52" width="56" height="56" rx="16" fill={`url(#${tile})`} />
      <g transform="translate(54 80)">
        <g>
          {animate && (
            <animateTransform
              attributeName="transform"
              type="rotate"
              values="0 0 -12;-12 0 -12;10 0 -12;-6 0 -12;0 0 -12;0 0 -12"
              keyTimes="0;0.1;0.2;0.3;0.4;1"
              dur="2.6s"
              repeatCount="indefinite"
            />
          )}
          <path d="M0 -13c-5.5 0-9 4-9 9v6l-3 4h24l-3-4v-6c0-5-3.5-9-9-9z" fill="#fff" />
          <circle cx="0" cy="9" r="2.8" fill="#fff" opacity="0.85" />
        </g>
      </g>

      {/* Three kinds of alert */}
      {rows.map((r, i) => (
        <g key={r.y}>
          <path
            d={`M82 80 C${96 + i * 2} 80 ${96 + i * 2} ${r.y + 14} 108 ${r.y + 14}`}
            stroke="#e9d5ff"
            strokeWidth="1.6"
            strokeDasharray="3 4"
            strokeLinecap="round"
          />
          <rect
            x="108"
            y={r.y}
            width="146"
            height="28"
            rx="9"
            fill="#fff"
            stroke={r.stroke}
            strokeWidth="1.5"
          />
          <rect x="116" y={r.y + 5} width="18" height="18" rx="6" fill={r.fill} />
          {r.icon === 'pin' && (
            <path
              d={`M125 ${r.y + 8.5}c-3 0-5 2.2-5 5 0 3.6 5 8.5 5 8.5s5-4.9 5-8.5c0-2.8-2-5-5-5z`}
              fill="#c026d3"
            />
          )}
          {r.icon === 'cal' && (
            <>
              <rect
                x="119.5"
                y={r.y + 9}
                width="11"
                height="10"
                rx="2"
                stroke="#9333ea"
                strokeWidth="1.5"
              />
              <path d={`M119.5 ${r.y + 12.5}h11`} stroke="#9333ea" strokeWidth="1.5" />
            </>
          )}
          {r.icon === 'cap' && <path d={`M125 ${r.y + 9}l7 3.5-7 3.5-7-3.5z`} fill="#7c3aed" />}
          <rect
            x="142"
            y={r.y + 8}
            width={64 - i * 8}
            height="5"
            rx="2.5"
            fill="#581c87"
            opacity="0.4"
          />
          <rect
            x="142"
            y={r.y + 17}
            width={40 + i * 6}
            height="4"
            rx="2"
            fill={r.stroke}
            opacity="0.7"
          />
          <circle cx="242" cy={r.y + 14} r="4" fill="#a855f7" opacity={i === 0 ? 1 : 0.35}>
            {animate && i === 0 && (
              <animate
                attributeName="opacity"
                values="1;0.3;1"
                dur="1.6s"
                repeatCount="indefinite"
              />
            )}
          </circle>
        </g>
      ))}
      <circle cx="40" cy="30" r="2.2" fill="#e9d5ff" />
      <circle cx="58" cy="136" r="1.8" fill="#f0abfc" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Pay insights: the middle half of what jobs pay, and where you sit    */
/* ------------------------------------------------------------------ */

export function PayArt({ animate }: ArtProps) {
  const id = useId();
  const band = `${id}-band`;
  const tile = `${id}-tile`;
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={band} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#bef264" />
          <stop offset="1" stopColor="#22c55e" />
        </linearGradient>
        <linearGradient id={tile} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#84cc16" />
          <stop offset="1" stopColor="#16a34a" />
        </linearGradient>
      </defs>

      {/* ₹ */}
      <rect x="26" y="24" width="48" height="48" rx="14" fill={`url(#${tile})`} />
      <path
        d="M41 36h18M41 43h18M45 36c9 0 9 12 0 12h-4l11 12"
        stroke="#fff"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* The range card */}
      <rect
        x="88"
        y="22"
        width="166"
        height="70"
        rx="14"
        fill="#fff"
        stroke="#d9f99d"
        strokeWidth="1.5"
      />
      <rect x="102" y="34" width="70" height="6" rx="3" fill="#365314" opacity="0.45" />
      <rect x="102" y="58" width="138" height="8" rx="4" fill="#f7fee7" />
      <rect x="140" y="58" width="62" height="8" rx="4" fill={`url(#${band})`} />
      <path d="M171 54v16" stroke="#15803d" strokeWidth="2" strokeLinecap="round" />
      {/* You */}
      <g>
        {animate && (
          <animateTransform
            attributeName="transform"
            type="translate"
            values="-14 0;8 0;-14 0"
            keyTimes="0;0.5;1"
            dur="3.6s"
            repeatCount="indefinite"
          />
        )}
        <circle cx="186" cy="80" r="6.5" fill="#fff" stroke="#16a34a" strokeWidth="2" />
        <circle cx="186" cy="80" r="2.4" fill="#16a34a" />
      </g>
      <rect x="102" y="74" width="26" height="4" rx="2" fill="#d9f99d" />
      <rect x="214" y="74" width="26" height="4" rx="2" fill="#d9f99d" />

      {/* By city and company size */}
      <rect
        x="88"
        y="102"
        width="80"
        height="38"
        rx="12"
        fill="#fff"
        stroke="#ecfccb"
        strokeWidth="1.5"
      />
      <path
        d="M102 112c-3 0-5 2.2-5 5 0 3.6 5 8.5 5 8.5s5-4.9 5-8.5c0-2.8-2-5-5-5z"
        fill="#65a30d"
      />
      <rect x="114" y="113" width="40" height="4" rx="2" fill="#365314" opacity="0.4" />
      <rect x="114" y="121" width="28" height="4" rx="2" fill="#d9f99d" />
      <rect
        x="174"
        y="102"
        width="80"
        height="38"
        rx="12"
        fill="#fff"
        stroke="#ecfccb"
        strokeWidth="1.5"
      />
      <rect x="186" y="112" width="6" height="14" rx="1.5" fill="#bef264" />
      <rect x="194" y="116" width="6" height="10" rx="1.5" fill="#86efac" />
      <rect x="202" y="110" width="6" height="16" rx="1.5" fill="#4ade80" />
      <rect x="214" y="113" width="28" height="4" rx="2" fill="#365314" opacity="0.4" />
      <rect x="214" y="121" width="20" height="4" rx="2" fill="#d9f99d" />

      <circle cx="44" cy="100" r="2.2" fill="#d9f99d" />
      <circle cx="62" cy="134" r="1.8" fill="#bef264" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Anonymous profile: experience shown, who you are kept back            */
/* ------------------------------------------------------------------ */

export function AnonymousArt({ animate }: ArtProps) {
  const id = useId();
  const tile = `${id}-tile`;
  return (
    <svg viewBox="0 0 280 160" fill="none" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id={tile} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#64748b" />
          <stop offset="1" stopColor="#1e293b" />
        </linearGradient>
      </defs>

      {/* The profile card an employer sees */}
      <rect
        x="30"
        y="20"
        width="150"
        height="120"
        rx="16"
        fill="#fff"
        stroke="#e2e8f0"
        strokeWidth="1.5"
      />
      <circle cx="62" cy="54" r="18" fill={`url(#${tile})`} />
      <path
        d="M53 52c3-2.5 6-2.5 9 0M62 52c3-2.5 6-2.5 9 0"
        stroke="#fff"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <rect x="52" y="60" width="20" height="3" rx="1.5" fill="#fff" opacity="0.6" />
      {/* The name, kept back */}
      <rect x="88" y="42" width="72" height="8" rx="4" fill="#e2e8f0" />
      <rect x="88" y="42" width="72" height="8" rx="4" fill="#cbd5e1" opacity="0.6">
        {animate && (
          <animate
            attributeName="opacity"
            values="0.6;0.25;0.6"
            dur="2.8s"
            repeatCount="indefinite"
          />
        )}
      </rect>
      <rect x="88" y="56" width="52" height="5" rx="2.5" fill="#334155" opacity="0.45" />
      {/* What it shows: years, skills, the city */}
      <rect x="46" y="84" width="40" height="14" rx="7" fill="#f1f5f9" />
      <rect x="92" y="84" width="34" height="14" rx="7" fill="#f1f5f9" />
      <rect x="132" y="84" width="32" height="14" rx="7" fill="#f1f5f9" />
      <rect x="46" y="106" width="118" height="5" rx="2.5" fill="#e2e8f0" />
      <rect x="46" y="116" width="90" height="5" rx="2.5" fill="#f1f5f9" />

      {/* "Request to connect" and your answer */}
      <rect
        x="192"
        y="34"
        width="66"
        height="30"
        rx="10"
        fill="#fff"
        stroke="#cbd5e1"
        strokeWidth="1.5"
      />
      <rect x="202" y="44" width="34" height="5" rx="2.5" fill="#334155" opacity="0.5" />
      <rect x="202" y="53" width="22" height="4" rx="2" fill="#e2e8f0" />
      <path
        d="M225 64 v14"
        stroke="#cbd5e1"
        strokeWidth="1.6"
        strokeDasharray="3 3"
        strokeLinecap="round"
      />
      <rect x="192" y="80" width="66" height="30" rx="10" fill="#0f172a" />
      <path
        d="M205 95l4 4 8-8"
        stroke="#86efac"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="222" y="92" width="26" height="5" rx="2.5" fill="#fff" opacity="0.8" />

      <circle cx="268" cy="128" r="2.2" fill="#cbd5e1" />
      <circle cx="190" cy="140" r="1.8" fill="#e2e8f0" />
    </svg>
  );
}
