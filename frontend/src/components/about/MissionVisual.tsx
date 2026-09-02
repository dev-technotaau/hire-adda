/**
 * MissionVisual — "Threshold", the About page's Our Mission illustration.
 *
 * A lit doorway with a figure stepping through it, light spilling forward onto
 * the floor. It is the section's own first sentence made literal — "the right
 * job can change a life" — and the last one too, "take the next step".
 *
 * WHY AN EMBLEM AND NOT A DIAGRAM. Two previous attempts here failed the same
 * way, and the failure is worth recording so it is not repeated a third time:
 *
 *   1. Two cards joined by a chain-link glyph. The cards were rounded rects
 *      full of grey pill rows — the universal LOADING SKELETON pattern — and
 *      "two cards plus a link" is the most generic marketplace stock image
 *      there is.
 *   2. "Level Ground": unequal plinths each topped by a coloured riser reaching
 *      one shared line. The idea was sound (unequal starts, equal outcome) but
 *      it RENDERED AS A BAR CHART — analytical, mechanical, monotone, and it
 *      had to be decoded before it meant anything.
 *
 * Both mistakes were the same mistake: drawing DATA. A mission section is the
 * emotional beat of the page; it should land before the reader thinks about it.
 * `ValuesCompass`, two sections below, works precisely because it is a single
 * warm emblem rather than an information graphic — this now matches that
 * register instead of fighting it.
 *
 * THE BRAND PAIR, AND ONLY THE BRAND PAIR. Blue #1E5CAF frame, amber #F5880A
 * light — the same two colours as the logo. No third hue: earlier experiments
 * with violet and teal read as carnival rather than warmth.
 *
 * FOUR THINGS THAT LOOK LIKE DETAILS AND ARE NOT:
 *
 *   · The frame path is OPEN at the base. Closing it put a rail across the
 *     bottom which, with a dark figure inside the arch, read unmistakably as a
 *     PADLOCK — shackle and body. A doorway has no bottom rail anyway.
 *   · The opening uses a RADIAL gradient centred high, so the source reads as
 *     being beyond the door. A linear top-to-bottom ramp put the brightest warm
 *     on the floor, which is backwards and looked like spilled paint.
 *   · The figure is small and off-centre. Filling the arch made it the subject
 *     and reinforced the padlock silhouette; standing aside makes it a person
 *     at a threshold.
 *   · The shadow falls TOWARD the viewer, away from the opening. It is the only
 *     cue that the figure is backlit, and it costs one path.
 *
 * Unboxed, matching the Values section. Static, server-safe, zero JS, zero
 * image weight, crisp at any size.
 */

/** Doorway geometry. Kept as constants so the three paths cannot drift apart. */
const L = 150;
const R = 370;
const BASE = 384;
const SPRING = 196;
const RAD = 110;
/** Figure's centre line — deliberately left of the opening's centre (260). */
const FX = 238;

/** Filled opening. Closed, because a fill needs to be. */
const FILL = `M${L} ${BASE} L${L} ${SPRING} A${RAD} ${RAD} 0 0 1 ${R} ${SPRING} L${R} ${BASE} Z`;
/** The frame. OPEN at the base — see the padlock note above. */
const OPEN = `M${L} ${BASE} L${L} ${SPRING} A${RAD} ${RAD} 0 0 1 ${R} ${SPRING} L${R} ${BASE}`;
/** Inset line suggesting the wall's thickness. */
const REVEAL = `M${L + 13} ${BASE} L${L + 13} ${SPRING} A${RAD - 13} ${RAD - 13} 0 0 1 ${R - 13} ${SPRING} L${R - 13} ${BASE}`;

export default function MissionVisual() {
  return (
    <div className="flex justify-center lg:justify-end">
      <div className="w-full max-w-lg">
        <svg
          viewBox="0 0 520 470"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="h-auto w-full"
          role="img"
          aria-label="A lit doorway with a figure stepping through it and light spilling forward onto the floor"
        >
          <defs>
            {/* Radial, centred above the middle: the light is BEYOND the door,
                not pooled on its floor. */}
            <radialGradient id="mv-beyond" cx="0.5" cy="0.46" r="0.62">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="0.45" stopColor="#fff1d6" />
              <stop offset="0.8" stopColor="#fcc879" />
              <stop offset="1" stopColor="#f5a13a" />
            </radialGradient>
            <linearGradient id="mv-spill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#f5880a" stopOpacity="0.30" />
              <stop offset="1" stopColor="#f5880a" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="mv-shadow" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#12305f" stopOpacity="0.20" />
              <stop offset="1" stopColor="#12305f" stopOpacity="0" />
            </linearGradient>
            <radialGradient id="mv-halo" cx="0.5" cy="0.5" r="0.5">
              <stop offset="0" stopColor="#f5880a" stopOpacity="0.26" />
              <stop offset="1" stopColor="#f5880a" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="mv-frame" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#1e5caf" />
              <stop offset="1" stopColor="#12305f" />
            </linearGradient>
          </defs>

          {/* Warm bloom around the whole doorway — the light is strong enough to
              wash the wall it sits in. */}
          <ellipse cx="260" cy="262" rx="240" ry="210" fill="url(#mv-halo)" />

          {/* Light thrown forward across the floor, toward the reader. */}
          <path d={`M${L} ${BASE} L${R} ${BASE} L474 460 L46 460 Z`} fill="url(#mv-spill)" />

          <path d={FILL} fill="url(#mv-beyond)" />

          {/* The figure's shadow falls toward the viewer because the light is
              behind them. Without it the figure reads as pasted on. */}
          <path
            d={`M${FX - 17} ${BASE} L${FX + 17} ${BASE} L${FX + 40} 454 L${FX - 46} 454 Z`}
            fill="url(#mv-shadow)"
          />

          {/* Seen from behind, mid-stride into the opening. No face, no detail —
              it has to be anyone. */}
          <g fill="#12305f">
            <circle cx={FX} cy="300" r="12" />
            <path d={`M${FX} 317 c-15 0 -24 10 -24 24 v43 h48 v-43 c0 -14 -9 -24 -24 -24 z`} />
          </g>

          <path d={REVEAL} stroke="#12305f" strokeWidth="2" strokeOpacity="0.18" />
          <path
            d={OPEN}
            stroke="url(#mv-frame)"
            strokeWidth="13"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Floor drawn ONLY outside the opening. A single line straight across
              would put a bar under the arch and bring the padlock back. */}
          <line
            x1="40"
            y1={BASE}
            x2={L - 8}
            y2={BASE}
            stroke="#cbd5e1"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <line
            x1={R + 8}
            y1={BASE}
            x2="480"
            y2={BASE}
            stroke="#cbd5e1"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>

        <p className="mt-5 text-center text-sm font-medium text-[var(--text-secondary)]">
          The right job can change a life.
        </p>
      </div>
    </div>
  );
}
