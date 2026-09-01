/**
 * MissionVisual — "Level Ground", the About page's Our Mission illustration.
 *
 * WHAT IT DRAWS. Nine plinths of unequal height (where people start) each
 * carrying a brand-coloured riser sized to reach one shared shelf, with an
 * identical person mark standing on every column. Because each riser is exactly
 * the inverse of its plinth, the coloured area IS the gap being closed — the
 * only saturated thing on the canvas is the part the platform adds.
 *
 * WHY THIS, AND NOT THE PREVIOUS DRAWING. What was here before was two cards
 * joined by a chain-link glyph. Three problems, all fatal:
 *   1. Its cards were rounded rects filled with grey pill rows — the universal
 *      LOADING SKELETON pattern, which is what the homepage's old BrowserMock
 *      got wrong too. A skeleton reads as "not loaded yet", never as content.
 *   2. Two cards + a link is the most generic two-sided-marketplace stock
 *      illustration in existence; it described no mission in particular.
 *   3. It contradicted its own copy. The section talks about reaching across
 *      India, about equity, about a career journey — the art showed two static
 *      cards and had to be explained by a caption underneath it.
 *
 * WHY THIS COMPOSITION IS THE RIGHT ONE. The founder quote preserved in
 * about/page.tsx states the mission outright: "geography, background, and
 * connections no longer determine career outcomes… level the playing field."
 * That is a claim about UNEQUAL STARTING POINTS AND AN EQUAL OUTCOME, which is
 * inherently a vertical-rhythm idea. It also reads as a bar chart right up
 * until you notice every top is level — a small subversion that lands the point
 * faster than a caption can.
 *
 * WHY VERTICAL RHYTHM SPECIFICALLY. Every other visual register on this site is
 * already claimed: the homepage hero owns the device mock, How-It-Works owns
 * the rising arc (HiringJourneyArt), this page's own Values section owns the
 * radial compass (ValuesCompass), and Trust owns small per-card spot art.
 * Columns against a horizon is the one shape none of them uses.
 *
 * WHY THERE IS NO MAP OF INDIA, despite "across India" appearing twice in the
 * copy. Depicting India's borders is legally and politically sensitive in
 * India, and an approximate silhouette invites entirely justified complaints.
 * Scale is carried by the number of columns instead of by cartography.
 *
 * WHY IT IS UNBOXED. The old version sat in a bordered card with a gradient
 * wash and two blurred glow divs. Those glows are the same negative-offset
 * `blur-3xl` pattern that pushed the homepage 16px wide on mobile, and the
 * frame put the page's weakest art in its heaviest container while the far
 * stronger ValuesCompass sits unboxed on white. This now matches Values.
 *
 * TUNED AGAINST A RENDER, not authored blind. The first pass used a #e4eaf1
 * plinth on white, which disappeared — leaving what looked like blue bars
 * hanging from a ceiling, with the "starting point" (the entire argument)
 * invisible. Hence the much stronger #cbd5e1, narrower columns on a wider
 * pitch for air, and a ground line darker than the plinths so the base reads
 * as ground rather than merging into them.
 *
 * Static by design — no ambient animation. Server-safe, zero JS, zero image
 * weight, crisp at any size.
 */

/** The shared surface every column reaches, and the ground they rise from. */
const LEVEL_Y = 86;
const GROUND_Y = 300;
/** Thickness of the shared shelf, so people stand ON something. */
const SHELF = 4;

/** 9 columns of 28 on a 48 pitch = 412 wide, centred in the 480 viewBox. */
const COL_W = 28;
const PITCH = 48;
const FIRST_X = 34;
/** Cap radius, on the riser's top corners only. */
const CAP_R = 5;

/**
 * Starting heights above the ground, deliberately uneven and deliberately NOT
 * ordered — a sorted run would read as a ranking or a growth chart, which is
 * the opposite of the point. Every value leaves a riser of at least 64, so no
 * column's rounded cap ever collapses into its plinth.
 */
const START_HEIGHTS = [58, 128, 34, 96, 150, 44, 112, 72, 24];

export default function MissionVisual() {
  return (
    <div className="flex justify-center lg:justify-end">
      <div className="w-full max-w-lg">
        <svg
          viewBox="0 0 480 330"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="h-auto w-full"
          role="img"
          aria-label="Nine columns of different starting heights, each lifted by a coloured riser so that every person stands at the same level"
        >
          <defs>
            {/*
              `userSpaceOnUse` rather than the default objectBoundingBox: it
              pins the ramp to the CANVAS, from the shelf down to the ground, so
              every riser is the same colour at the same altitude. With the
              default, each riser would run the whole ramp over its own height
              and a short one would look identical to a tall one — destroying
              the only quantity this picture exists to show.
            */}
            <linearGradient
              id="mv-riser"
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1={LEVEL_Y}
              x2="0"
              y2={GROUND_Y}
            >
              <stop offset="0" stopColor="#38bdf8" />
              <stop offset="0.55" stopColor="#2570c8" />
              <stop offset="1" stopColor="#1e5caf" />
            </linearGradient>

            <radialGradient id="mv-glow" cx="0.5" cy="0.5" r="0.5">
              <stop offset="0" stopColor="#1e5caf" stopOpacity="0.10" />
              <stop offset="1" stopColor="#1e5caf" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Light pooling on the shared surface — the only atmosphere here,
              replacing the two blurred glow divs the old card leaned on. */}
          <ellipse cx="240" cy={LEVEL_Y + 12} rx="230" ry="74" fill="url(#mv-glow)" />

          {/* Ground. Darker than the plinths so it stays legible where they
              meet it; drawn first so the columns sit on top of it. */}
          <line
            x1="18"
            y1={GROUND_Y}
            x2="462"
            y2={GROUND_Y}
            stroke="#94a3b8"
            strokeWidth="2"
            strokeLinecap="round"
          />

          {START_HEIGHTS.map((h, i) => {
            const x = FIRST_X + i * PITCH;
            const top = GROUND_Y - h; // where this column reaches unaided

            return (
              <g key={x}>
                {/* Plinth — the starting point. Square-footed: it stands on the
                    ground, and a rounded foot would read as a floating pill. */}
                <rect x={x} y={top} width={COL_W} height={GROUND_Y - top} fill="#cbd5e1" />

                {/* Riser — the distance the platform closes. Rounded cap, square
                    foot, so it meets the plinth on a crisp horizontal seam. */}
                <path
                  d={`M${x} ${top} V${LEVEL_Y + CAP_R} A${CAP_R} ${CAP_R} 0 0 1 ${x + CAP_R} ${LEVEL_Y} H${x + COL_W - CAP_R} A${CAP_R} ${CAP_R} 0 0 1 ${x + COL_W} ${LEVEL_Y + CAP_R} V${top} Z`}
                  fill="url(#mv-riser)"
                />

                {/* Start tick — overhangs 3px each side so the original height
                    stays readable against the riser above it. Without it the
                    seam is only a colour change; with it, it is a measurement. */}
                <line
                  x1={x - 3}
                  y1={top}
                  x2={x + COL_W + 3}
                  y2={top}
                  stroke="#64748b"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </g>
            );
          })}

          {/* The shared shelf. Drawn AFTER the columns so every cap terminates
              on one unbroken edge — that continuity is the whole argument. */}
          <rect
            x="18"
            y={LEVEL_Y - SHELF / 2}
            width="444"
            height={SHELF}
            rx={SHELF / 2}
            fill="#1e5caf"
            fillOpacity="0.55"
          />

          {/* People. Identical size, colour and altitude — the equality IS the
              message, so nothing here varies. Slate rather than brand-coloured
              on purpose: it keeps the risers the only saturated element, so
              what the platform contributes is the only thing lit up. */}
          {START_HEIGHTS.map((_, i) => {
            const cx = FIRST_X + i * PITCH + COL_W / 2;
            const feet = LEVEL_Y - SHELF / 2;
            return (
              <g key={cx} fill="#475569">
                <circle cx={cx} cy={feet - 21} r="7.5" />
                <path d={`M${cx - 9} ${feet} v-5 a9 9 0 0 1 18 0 V${feet} Z`} />
              </g>
            );
          })}
        </svg>

        <p className="mt-5 text-center text-sm font-medium text-[var(--text-secondary)]">
          Different starting points. The same opportunity.
        </p>
      </div>
    </div>
  );
}
