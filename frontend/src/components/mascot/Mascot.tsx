'use client';

/**
 * The logo's robot, alive (user, 25 Dec 2026): a page says what it does (`act`),
 * and it does it from where it stands, finishing its step first. Between its
 * acts it blinks now and then and looks at the visitor's mouse.
 *
 * How it moves: mascot-moves.ts. It is redrawn here without React, 20 times a
 * second, and not at all while it stands still. For someone who asked for less
 * motion it stays as the logo draws it.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import * as art from './mascot-art';
import {
  createRobot,
  TICK_MS,
  type Act,
  type Frame,
  type Moving,
  type Showing,
} from './mascot-moves';

const DRAWN = createRobot().tick('rest');

function Part({
  moves,
  shows,
  children,
}: {
  moves?: Moving;
  shows?: Showing;
  children: ReactNode;
}) {
  return (
    <g
      data-moves={moves}
      data-shows={shows}
      transform={(moves && DRAWN.moves[moves]) || undefined}
      opacity={shows && DRAWN.shows[shows]}
    >
      {children}
    </g>
  );
}

/** Writes a frame into the drawing: only what changed since the last one */
function painter(svg: SVGSVGElement): (frame: Frame) => void {
  const parts = [...svg.querySelectorAll<SVGGElement>('[data-moves], [data-shows]')].map((g) => ({
    g,
    moves: g.dataset.moves as Moving | undefined,
    shows: g.dataset.shows as Showing | undefined,
  }));
  let last = DRAWN;
  return (frame) => {
    for (const { g, moves, shows } of parts) {
      if (moves && frame.moves[moves] !== last.moves[moves]) {
        g.setAttribute('transform', frame.moves[moves]);
      }
      if (shows && frame.shows[shows] !== last.shows[shows]) {
        g.setAttribute('opacity', String(frame.shows[shows]));
      }
    }
    last = frame;
  };
}

const within = (value: number, reach: number): number => Math.max(-1, Math.min(1, value / reach));

/** What it does, and for how many seconds */
export type Scene = readonly (readonly [act: Act, seconds: number])[];

const VIEW = {
  /** Over the whole logo, scaled as the logo's picture is (`object-contain object-left`) */
  logo: { viewBox: '0 0 631.5 197.25', preserveAspectRatio: 'xMinYMid meet', face: [0.17, 0.36] },
  /** The robot alone, standing on the lower edge of its box */
  robot: { viewBox: '8 0 210 187', preserveAspectRatio: 'xMidYMax meet', face: [0.47, 0.36] },
} as const;

interface MascotProps {
  /** What it does from now on */
  act?: Act;
  /** What it does first, before `act`; the time a tab is out of sight doesn't count */
  opening?: Scene;
  /** It walks for whoever points at the link it is in */
  walksWhenPointedAt?: boolean;
  /** In its muffler, with snow on its head */
  winter?: boolean;
  view?: keyof typeof VIEW;
  /** Faces the other way: left */
  turned?: boolean;
  className?: string;
}

const NOTHING: Scene = [];

export default function Mascot({
  act = 'rest',
  opening = NOTHING,
  walksWhenPointedAt = false,
  winter = false,
  view = 'robot',
  turned = false,
  className,
}: MascotProps) {
  const ref = useRef<SVGSVGElement>(null);
  const wanted = useRef({ act, turned, wake: () => {} });

  useEffect(() => {
    wanted.current.act = act;
    wanted.current.turned = turned;
    wanted.current.wake();
  }, [act, turned]);

  useEffect(() => {
    const svg = ref.current;
    if (!svg || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const now = wanted.current;
    const robot = createRobot();
    const paint = painter(svg);
    const link = walksWhenPointedAt ? svg.closest('a') : null;
    const [faceX, faceY] = VIEW[view].face;
    const scene = opening.map(([does, seconds]) => ({ does, ticks: (seconds * 1000) / TICK_MS }));
    let pointedAt = false;
    let mouse: { x: number; y: number } | null = null;
    let running: ReturnType<typeof setInterval> | undefined;
    let blinking: ReturnType<typeof setTimeout> | undefined;

    const next = (): Act => {
      if (pointedAt) return 'walk';
      while (scene.length > 0 && scene[0].ticks <= 0) scene.shift();
      if (scene.length === 0) return now.act;
      scene[0].ticks--;
      return scene[0].does;
    };
    const look = (): readonly [number, number] => {
      if (!mouse) return [0, 0];
      const box = svg.getBoundingClientRect();
      const ahead = within(mouse.x - (box.left + box.width * faceX), 240);
      return [now.turned ? -ahead : ahead, within(mouse.y - (box.top + box.height * faceY), 160)];
    };
    const tick = () => {
      if (document.hidden) return;
      const does = next();
      const frame = robot.tick(does, look());
      paint(frame);
      if (frame.still && does === 'rest' && scene.length === 0) {
        clearInterval(running);
        running = undefined;
      }
    };
    const wake = () => {
      running ??= setInterval(tick, TICK_MS);
    };
    const blinkSoon = () => {
      blinking = setTimeout(
        () => {
          // In a tab nobody looks at it would only wind up the antennae
          if (!document.hidden) {
            robot.blink();
            wake();
          }
          blinkSoon();
        },
        2_500 + Math.random() * 4_000,
      );
    };
    const onMouse = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      mouse = { x: e.clientX, y: e.clientY };
      wake();
    };
    const onPoint = (e: Event) => {
      pointedAt = e.type === 'pointerenter';
      wake();
    };

    now.wake = wake;
    wake();
    blinkSoon();
    window.addEventListener('pointermove', onMouse, { passive: true });
    link?.addEventListener('pointerenter', onPoint);
    link?.addEventListener('pointerleave', onPoint);
    return () => {
      now.wake = () => {};
      clearTimeout(blinking);
      clearInterval(running);
      window.removeEventListener('pointermove', onMouse);
      link?.removeEventListener('pointerenter', onPoint);
      link?.removeEventListener('pointerleave', onPoint);
    };
  }, [opening, view, walksWhenPointedAt]);

  const { viewBox, preserveAspectRatio } = VIEW[view];
  return (
    <svg
      ref={ref}
      viewBox={viewBox}
      preserveAspectRatio={preserveAspectRatio}
      aria-hidden="true"
      className={cn(
        'pointer-events-none overflow-visible will-change-transform',
        turned && '-scale-x-100',
        className,
      )}
    >
      <Part moves="shadow">{art.SHADOW}</Part>
      <Part moves="thighFar">{art.THIGH_FAR}</Part>
      <Part moves="footFar">
        <Part shows="kicksFar">{art.SOLE}</Part>
        <Part shows="standsFar">
          <g transform="translate(47.1 -3.3)">{art.SHOE}</g>
        </Part>
      </Part>
      <Part moves="thighNear">{art.THIGH_NEAR}</Part>
      <Part moves="footNear">
        <Part shows="standsNear">{art.SHOE}</Part>
        <Part shows="kicksNear">
          <g transform="translate(-47.1 3.3)">{art.SOLE}</g>
        </Part>
      </Part>
      {winter && (
        <>
          <Part moves="puffFar" shows="puffFar">
            {art.PUFF}
          </Part>
          <Part moves="puffNear" shows="puffNear">
            {art.PUFF}
          </Part>
        </>
      )}
      <Part moves="body">
        <Part moves="megaphone">{art.ARM}</Part>
        {art.BODY}
        <Part moves="arm">
          <Part moves="case">{art.CASE}</Part>
          {art.HAND}
          <Part moves="case">{art.STRAP}</Part>
        </Part>
        <Part moves="head">
          {!winter && art.HANDLE}
          <Part moves="antennaL">{art.ANTENNA_L}</Part>
          <Part moves="antennaR">{art.ANTENNA_R}</Part>
          {art.HEAD}
          <Part moves="eyes">
            <Part shows="eye">{art.EYE}</Part>
            <Part shows="blink">{art.BLINK}</Part>
            <g transform="translate(35.4 -5.6)">
              <Part shows="wide">{art.EYE}</Part>
              <Part shows="wideBlink">{art.BLINK}</Part>
            </g>
          </Part>
          <Part shows="wink">{art.WINK}</Part>
          <Part moves="mouth">{art.MOUTH}</Part>
          {winter && art.SNOWY_HEAD}
        </Part>
        {winter && (
          <>
            <Part moves="tail">{art.MUFFLER_TAIL}</Part>
            {art.MUFFLER}
          </>
        )}
        <Part moves="megaphone">
          {art.MEGAPHONE}
          <Part shows="wave1">{art.WAVE_1}</Part>
          <Part shows="wave2">{art.WAVE_2}</Part>
          <Part shows="wave3">{art.WAVE_3}</Part>
        </Part>
      </Part>
    </svg>
  );
}
