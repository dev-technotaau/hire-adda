/**
 * HiringJourneyArt — the How-It-Works section's right-hand visual.
 *
 * WHY THIS REPLACED THE BROWSER MOCKUP
 * The hero already carries a hand-authored product mockup (HeroShowcase): a
 * hiring console with a search bar, ranked job rows and match rings. The old
 * visual here was a second, thinner mockup of the SAME thing — another window
 * chrome, another list of job rows, another set of match percentages, a screen
 * further down the page. Two product shots in one scroll is one product shot
 * and an echo, and the echo always loses.
 *
 * It also failed its own brief. The section promises "three simple steps"; the
 * mockup showed a finished search result — an END STATE, not a process — so the
 * art contradicted the copy sitting beside it.
 *
 * The two visuals now sit in different REGISTERS, which is the actual fix:
 *   hero         = literal    — "this is the product"
 *   how-it-works = conceptual — "this is the idea"
 *
 * Constraints that follow, and that anything replacing this must keep:
 * no window chrome, no search field, no job rows, no match percentages. All
 * four are the hero's vocabulary now, and reusing them recreates the echo.
 *
 * WHY A RISING ARC
 * Every other band on this page is rectilinear — cards, chips, grids, sliders.
 * One organic curve carrying three moments is the only shape the page does not
 * already contain, so it reads as deliberate rather than as more of the same.
 * It climbs left-to-right because the subject is progress, and it rhymes with
 * the numbered rail in the left column without repeating it.
 *
 * WHY NO SKELETON BARS
 * An earlier pass drew the profile as a card of short grey bars. That is the
 * same mistake the mockup this replaces had already been corrected for once:
 * rounded grey rectangles read as a LOADING STATE, not as a person. Step one is
 * a document and a face instead — both legible at a glance and at any size.
 *
 * NO AMBIENT ANIMATION — inherited deliberately from the mockup this replaces.
 * The hero above runs a GSAP timeline; a second always-on animation here would
 * cost frames on every scroll past it, for decoration nobody is looking at.
 * Everything is authored in its finished state and moves only on hover, which
 * is free until the pointer arrives — and `motion-reduce` opts out of that too.
 *
 * Presentational and JS-free, so it stays a Server Component.
 */

/**
 * Opportunities around the matching core.
 * `on` = locked to this candidate: filled, connected, and drawn last so it sits
 * above the ring. The unlocked ones are what make a match look like a CHOICE.
 */
const ORBIT = [
  { x: 168, y: 250, on: false, r: 20 },
  { x: 286, y: 168, on: false, r: 18 },
  { x: 400, y: 268, on: true, r: 23 },
  { x: 214, y: 372, on: true, r: 23 },
  { x: 352, y: 388, on: false, r: 19 },
] as const;

/** Rays fanning out of the core — drawn as angles so they read as convergence. */
const RAYS = [12, 58, 104, 150, 196, 242, 288, 334] as const;

export default function HiringJourneyArt() {
  return (
    <div
      role="img"
      aria-label="An illustration of the hiring journey: a profile is created, opportunities are matched to it, and an offer is awarded."
      className="group relative mx-auto w-full max-w-xl"
    >
      <svg
        viewBox="0 0 560 560"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-auto w-full overflow-visible"
      >
        <defs>
          {/* Brand tokens resolved once. Hard-coded rather than var(): SVG
              gradient stops do not inherit CSS custom properties reliably
              across browsers, and this art is brand-fixed either way. */}
          <linearGradient id="hj-path" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stopColor="#1e5caf" />
            <stop offset="52%" stopColor="#0ea5e9" />
            <stop offset="100%" stopColor="#f5880a" />
          </linearGradient>
          <linearGradient id="hj-blue" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#3b7fd0" />
            <stop offset="100%" stopColor="#1e5caf" />
          </linearGradient>
          <linearGradient id="hj-sky" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#5ac8fa" />
            <stop offset="100%" stopColor="#0284c7" />
          </linearGradient>
          <linearGradient id="hj-amber" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fcc44d" />
            <stop offset="100%" stopColor="#f5880a" />
          </linearGradient>
          <radialGradient id="hj-glow" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.16" />
            <stop offset="70%" stopColor="#0ea5e9" stopOpacity="0.05" />
            <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="hj-fadegrad" cx="0.5" cy="0.5" r="0.66">
            <stop offset="0%" stopColor="#fff" />
            <stop offset="62%" stopColor="#fff" stopOpacity="0.5" />
            <stop offset="100%" stopColor="#000" />
          </radialGradient>
          <pattern id="hj-dots" width="24" height="24" patternUnits="userSpaceOnUse">
            <circle cx="1.5" cy="1.5" r="1.5" fill="#1e5caf" fillOpacity="0.11" />
          </pattern>
          <mask id="hj-fade">
            <rect x="0" y="0" width="560" height="560" fill="url(#hj-fadegrad)" />
          </mask>
          {/* One soft shadow, reused. Cheap: a single blur, no colour matrix. */}
          <filter id="hj-lift" x="-40%" y="-40%" width="180%" height="180%">
            <feDropShadow dx="0" dy="6" stdDeviation="9" floodColor="#0f172a" floodOpacity="0.14" />
          </filter>
        </defs>

        {/* ── Ground ───────────────────────────────────────────────────────
            The dot field fades at the edges rather than ending on a hard
            rectangle, so the art sits in the section instead of on top of it. */}
        <rect x="0" y="0" width="560" height="560" fill="url(#hj-dots)" mask="url(#hj-fade)" />
        <circle cx="284" cy="284" r="196" fill="url(#hj-glow)" />
        <circle cx="284" cy="284" r="126" stroke="#0ea5e9" strokeOpacity="0.16" />
        <circle cx="284" cy="284" r="168" stroke="#0ea5e9" strokeOpacity="0.11" />
        <circle
          cx="284"
          cy="284"
          r="212"
          stroke="#0ea5e9"
          strokeOpacity="0.09"
          strokeDasharray="3 8"
        />

        {/* ── The journey ──────────────────────────────────────────────────
            Drawn twice: a wide soft stroke for presence, the crisp gradient on
            top. The dashes past the seal say the story continues — the thing
            the old end-state mockup could not say. */}
        <path
          d="M96 470 C 176 462 198 386 262 336 C 330 282 372 178 452 108"
          stroke="url(#hj-path)"
          strokeOpacity="0.13"
          strokeWidth="16"
          strokeLinecap="round"
        />
        <path
          d="M96 470 C 176 462 198 386 262 336 C 330 282 372 178 452 108"
          stroke="url(#hj-path)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d="M452 108 C 476 88 492 72 510 52"
          stroke="#f5880a"
          strokeOpacity="0.4"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray="2 10"
        />

        {/* ── 02 · The match ───────────────────────────────────────────────
            Behind the two end nodes so the path reads as passing THROUGH it.
            Opportunities sit on the ring; two have locked on, which is what
            makes this a match rather than a cluster. */}
        <g>
          <g
            className="transition-transform duration-[1200ms] ease-out group-hover:rotate-90 motion-reduce:transform-none"
            style={{ transformOrigin: '284px 284px' }}
          >
            {RAYS.map((deg) => (
              <line
                key={deg}
                x1="284"
                y1="284"
                x2="284"
                y2="216"
                stroke="#0ea5e9"
                strokeOpacity="0.22"
                strokeWidth="1.5"
                strokeLinecap="round"
                transform={`rotate(${deg} 284 284)`}
              />
            ))}
          </g>

          {/* Connectors first, so the tiles sit on top of their own lines. */}
          {ORBIT.filter((o) => o.on).map((o) => (
            <line
              key={`c-${o.x}`}
              x1="284"
              y1="284"
              x2={o.x}
              y2={o.y}
              stroke="#0ea5e9"
              strokeOpacity="0.55"
              strokeWidth="2"
            />
          ))}

          {ORBIT.map((o, i) => (
            <g
              key={o.x}
              className="transition-transform duration-500 ease-out group-hover:scale-105 motion-reduce:transform-none"
              style={{ transformOrigin: `${o.x}px ${o.y}px`, transitionDelay: `${i * 70}ms` }}
            >
              <rect
                x={o.x - o.r}
                y={o.y - o.r}
                width={o.r * 2}
                height={o.r * 2}
                rx={o.r * 0.42}
                fill={o.on ? 'url(#hj-sky)' : '#ffffff'}
                stroke={o.on ? 'none' : '#0ea5e9'}
                strokeOpacity="0.35"
                filter={o.on ? 'url(#hj-lift)' : undefined}
              />
              {/* A briefcase — instantly "a job", and a different form from the
                  hero's job ROWS, so it borrows no vocabulary. */}
              <g
                stroke={o.on ? '#ffffff' : '#0ea5e9'}
                strokeOpacity={o.on ? 0.95 : 0.55}
                strokeWidth="1.6"
                strokeLinejoin="round"
              >
                <rect
                  x={o.x - o.r * 0.5}
                  y={o.y - o.r * 0.22}
                  width={o.r}
                  height={o.r * 0.66}
                  rx={o.r * 0.16}
                />
                <path
                  d={`M${o.x - o.r * 0.2} ${o.y - o.r * 0.22} v${-o.r * 0.2} h${o.r * 0.4} v${o.r * 0.2}`}
                  strokeLinecap="round"
                />
              </g>
            </g>
          ))}

          {/* The core. Two arrows meeting = the engine bringing sides together. */}
          <g
            className="transition-transform duration-500 ease-out group-hover:scale-[1.06] motion-reduce:transform-none"
            style={{ transformOrigin: '284px 284px' }}
          >
            <circle cx="284" cy="284" r="56" fill="url(#hj-sky)" filter="url(#hj-lift)" />
            <circle cx="284" cy="284" r="56" stroke="#ffffff" strokeOpacity="0.3" />
            <circle cx="284" cy="284" r="41" stroke="#ffffff" strokeOpacity="0.35" />
            {/* A Venn intersection: two sides, and the part they share.
                The previous glyph was a double-headed arrow, which at this size
                reads as a resize handle rather than as a match. */}
            <circle
              cx="272"
              cy="284"
              r="16"
              stroke="#ffffff"
              strokeWidth="2.5"
              strokeOpacity="0.9"
            />
            <circle
              cx="296"
              cy="284"
              r="16"
              stroke="#ffffff"
              strokeWidth="2.5"
              strokeOpacity="0.9"
            />
            <path
              d="M284 270.6a16 16 0 000 26.8 16 16 0 000-26.8z"
              fill="#ffffff"
              fillOpacity="0.92"
            />
          </g>
        </g>

        {/* ── 01 · The profile ─────────────────────────────────────────────
            A document behind a face: legible instantly, and neither is a grey
            bar. The sheet is tilted so the pair reads as one object rather than
            two stacked icons. */}
        <g className="transition-transform duration-500 ease-out group-hover:-translate-y-1.5 motion-reduce:transform-none">
          <g transform="rotate(-10 84 452)">
            <rect
              x="46"
              y="404"
              width="76"
              height="96"
              rx="12"
              fill="#ffffff"
              stroke="#1e5caf"
              strokeOpacity="0.22"
              filter="url(#hj-lift)"
            />
            <g stroke="#1e5caf" strokeOpacity="0.32" strokeWidth="3" strokeLinecap="round">
              <path d="M62 430h30M62 444h44M62 458h36M62 472h24" />
            </g>
          </g>
          <g filter="url(#hj-lift)">
            <rect x="98" y="424" width="76" height="76" rx="24" fill="url(#hj-blue)" />
            <circle cx="136" cy="452" r="12.5" fill="#ffffff" fillOpacity="0.96" />
            <path
              d="M114 484c0-12.2 9.9-22 22-22s22 9.8 22 22z"
              fill="#ffffff"
              fillOpacity="0.96"
            />
          </g>
        </g>

        {/* ── 03 · The offer ───────────────────────────────────────────────
            A seal, not a checkbox: an offer is something you are AWARDED, and
            every other confirmation on this page is a flat tick. */}
        <g
          className="transition-transform duration-500 ease-out group-hover:scale-105 motion-reduce:transform-none"
          style={{ transformOrigin: '452px 108px' }}
        >
          <path d="M436 150l-8 46 24-14 24 14-8-46" fill="#f5880a" fillOpacity="0.9" />
          <g filter="url(#hj-lift)">
            <rect
              x="418"
              y="74"
              width="68"
              height="68"
              rx="20"
              fill="url(#hj-amber)"
              transform="rotate(22 452 108)"
            />
            <rect
              x="418"
              y="74"
              width="68"
              height="68"
              rx="20"
              fill="url(#hj-amber)"
              transform="rotate(-22 452 108)"
            />
          </g>
          <circle cx="452" cy="108" r="34" fill="#ffffff" />
          <circle cx="452" cy="108" r="34" stroke="#f5880a" strokeOpacity="0.3" />
          <path
            d="M438 108l9.5 9.5L467 96"
            stroke="#f5880a"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>

        {/* No step numerals. An earlier pass carried 01/02/03, but the list
            beside this art already numbers the steps — in the same order, at
            the same rhythm — so a second set read as clutter rather than as a
            key, and the three could not be placed at a consistent offset
            without one of them colliding with the path. */}

        {/* Counterweight. The composition climbs bottom-left to top-right, which
            leaves the top-left corner empty and the whole thing feeling tipped.
            Three faint marks are enough to settle it without adding meaning
            the viewer has to decode. */}
        <g fill="#0ea5e9" fillOpacity="0.22">
          <circle cx="92" cy="150" r="5" />
          <circle cx="140" cy="98" r="3.5" />
          <circle cx="60" cy="214" r="3" />
        </g>
      </svg>
    </div>
  );
}
