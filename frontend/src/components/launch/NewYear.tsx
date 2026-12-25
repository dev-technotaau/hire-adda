/**
 * The season's drawings (25 Dec 2026): a New Year's night over India on the
 * launch bar, a winter morning with kites above the footer, and snow. Loaded
 * once a page is up (season.tsx), so none of it holds a page back. How it
 * moves: NewYear.module.css.
 */
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import css from './NewYear.module.css';

/**
 * Fireworks: two kinds of burst, where each goes off, and when. From a small
 * laptop up they are placed from the middle, as the words are; none opens
 * behind something to read or to press.
 */
const BURSTS = [
  {
    gold: true,
    at: 'top-[22px] lg:left-[calc(50%-500px)] sm:max-lg:left-[43%] max-sm:top-[13px] max-sm:left-[56%]',
    delay: '-0.6s',
  },
  { gold: false, at: 'top-[17px] left-[calc(50%-600px)] max-lg:hidden', delay: '-2.9s' },
  { gold: true, at: 'top-[16px] lg:left-[calc(50%+415px)] max-lg:left-[70%]', delay: '-2.1s' },
  {
    gold: false,
    at: 'top-[21px] lg:left-[calc(50%+535px)] sm:max-lg:left-[91%] max-sm:left-[86%]',
    delay: '-4.3s',
  },
  { gold: true, at: 'top-[20px] left-[calc(50%-800px)] max-2xl:hidden', delay: '-1.7s' },
  { gold: false, at: 'top-[18px] left-[calc(50%+760px)] max-2xl:hidden', delay: '-3.6s' },
];

function Firework({ gold }: { gold: boolean }) {
  return gold ? (
    <g>
      <path
        d="M0.0 -6.0L0.0 -17.0M3.0 -5.2L6.1 -10.6M5.2 -3.0L14.7 -8.5M6.0 0.0L12.2 0.0M5.2 3.0L14.7 8.5M3.0 5.2L6.1 10.6M0.0 6.0L0.0 17.0M-3.0 5.2L-6.1 10.6M-5.2 3.0L-14.7 8.5M-6.0 0.0L-12.2 0.0M-5.2 -3.0L-14.7 -8.5M-3.0 -5.2L-6.1 -10.6"
        stroke="#ffd166"
        strokeWidth="1.5"
        strokeLinecap="round"
        fill="none"
      />
      <circle cx="0.0" cy="-20.0" r="1.1" fill="#ffd166" />
      <circle cx="7.6" cy="-13.2" r="1.1" fill="#ffd166" />
      <circle cx="17.3" cy="-10.0" r="1.1" fill="#ffd166" />
      <circle cx="15.2" cy="0.0" r="1.1" fill="#ffd166" />
      <circle cx="17.3" cy="10.0" r="1.1" fill="#ffd166" />
      <circle cx="7.6" cy="13.2" r="1.1" fill="#ffd166" />
      <circle cx="0.0" cy="20.0" r="1.1" fill="#ffd166" />
      <circle cx="-7.6" cy="13.2" r="1.1" fill="#ffd166" />
      <circle cx="-17.3" cy="10.0" r="1.1" fill="#ffd166" />
      <circle cx="-15.2" cy="0.0" r="1.1" fill="#ffd166" />
      <circle cx="-17.3" cy="-10.0" r="1.1" fill="#ffd166" />
      <circle cx="-7.6" cy="-13.2" r="1.1" fill="#ffd166" />
      <path
        d="M0.0 -3.0L0.0 -9.0M2.1 -2.1L4.6 -4.6M3.0 0.0L9.0 0.0M2.1 2.1L4.6 4.6M0.0 3.0L0.0 9.0M-2.1 2.1L-4.6 4.6M-3.0 0.0L-9.0 0.0M-2.1 -2.1L-4.6 -4.6"
        stroke="#fff"
        strokeWidth="1.2"
        strokeLinecap="round"
        fill="none"
      />
    </g>
  ) : (
    <g>
      <path
        d="M0.0 -6.0L0.0 -17.0M3.0 -5.2L6.1 -10.6M5.2 -3.0L14.7 -8.5M6.0 0.0L12.2 0.0M5.2 3.0L14.7 8.5M3.0 5.2L6.1 10.6M0.0 6.0L0.0 17.0M-3.0 5.2L-6.1 10.6M-5.2 3.0L-14.7 8.5M-6.0 0.0L-12.2 0.0M-5.2 -3.0L-14.7 -8.5M-3.0 -5.2L-6.1 -10.6"
        stroke="#ff9d3c"
        strokeWidth="1.5"
        strokeLinecap="round"
        fill="none"
      />
      <circle cx="0.0" cy="-20.0" r="1.1" fill="#ff9d3c" />
      <circle cx="7.6" cy="-13.2" r="1.1" fill="#ff9d3c" />
      <circle cx="17.3" cy="-10.0" r="1.1" fill="#ff9d3c" />
      <circle cx="15.2" cy="0.0" r="1.1" fill="#ff9d3c" />
      <circle cx="17.3" cy="10.0" r="1.1" fill="#ff9d3c" />
      <circle cx="7.6" cy="13.2" r="1.1" fill="#ff9d3c" />
      <circle cx="0.0" cy="20.0" r="1.1" fill="#ff9d3c" />
      <circle cx="-7.6" cy="13.2" r="1.1" fill="#ff9d3c" />
      <circle cx="-17.3" cy="10.0" r="1.1" fill="#ff9d3c" />
      <circle cx="-15.2" cy="0.0" r="1.1" fill="#ff9d3c" />
      <circle cx="-17.3" cy="-10.0" r="1.1" fill="#ff9d3c" />
      <circle cx="-7.6" cy="-13.2" r="1.1" fill="#ff9d3c" />
      <path
        d="M0.0 -3.0L0.0 -9.0M2.1 -2.1L4.6 -4.6M3.0 0.0L9.0 0.0M2.1 2.1L4.6 4.6M0.0 3.0L0.0 9.0M-2.1 2.1L-4.6 4.6M-3.0 0.0L-9.0 0.0M-2.1 -2.1L-4.6 -4.6"
        stroke="#ffd98a"
        strokeWidth="1.2"
        strokeLinecap="round"
        fill="none"
      />
    </g>
  );
}

/** Behind the words: the city, the fireworks over it and the falling snow */
export function Sky({ live }: { live: boolean }) {
  return (
    <div className={cn(css.scene, css.appear)}>
      {BURSTS.map(({ gold, at, delay }) => (
        <svg
          key={at}
          viewBox="-23 -23 46 46"
          className={cn(css.burst, at)}
          style={{ animationDelay: delay }}
        >
          <Firework gold={gold} />
        </svg>
      ))}
      <div className={css.skyline} />
      <div className={css.lights} />
      <div className={css.moreLights} />
      <div className={css.snow}>
        <div className={css.sway}>
          <div className={css.far} />
          <div className={css.near} />
        </div>
        <div className={css.sway} style={{ animationDirection: 'alternate-reverse' }}>
          <div className={css.mid} />
          {live && <div className={css.bits} />}
        </div>
      </div>
      <div className={css.back} />
    </div>
  );
}

/** In front: settled snow, over the feet of what stands in it */
export const SnowLine = () => <div className={cn(css.front, css.appear)} />;

/** Our robot with a muffler and a sparkler. As wide as its box */
export function Robot() {
  return (
    <div className={css.appear}>
      <div className={css.robot}>
        <div className={css.arm}>
          <svg viewBox="0 0 30 36">
            <g strokeLinecap="round" strokeLinejoin="round">
              <path
                d="M4.4 30c4.6 .2 8.2 -2.6 9.6 -8"
                fill="none"
                stroke="#0b1f3f"
                strokeWidth="8"
              />
              <path
                d="M4.4 30c4.6 .2 8.2 -2.6 9.6 -8"
                fill="none"
                stroke="#fff"
                strokeWidth="4.8"
              />
              <path d="M15 20L24.4 7.6" stroke="#c7ccd4" strokeWidth="1.5" />
              <circle cx="15" cy="19.4" r="4.4" fill="#fff" stroke="#0b1f3f" strokeWidth="1.7" />
              <path d="M13 21.4q2 .8 3.8 -.6" fill="none" stroke="#0b1f3f" strokeWidth="1" />
            </g>
          </svg>
          <div className={css.sparks}>
            <svg viewBox="0 0 1 1">
              <path
                d="M0.0 -2.4L0.0 -9.0M1.2 -2.1L3.2 -5.6M2.1 -1.2L7.8 -4.5M2.4 0.0L6.5 0.0M2.1 1.2L7.8 4.5M1.2 2.1L3.2 5.6M0.0 2.4L0.0 9.0M-1.2 2.1L-3.2 5.6M-2.1 1.2L-7.8 4.5M-2.4 0.0L-6.5 0.0M-2.1 -1.2L-7.8 -4.5M-1.2 -2.1L-3.2 -5.6"
                stroke="#ffd166"
                strokeWidth="1"
                strokeLinecap="round"
                fill="none"
              />
              <circle cx="0.0" cy="-12.0" r="0.7" fill="#ffd166" />
              <circle cx="4.7" cy="-8.2" r="0.7" fill="#ffd166" />
              <circle cx="10.4" cy="-6.0" r="0.7" fill="#ffd166" />
              <circle cx="9.5" cy="0.0" r="0.7" fill="#ffd166" />
              <circle cx="10.4" cy="6.0" r="0.7" fill="#ffd166" />
              <circle cx="4.7" cy="8.2" r="0.7" fill="#ffd166" />
              <circle cx="0.0" cy="12.0" r="0.7" fill="#ffd166" />
              <circle cx="-4.7" cy="8.2" r="0.7" fill="#ffd166" />
              <circle cx="-10.4" cy="6.0" r="0.7" fill="#ffd166" />
              <circle cx="-9.5" cy="0.0" r="0.7" fill="#ffd166" />
              <circle cx="-10.4" cy="-6.0" r="0.7" fill="#ffd166" />
              <circle cx="-4.7" cy="-8.2" r="0.7" fill="#ffd166" />
              <circle r="2.6" fill="#fff" />
              <circle r="1.5" fill="#ffe9a8" />
            </svg>
          </div>
        </div>
        <svg viewBox="0 0 64 62">
          <g strokeLinecap="round" strokeLinejoin="round">
            <path
              d="M17 62c0 -8 5 -12 15 -12s15 4 15 12z"
              fill="#1e5caf"
              stroke="#0b1f3f"
              strokeWidth="2"
            />
            <g transform="rotate(-6 32 30)">
              <path d="M20.5 15.5L17.8 7.4M41.5 15.5V5.6" stroke="#0b1f3f" strokeWidth="2.6" />
              <circle
                cx="17.4"
                cy="6.2"
                r="3.1"
                fill="#f5880a"
                stroke="#0b1f3f"
                strokeWidth="1.5"
              />
              <circle
                cx="41.5"
                cy="4.6"
                r="3.7"
                fill="#f5880a"
                stroke="#0b1f3f"
                strokeWidth="1.6"
              />
              <circle cx="16.5" cy="5.2" r=".9" fill="#ffe3bd" />
              <circle cx="40.4" cy="3.4" r="1.1" fill="#ffe3bd" />
              <rect
                x="8.5"
                y="14.5"
                width="47"
                height="33"
                rx="9"
                fill="#3f86de"
                stroke="#0b1f3f"
                strokeWidth="2.2"
              />
              <rect
                x="13"
                y="18.6"
                width="38"
                height="24.6"
                rx="5.6"
                fill="#fff"
                stroke="#0b1f3f"
                strokeWidth="1"
              />
              <path
                d="M14.4 38.6c1.2 2.6 3 3.9 5.6 3.9h24.6c2.6 0 4.6 -1.3 5.6 -3.9z"
                fill="#dbe4ef"
              />
              <ellipse cx="24.6" cy="28" rx="3.3" ry="4.2" fill="#0b1f3f" />
              <circle cx="25.7" cy="26.4" r="1.3" fill="#fff" />
              <path d="M37 28.8q3.6 -4.4 7.4 -.6" fill="none" stroke="#0b1f3f" strokeWidth="2.4" />
              <path d="M27.6 34.4q5 1.4 10.4 -.4q-.4 6.6 -5.4 6.6t-5 -6.2z" fill="#0b1f3f" />
              <path d="M29.8 38.8q2.8 -1.8 5.6 -.2q-1.2 1.8 -2.9 1.8t-2.7 -1.6z" fill="#f2606a" />
              <ellipse cx="19" cy="34.6" rx="2.2" ry="1.4" fill="#ffc6c0" />
              <ellipse cx="45" cy="34.2" rx="2.2" ry="1.4" fill="#ffc6c0" />
              <circle
                cx="7.6"
                cy="31.4"
                r="5.4"
                fill="#f5880a"
                stroke="#0b1f3f"
                strokeWidth="1.8"
              />
              <circle cx="6.4" cy="29.8" r="1.6" fill="#ffb65c" />
              <path
                d="M10.4 18.4c1.6 -4.4 5.4 -5.4 10 -5.4h22.6c5.6 0 9.2 1.6 10.6 5.8c-1.6 1.9 -3.4 1.9 -4.4 .2c-1.2 2.2 -3.6 2.2 -4.8 0c-1.6 3.2 -4.8 3.2 -6 .2c-1.4 1.6 -3.2 1.6 -4.4 -.2c-1.6 2.6 -4.4 2.6 -5.8 0c-1.6 2 -3.6 2 -4.8 .2c-1.6 3 -4.6 3 -5.8 .2c-1.8 2 -5.4 1.8 -7.2 -1z"
                fill="#fff"
                stroke="#c9dbf1"
                strokeWidth=".7"
              />
            </g>
            <path
              d="M15 47.6c4 4 29 4 33.4 0c2.2 1.2 2.6 5.4 .4 7.2c-6 3.8 -28.6 3.8 -34.4 0c-2 -1.8 -1.6 -6 .6 -7.2z"
              fill="#f5880a"
              stroke="#0b1f3f"
              strokeWidth="1.8"
            />
            <path
              d="M22.6 50.4l-1 5.8M29.6 51l-.3 6.2M37 50.8l.7 6M43.4 49.8l1.3 5.4"
              stroke="#ffd9a3"
              strokeWidth="2"
            />
          </g>
        </svg>
        <div className={css.scarf}>
          <svg viewBox="0 0 24 16">
            <g strokeLinecap="round" strokeLinejoin="round">
              <path
                d="M2 1.6c5 -.6 8.6 1 11.4 3.4c2.6 2.2 5.4 2.6 8 1.6l-1.6 6.4c-3.4 1 -6.6 .2 -9.4 -2c-2.6 -2 -5 -3 -8 -2.6z"
                fill="#f5880a"
                stroke="#0b1f3f"
                strokeWidth="1.6"
              />
              <path d="M8.4 3.6l-1.2 5.4M15.4 7.2l-1.6 5" stroke="#ffd9a3" strokeWidth="1.8" />
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
}

const Two = (
  <>
    <g strokeLinecap="round" strokeLinejoin="round" fill="none">
      <path
        d="M3 9.4a8 8 0 0 1 16 -.2c0 6.8 -16 9.4 -16 18.8h17"
        stroke="#0b1f3f"
        strokeWidth="10"
      />
      <path
        d="M3 9.4a8 8 0 0 1 16 -.2c0 6.8 -16 9.4 -16 18.8h17"
        stroke="#ffb02e"
        strokeWidth="6.6"
      />
      <path
        d="M3 9.4a8 8 0 0 1 16 -.2c0 6.8 -16 9.4 -16 18.8h17"
        stroke="#ffd98a"
        strokeWidth="1.6"
        transform="translate(-1.2 -1)"
      />
    </g>
    <path
      d="M2.6 5.6c-1.2 -5.6 4 -10 9 -9.8c5.4 .2 9.2 4 8.4 9c-1 1.8 -2.6 1.6 -3.2 0c-1 2 -3 1.8 -3.6 -.2c-1 2.2 -3.4 2 -4 0c-1 2.4 -2.8 2.2 -3.4 .6c-1 1.6 -2.6 1.8 -3.2 .4z"
      fill="#fff"
      stroke="#c9dbf1"
      strokeWidth=".7"
    />
  </>
);
const Zero = (
  <>
    <g strokeLinecap="round" strokeLinejoin="round" fill="none">
      <path
        d="M11 1.4c5 0 8 4 8 13.4s-3 13.4 -8 13.4s-8 -4 -8 -13.4s3 -13.4 8 -13.4z"
        stroke="#0b1f3f"
        strokeWidth="10"
      />
      <path
        d="M11 1.4c5 0 8 4 8 13.4s-3 13.4 -8 13.4s-8 -4 -8 -13.4s3 -13.4 8 -13.4z"
        stroke="#ffb02e"
        strokeWidth="6.6"
      />
      <path
        d="M11 1.4c5 0 8 4 8 13.4s-3 13.4 -8 13.4s-8 -4 -8 -13.4s3 -13.4 8 -13.4z"
        stroke="#ffd98a"
        strokeWidth="1.6"
        transform="translate(-1.2 -1)"
      />
    </g>
    <path
      d="M2.8 5.4c0 -5.4 3.8 -9.4 8.4 -9.4s8.2 3.8 8.2 9c-1 1.8 -2.6 1.4 -3.2 -.2c-1 2.2 -3 2 -3.6 0c-1 2 -3 1.8 -3.6 0c-1 2 -2.6 2 -3.2 .4c-1 1.6 -2.4 1.6 -3 .2z"
      fill="#fff"
      stroke="#c9dbf1"
      strokeWidth=".7"
    />
  </>
);
const Seven = (
  <>
    <g strokeLinecap="round" strokeLinejoin="round" fill="none">
      <path d="M2.6 2.4h17c-5.4 6.4 -8.4 15 -9 25.8" stroke="#0b1f3f" strokeWidth="10" />
      <path d="M2.6 2.4h17c-5.4 6.4 -8.4 15 -9 25.8" stroke="#ffb02e" strokeWidth="6.6" />
      <path
        d="M2.6 2.4h17c-5.4 6.4 -8.4 15 -9 25.8"
        stroke="#ffd98a"
        strokeWidth="1.6"
        transform="translate(-1.2 -1)"
      />
    </g>
    <path
      d="M-1 1.6c-.2 -4 2.4 -5.2 5 -5.2h14.4c3.4 0 5.4 1.4 5 4.8c-1 1.8 -2.4 1.4 -3 0c-1 2.4 -3 2.2 -3.8 .2c-1 1.8 -2.8 1.6 -3.4 0c-1 2.2 -3 2 -3.8 0c-1 1.8 -2.6 1.6 -3.2 0c-1.2 2 -3 1.8 -3.6 0c-1 1.8 -3.2 1.8 -3.6 .2z"
      fill="#fff"
      stroke="#c9dbf1"
      strokeWidth=".7"
    />
  </>
);

/** 2027 in the snow; its digits hop one after another */
export function Year() {
  return (
    <div className={cn(css.year, css.appear)}>
      {[Two, Zero, Two, Seven].map((digit, i) => (
        <span key={i} style={{ animationDelay: `${i * 0.15}s` }}>
          <svg viewBox="-2 -4 25 36">{digit}</svg>
        </span>
      ))}
    </div>
  );
}

const KITES = [
  { at: 'left-[12%] top-[26px] w-10', colours: ['#f5880a', '#ffd166'], delay: '-1s' },
  {
    at: 'left-[24%] top-[62px] w-[26px] max-sm:hidden',
    colours: ['#1e5caf', '#7fb2f0'],
    delay: '-4s',
  },
  { at: 'right-[27%] top-[22px] w-[30px]', colours: ['#16a34a', '#a7e3bd'], delay: '-2.5s' },
  { at: 'right-[7%] top-[58px] w-9', colours: ['#e4572e', '#ffd0c2'], delay: '-5s' },
];

/** A winter morning: kites, the city in snow, falling flakes. What stands in the snow goes between its hills */
export function Morning({ children }: { children?: ReactNode }) {
  return (
    <div className={cn(css.morning, css.appear)}>
      <div className={css.sun} />
      {KITES.map(({ at, colours: [body, top], delay }) => (
        <div key={at} className={cn(css.kite, at)} style={{ animationDelay: delay }}>
          <svg viewBox="-2 -2 44 92">
            <path
              d="M20 40C24 52 14 58 19 68S15 82 18 90"
              fill="none"
              stroke={body}
              strokeWidth="1.4"
            />
            <path
              d="M20 0L38 19L20 40L2 19z"
              fill={body}
              stroke="#0b1f3f"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <path d="M20 0L38 19H2z" fill={top} />
            <path d="M20 0V40M2 19Q20 8 38 19" fill="none" stroke="#0b1f3f" />
            <path
              d="M20 40l-6 8h12z"
              fill={top}
              stroke="#0b1f3f"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <path d="M19 66l-6 -3v7zM19 66l6 -3v7z" fill={body} />
          </svg>
        </div>
      ))}
      <div className={css.farCity} />
      <div className={css.nearCity} />
      <div className={css.nearWindows} />
      <div className={css.sway}>
        <div className={css.far} />
        <div className={css.mid} />
      </div>
      <div className={css.farHill} />
      {children}
      <div className={css.nearHill} />
    </div>
  );
}

/** Flakes over the top of a page. onMelted: they have all gone */
export function PageFlakes({ onMelted }: { onMelted: () => void }) {
  return (
    <div
      className={css.pageSnow}
      // Its own animation is the melting; what falls inside has others
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) onMelted();
      }}
    >
      <div>
        <div className={css.sway}>
          <div className={css.pageFar} />
          <div className={css.pageNear} />
        </div>
        <div className={css.sway} style={{ animationDirection: 'alternate-reverse' }}>
          <div className={css.pageMid} />
        </div>
      </div>
    </div>
  );
}

/** A light that crosses a button now and then; the button clips it */
export const Shine = () => <span className={css.shine} />;

/** Snow that has settled on the button */
export function ButtonSnow() {
  return (
    <svg
      viewBox="0 0 100 12"
      className={cn(css.appear, 'pointer-events-none absolute -top-[5px] left-0 h-3 w-[100px]')}
    >
      <path
        d="M.6 8.4C-.6 4.4 2.8 2.6 7 3.4c3.4 -3 9.6 -3 13 -.8c4.4 -1.6 9 -.6 11.6 1.4c4 -.6 7.4 .8 7.6 3.2c-1.4 1.6 -3.4 1 -4.4 -.4c-1 2.6 -4 2.8 -5.4 .4c-1.6 3.6 -5 3.4 -6.4 .4c-1.4 1.8 -3.6 1.6 -4.8 0c-1.4 4 -5.8 4 -7.2 .6c-1.6 2.8 -7.8 3 -10.4 .2z"
        fill="#fff"
        stroke="#d7e4f5"
        strokeWidth=".5"
      />
    </svg>
  );
}
