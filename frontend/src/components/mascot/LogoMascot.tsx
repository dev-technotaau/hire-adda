'use client';

/**
 * The logo's own robot brought to life: it lies exactly over the still one of
 * the logo's picture (Logo.tsx hides that one), and starts and ends as it is
 * drawn there. After its opening it stands, blinks and looks at the mouse, and
 * walks again for whoever points at the logo. `calm`, on a page people work
 * on: no opening.
 */
import { useEffect, useState } from 'react';
import Mascot, { type Scene } from './Mascot';

/**
 * Two strides and a call, once for each visit. Over in under five seconds:
 * what moves by itself for longer needs a button that stops it, and only the
 * winter has one.
 */
const HELLO: Scene = [
  ['rest', 0.5],
  ['walk', 2],
  ['announce', 1.3],
];
let saidHello = false;

const ROUND: Scene = [
  ['walk', 4],
  ['announce', 1.95],
  ['rest', 1.35],
];
/** In the winter, about as long as the snow falls (20 seconds) */
const WINTER_SHOW: Scene = [['rest', 0.5], ...ROUND, ...ROUND, ...ROUND];

export function LogoMascot({ winter = false, calm = false }: { winter?: boolean; calm?: boolean }) {
  const [opening] = useState(() => {
    if (calm) return undefined;
    if (winter) return WINTER_SHOW;
    return saidHello ? undefined : HELLO;
  });
  useEffect(() => {
    if (opening === HELLO) saidHello = true;
  }, [opening]);
  return (
    <Mascot
      view="logo"
      winter={winter}
      opening={opening}
      walksWhenPointedAt
      className="absolute inset-0 h-full w-full"
    />
  );
}
