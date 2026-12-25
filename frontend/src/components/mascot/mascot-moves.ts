/**
 * How the logo's robot moves (Mascot.tsx). It is a puppet in the logo's own
 * units (631.5 × 197.25), redrawn 20 times a second and only while something
 * moves. Its feet follow a drawn stride. Its arms, case, muffler, antennae and
 * eyes hang on springs, so they lag behind and swing out by themselves.
 */
export const TICK_MS = 50;
const TICKS_A_STRIDE = 20;
const TICKS_A_SHOUT = 13;
const TICKS_A_BLINK = 3;
/** To one side and to the other */
const TICKS_A_SEARCH = 52;

/** Stands; walks; walks twice as fast; calls out through its megaphone; looks around for the way */
export type Act = 'rest' | 'walk' | 'hurry' | 'announce' | 'search';
type Point = readonly [x: number, y: number];

/** Where things hinge, as drawn */
const HIP = { near: [102.7, 147.2], far: [128.9, 145.6] } as const;
const ANKLE = { near: [90.3, 160.3], far: [137.4, 157] } as const;
/** How high an ankle is when its shoe stands, and where the shoe touches the snow */
const GROUND = 160.3;
const SNOW = 177;
const HINGE = {
  lean: [115, 150],
  head: [109.3, 106],
  arm: [89, 119.4],
  case: [48.8, 113],
  megaphone: [145.2, 111.3],
  tail: [126.5, 112],
  antennaL: [79.2, 43],
  antennaR: [124.6, 37],
} as const satisfies Record<string, Point>;
type Hinged = keyof typeof HINGE;

/**
 * One foot through a stride, every twentieth of it: how far ahead of its hip,
 * how far off the ground, how much its toe points down (degrees), and whether
 * its sole shows. The logo's robot is drawn as the stride begins: the far foot
 * kicks (0), the near one still stands (10).
 */
const STRIDE: readonly (readonly [ahead: number, up: number, turn: number, kicks: boolean])[] = [
  [8.5, 3.3, 0, true],
  [9.2, 1.4, 15, true],
  [8, 0, -7, false],
  [5.8, 0, 0, false],
  [3.4, 0, 0, false],
  [1, 0, 0, false],
  [-1.6, 0, 0, false],
  [-4.4, 0, 0, false],
  [-7.2, 0, 0, false],
  [-10, 0, 0, false],
  [-12.4, 0, 0, false],
  [-14, 2.2, 20, false],
  [-13.4, 6, 38, false],
  [-10.4, 8.8, 40, false],
  [-6, 10, 28, false],
  [-1, 10.4, 12, false],
  [4, 10.2, -6, false],
  [8, 9.6, -24, false],
  [10.4, 8, -12, true],
  [10.2, 5.8, -6, true],
];

const n = (value: number): number => Math.round(value * 100) / 100 || 0;
const move = (x: number, y: number): string => (n(x) || n(y) ? `translate(${n(x)} ${n(y)})` : '');
const turn = (degrees: number, [x, y]: Point): string =>
  n(degrees) ? `rotate(${n(degrees)} ${x} ${y})` : '';
/** Taller or flatter, while the line at `at` stays where it is */
const stretch = (scale: number, at: number): string =>
  n(scale) === 1 ? '' : `translate(0 ${n(at * (1 - scale))})scale(1 ${n(scale)})`;

export interface Leg {
  thigh: string;
  foot: string;
  kicks: boolean;
}

/** A leg at a twentieth of its stride, with the hip `up` from where it is drawn */
export function legAt(side: 'near' | 'far', twentieth: number, up: number): Leg {
  const [ahead, off, toe, kicks] = STRIDE[twentieth % TICKS_A_STRIDE];
  const [hipX, hipY] = HIP[side];
  const drawn = ANKLE[side];
  const ankle: Point = [hipX + ahead, GROUND - off];
  // The thigh reaches from the hip to the ankle, and the body hides its top
  const was = [drawn[0] - hipX, drawn[1] - hipY];
  const is = [ankle[0] - hipX, Math.max(3, ankle[1] - hipY + up)];
  const degrees = ([x, y]: number[]) => (Math.atan2(y, x) * 180) / Math.PI;
  const moved = up || Math.hypot(is[0] - was[0], is[1] - was[1]) > 0.1;
  return {
    thigh: moved
      ? `translate(${hipX} ${n(hipY - up)})rotate(${n(degrees(is))})` +
        `scale(${n(Math.hypot(...is) / Math.hypot(...was))} 1)` +
        `rotate(${n(-degrees(was))})translate(${-hipX} ${-hipY})`
      : '',
    foot: move(ankle[0] - drawn[0], ankle[1] - drawn[1]) + turn(toe, drawn),
    kicks,
  };
}

/** Something that hangs: it follows where it is wanted, late, and swings past */
interface Spring {
  at: number;
  speed: number;
  stiff: number;
  damp: number;
}
const spring = (stiff: number, damp: number): Spring => ({ at: 0, speed: 0, stiff, damp });
const STEPS = 5;
function follow(s: Spring, wanted: number): number {
  const dt = TICK_MS / 1000 / STEPS;
  for (let i = 0; i < STEPS; i++) {
    s.speed += (s.stiff * (wanted - s.at) - s.damp * s.speed) * dt;
    s.at += s.speed * dt;
  }
  // Too little to see: it stands
  if (wanted === 0 && Math.abs(s.at) < 0.06 && Math.abs(s.speed) < 0.6) s.at = s.speed = 0;
  return s.at;
}

type Side = 'Near' | 'Far';
export type Moving =
  | 'shadow'
  | 'body'
  | 'eyes'
  | 'mouth'
  | Exclude<Hinged, 'lean'>
  | `${'thigh' | 'foot' | 'puff'}${Side}`;
export type Showing =
  | `${'stands' | 'kicks' | 'puff'}${Side}`
  | 'eye'
  | 'blink'
  | 'wink'
  | 'wide'
  | 'wideBlink'
  | `wave${1 | 2 | 3}`;

export interface Frame {
  /** The transform of each moving part; '' as it is drawn */
  moves: Record<Moving, string>;
  /** How much of each part shows, 0 to 1 */
  shows: Record<Showing, number>;
  /** Nothing moves any more, and it stands as it is drawn, wherever it looks */
  still: boolean;
}

export interface Robot {
  /** The next twentieth of a second. A walk ends with its stride, not in mid-air. */
  tick(wanted: Act, look?: Point): Frame;
  blink(): void;
}

export function createRobot(): Robot {
  let act: Act = 'rest';
  /** Ticks since the act began, or into the stride */
  let at = 0;
  let blinking = 0;
  const hangs = {
    lean: spring(260, 26),
    head: spring(170, 15),
    arm: spring(240, 24),
    case: spring(110, 7),
    megaphone: spring(230, 17),
    tail: spring(150, 7),
    antennaL: spring(420, 9),
    antennaR: spring(360, 8),
  } satisfies Record<Hinged, Spring>;
  const nod = spring(300, 20);
  const eyes = [spring(260, 30), spring(260, 30)];

  return {
    blink() {
      blinking = TICKS_A_BLINK;
      hangs.antennaL.speed += 90;
      hangs.antennaR.speed -= 60;
    },

    tick(wanted, look = [0, 0]) {
      const walked = act === 'walk' || act === 'hurry';
      at = walked ? (at + (act === 'hurry' ? 2 : 1)) % TICKS_A_STRIDE : at + 1;
      if (act !== wanted && (!walked || at === 0)) {
        act = wanted;
        at = 0;
      }
      const walks = act === 'walk' || act === 'hurry';
      const announces = act === 'announce';
      // -1 and 1, with a moment to turn round
      const side = act === 'search' ? Math.sign(Math.sin((at / TICKS_A_SEARCH) * Math.PI * 2)) : 0;
      if (blinking > 0) blinking--;

      // Once for each stride, and twice: every step
      const stride = walks ? Math.sin((at / TICKS_A_STRIDE) * Math.PI * 2) : 0;
      const step = walks ? Math.sin((at / TICKS_A_STRIDE) * Math.PI * 4) : 0;
      const up = walks ? 2.9 * (1 - Math.cos((at / TICKS_A_STRIDE) * Math.PI * 4)) : 0;
      const shout = announces ? at % TICKS_A_SHOUT : TICKS_A_SHOUT;
      const shouting = shout < 6;

      const wants: Record<Hinged, number> = {
        lean: walks ? 1 + 1.8 * stride : announces ? -2.5 : 1.5 * side,
        head: walks ? -3.4 * step : announces ? (shouting ? -6 : -3) : 5 * side,
        arm: 9 * stride,
        case: walks ? -9 * stride : 0,
        megaphone: walks ? -4.5 * step : announces ? (shouting ? -13 : -7) : 0,
        // Its tail blows back as it walks
        tail: walks ? 7 + 10 * step : announces ? 3 : 0,
        antennaL: walks ? 10 * step : announces && shouting ? -9 : -4 * side,
        antennaR: walks ? 9 * step : announces && shouting ? -11 : -4 * side,
      };
      const angle = {} as Record<Hinged, number>;
      for (const part of Object.keys(hangs) as Hinged[])
        angle[part] = follow(hangs[part], wants[part]);
      const dip = follow(nod, walks ? -1.8 * step : 0);
      const sees = side ? [side * 3, 0.6] : [look[0] * 2.6, look[1] * 1.8];
      const gaze = eyes.map((eye, i) => follow(eye, sees[i]));

      const near = legAt('near', (walks ? at : 0) + TICKS_A_STRIDE / 2, up);
      const far = legAt('far', walks ? at : 0, up);
      const talk = !announces ? 1 : shouting ? 1.12 - 0.09 * shout : 0.6;
      // Snow jumps up where a foot lands, and settles
      const puff = (x: number, since: number) => {
        const gone = walks && since >= 0 ? Math.min(1, since / 6) : 1;
        return { move: move(x, SNOW) + `scale(${n(0.8 + 0.5 * gone)})`, shows: n(1 - gone) };
      };
      const puffNear = puff(HIP.near[0] + 8, at - 12);
      const puffFar = puff(HIP.far[0] + 8, at - 2);
      const wave = (since: number) => (announces && since >= 0 ? Math.max(0, n(1 - since / 6)) : 0);
      const wide = act !== 'rest';
      const shut = blinking > 0;

      return {
        moves: {
          shadow: up ? `translate(${n(1.03 * up)} 0)scale(${n(1 - 0.01 * up)} 1)` : '',
          body: move(0, -up) + turn(angle.lean, HINGE.lean),
          head: move(0, dip) + turn(angle.head, HINGE.head),
          eyes: move(gaze[0], gaze[1]),
          mouth: stretch(talk, 78),
          arm: turn(angle.arm, HINGE.arm),
          case: turn(angle.case, HINGE.case),
          megaphone: turn(angle.megaphone, HINGE.megaphone),
          tail: turn(angle.tail, HINGE.tail),
          antennaL: turn(angle.antennaL, HINGE.antennaL),
          antennaR: turn(angle.antennaR, HINGE.antennaR),
          thighNear: near.thigh,
          footNear: near.foot,
          puffNear: puffNear.move,
          thighFar: far.thigh,
          footFar: far.foot,
          puffFar: puffFar.move,
        },
        shows: {
          standsNear: near.kicks ? 0 : 1,
          kicksNear: near.kicks ? 1 : 0,
          puffNear: puffNear.shows,
          standsFar: far.kicks ? 0 : 1,
          kicksFar: far.kicks ? 1 : 0,
          puffFar: puffFar.shows,
          eye: shut ? 0 : 1,
          blink: shut ? 1 : 0,
          // At rest it winks, as in the logo
          wink: wide ? 0 : 1,
          wide: wide && !shut ? 1 : 0,
          wideBlink: wide && shut ? 1 : 0,
          wave1: wave(shout - 1),
          wave2: wave(shout - 2),
          wave3: wave(shout - 3),
        },
        still:
          act === 'rest' &&
          !shut &&
          [...Object.values(hangs), nod].every((s) => s.at === 0 && s.speed === 0) &&
          eyes.every((s, i) => Math.abs(s.speed) < 0.6 && Math.abs(s.at - sees[i]) < 0.06),
      };
    },
  };
}
