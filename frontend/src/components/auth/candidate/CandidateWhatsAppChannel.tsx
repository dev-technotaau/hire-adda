'use client';

import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import BrandIcon from '@/components/common/BrandIcon';

/**
 * CandidateWhatsAppChannel — the "join our WhatsApp channel" band on the
 * candidate auth (login / register) pages, between "What Hire Adda Offers" and
 * "Built for every job seeker".
 *
 * SAME CHANNEL AS THE FLOATING DRAWER. `CHANNEL_URL` is the identical
 * whatsapp.com/channel link `WhatsAppChannelCta` and `WhatsAppMobileFab` use;
 * if it ever changes it has to change in all three. The brand mark comes from
 * the shared `BrandIcon` registry rather than a local copy, so the glyph and
 * its `#25D366` stay in one place.
 *
 * WHY ITS OWN BACKGROUND TREATMENT. The sections it sits between alternate
 * `--bg` and `--bg-secondary`; dropping a fourth neutral band in the middle
 * would have put two identical backgrounds next to each other whichever value
 * it took. A soft green wash solves the rhythm problem AND is the one place on
 * the page where a non-brand colour is justified — it is WhatsApp's surface,
 * not ours.
 *
 * CONTRAST, NOT DECORATION. The CTA is `#04291d` on `#25D366`. White on that
 * green measures 1.98:1 and fails WCAG outright — a mistake worth naming since
 * white-on-brand-green is what every WhatsApp button looks like elsewhere on
 * the web. Dark-on-green keeps the recognisable colour and measures 7.90:1.
 * The same reasoning is recorded in WhatsAppChannelCta; keep the two in step.
 */

/** The Hire Adda broadcast channel — identical to WhatsAppChannelCta's. */
const CHANNEL_URL = 'https://whatsapp.com/channel/0029Vb7CVhWLdQebO4oa5G2G';

const POINTS = [
  'New roles pushed the moment they are posted',
  'Interview prep and resume tips from our team',
  'Your number stays private — the channel is one-way',
];

/**
 * Per-message widths for the phone feed.
 *
 * Deliberately uneven, and the first carries a "new" chip. Uniform bars inside
 * a card are the universal LOADING SKELETON pattern — the same trap the old
 * homepage BrowserMock and the first Mission illustration both fell into. Here
 * the bubble, the avatar tile and the unread dot supply enough context to read
 * as a chat, but only once the runs stop being identical.
 */
const ROWS = [
  { w1: 70, w2: 46, chip: true },
  { w1: 58, w2: 54, chip: false },
  { w1: 74, w2: 38, chip: false },
  { w1: 64, w2: 48, chip: false },
] as const;

/** One message in the channel feed. */
function Message({ y, i }: { y: number; i: number }) {
  const r = ROWS[i];
  return (
    <g>
      <rect x="200" y={y} width="126" height="54" rx="13" fill="#ffffff" stroke="#d8efe3" />
      <rect x="210" y={y + 11} width="24" height="24" rx="8" fill="url(#wac-mark)" />
      <g stroke="#ffffff" strokeWidth="1.5" strokeLinejoin="round" fill="none">
        <rect x="216" y={y + 20} width="12" height="9" rx="2" />
        <path d={`M219.5 ${y + 20} v-2.2 h5 v2.2`} strokeLinecap="round" />
      </g>
      <rect x="243" y={y + 12} width={r.w1} height="6.5" rx="3.25" fill="#0b4a3f" opacity="0.72" />
      <rect x="243" y={y + 24} width={r.w2} height="5" rx="2.5" fill="#128C7E" opacity="0.5" />
      {r.chip && (
        <rect
          x={243 + r.w2 + 6}
          y={y + 23}
          width="26"
          height="8"
          rx="4"
          fill="#25D366"
          opacity="0.9"
        />
      )}
      <circle cx="316" cy={y + 16} r="3.2" fill="#25D366" />
    </g>
  );
}

/**
 * ChannelArt — a phone receiving the channel, with broadcast ripples leaving
 * the channel mark beside it.
 *
 * Hand-authored inline like every other illustration on these pages, so it is
 * crisp at any size and costs no extra request. It is a deliberate SIBLING of
 * the drawer's smaller `ChannelArt`, not a copy: same metaphor and palette,
 * drawn at section scale with a readable feed instead of a single phone glyph.
 *
 * The ripples sit on the mark's OUTER side. Placing them between the mark and
 * the phone reads better in theory — transmission toward the device — but
 * there are only 36px of clear space there, so they ended up hidden behind the
 * phone body. On the outside they read as a broadcast radiating outward.
 */
function ChannelArt() {
  return (
    <svg
      viewBox="0 0 460 432"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="h-auto w-full max-w-md"
      role="img"
      aria-label="A phone receiving job alerts from the Hire Adda WhatsApp channel"
    >
      <defs>
        <linearGradient id="wac-mark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#25D366" />
          <stop offset="1" stopColor="#128C7E" />
        </linearGradient>
        <linearGradient id="wac-phone" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#f4fbf7" />
        </linearGradient>
        <radialGradient id="wac-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#25D366" stopOpacity="0.20" />
          <stop offset="1" stopColor="#25D366" stopOpacity="0" />
        </radialGradient>
        <filter id="wac-lift" x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="10" stdDeviation="14" floodColor="#0b4a3f" floodOpacity="0.14" />
        </filter>
        {/* Fades the feed into the screen's foot so the channel reads as
            continuing past the fold. Replaces dimming the last row, which the
            clip then cut through. */}
        <linearGradient id="wac-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f4fbf7" stopOpacity="0" />
          <stop offset="1" stopColor="#f4fbf7" stopOpacity="1" />
        </linearGradient>
        <clipPath id="wac-screen">
          <rect x="192" y="48" width="156" height="304" rx="22" />
        </clipPath>
      </defs>

      <ellipse cx="230" cy="212" rx="220" ry="196" fill="url(#wac-glow)" />

      {/* Broadcast ripples, concentric on the mark below. */}
      <g stroke="#25D366" strokeLinecap="round" fill="none">
        <path d="M84 132 a44 44 0 0 1 0 -62" strokeWidth="3" strokeOpacity="0.45" />
        <path d="M68 148 a64 64 0 0 1 0 -94" strokeWidth="2.6" strokeOpacity="0.26" />
        <path d="M52 164 a84 84 0 0 1 0 -126" strokeWidth="2.4" strokeOpacity="0.14" />
      </g>

      {/* The channel mark. */}
      <g filter="url(#wac-lift)">
        <circle cx="112" cy="101" r="34" fill="url(#wac-mark)" />
        <path
          d="M101 89h22a5 5 0 0 1 5 5v13a5 5 0 0 1-5 5h-6l-5 5-5-5h-6a5 5 0 0 1-5-5V94a5 5 0 0 1 5-5z"
          fill="#ffffff"
        />
        <circle cx="106" cy="100" r="2.1" fill="#128C7E" />
        <circle cx="112" cy="100" r="2.1" fill="#128C7E" />
        <circle cx="118" cy="100" r="2.1" fill="#128C7E" />
      </g>

      {/* Phone. */}
      <g filter="url(#wac-lift)">
        <rect
          x="182"
          y="26"
          width="176"
          height="348"
          rx="30"
          fill="url(#wac-phone)"
          stroke="#cbead8"
          strokeWidth="1.5"
        />
      </g>
      <rect x="192" y="48" width="156" height="304" rx="22" fill="#f4fbf7" />
      <rect x="248" y="36" width="44" height="5" rx="2.5" fill="#d7ece1" />

      <g clipPath="url(#wac-screen)">
        {/* Channel header, with the verified tick a real channel carries. */}
        <circle cx="212" cy="72" r="14" fill="url(#wac-mark)" />
        <path
          d="M206 66h12a2.6 2.6 0 0 1 2.6 2.6v6.6a2.6 2.6 0 0 1-2.6 2.6h-3.4l-2.6 2.8-2.6-2.8H206a2.6 2.6 0 0 1-2.6-2.6v-6.6A2.6 2.6 0 0 1 206 66z"
          fill="#ffffff"
        />
        <rect x="234" y="64" width="62" height="7" rx="3.5" fill="#0b4a3f" opacity="0.62" />
        <rect x="234" y="77" width="40" height="5" rx="2.5" fill="#128C7E" opacity="0.38" />
        <circle cx="304" cy="67" r="7" fill="#25D366" />
        <path
          d="M301 67l2.2 2.2 4.4-4.6"
          stroke="#ffffff"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        <line x1="192" y1="96" x2="348" y2="96" stroke="#dcefe5" strokeWidth="1.5" />

        {/* The feed. The last one fades under the screen's clip, so the channel
            reads as continuing past the fold rather than stopping at four. */}
        {ROWS.map((_, i) => (
          <Message key={i} y={110 + i * 60} i={i} />
        ))}
        <rect x="192" y="288" width="156" height="64" fill="url(#wac-fade)" />
      </g>
    </svg>
  );
}

export default function CandidateWhatsAppChannel() {
  return (
    <section className="bg-gradient-to-br from-[#f2fbf6] via-white to-[#eafaf1] px-4 py-16 sm:py-20">
      <div className="mx-auto max-w-7xl">
        <motion.div
          className="grid items-center gap-12 lg:grid-cols-2 lg:gap-16"
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
        >
          {/* ── Copy ── */}
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#dcf6e6] px-3 py-1 text-xs font-semibold text-[#0b4a3f]">
              <BrandIcon name="whatsapp" size={14} title="WhatsApp" />
              WhatsApp Channel
            </span>

            <h2 className="mt-4 text-3xl font-extrabold text-[var(--text)] sm:text-4xl">
              Fresh jobs, the moment they go live
            </h2>

            <p className="mt-4 max-w-xl text-base leading-relaxed text-[var(--text-secondary)] sm:text-lg">
              Join the Hire Adda channel and get new openings, interview tips and hiring updates
              delivered straight to your phone — no app switching, no missed deadlines.
            </p>

            <ul className="mt-6 space-y-3">
              {POINTS.map((point) => (
                <li key={point} className="flex items-start gap-2.5 text-[var(--text)]">
                  <span className="mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full bg-[#25D366]">
                    <Check
                      className="h-3 w-3 text-[#04291d]"
                      strokeWidth={3.5}
                      aria-hidden="true"
                    />
                  </span>
                  <span className="text-sm sm:text-base">{point}</span>
                </li>
              ))}
            </ul>

            <a
              href={CHANNEL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-8 inline-flex items-center gap-2.5 rounded-xl bg-[#25D366] px-6 py-3.5 text-sm font-bold text-[#04291d] shadow-lg shadow-[#25D366]/30 transition-colors hover:bg-[#1fbe5b] focus-visible:ring-2 focus-visible:ring-[#128C7E] focus-visible:ring-offset-2 focus-visible:outline-none sm:text-base"
            >
              <BrandIcon name="whatsapp" size={19} title="WhatsApp" />
              Join the channel
            </a>

            <p className="mt-3.5 text-xs text-[var(--text-muted)]">
              Free · No spam · Leave any time
            </p>
          </div>

          {/* ── Illustration ── */}
          <div className="flex justify-center lg:justify-end">
            <ChannelArt />
          </div>
        </motion.div>
      </div>
    </section>
  );
}
