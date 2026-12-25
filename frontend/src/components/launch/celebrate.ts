import confetti from 'canvas-confetti';

/** The brand's blue and orange with festive ones; no white, which our pages would hide */
const COLOURS = ['#1e5caf', '#f5880a', '#ffb02e', '#38bdf8', '#22c55e', '#f43f5e'];
const between = (from: number, to: number) => from + Math.random() * (to - from);
const EVERY = { colors: COLOURS, disableForReducedMotion: true, zIndex: 60 };

/** Over the whole page, without taking a tap. Returns what ends it early */
export function celebrate(kind: 'fireworks' | 'greeting'): () => void {
  const timers: ReturnType<typeof setTimeout>[] = [];

  if (kind === 'greeting') {
    for (const [at, x, angle] of [
      [0, 0, 60],
      [0, 1, 120],
      [450, 0, 55],
      [450, 1, 125],
    ]) {
      timers.push(
        setTimeout(() => {
          void confetti({
            ...EVERY,
            particleCount: 70,
            spread: 65,
            startVelocity: 48,
            angle,
            origin: { x, y: 0.75 },
          });
        }, at),
      );
    }
  } else {
    // Eight seconds of bursts all over the sky, closer together towards the
    // end: round sparks, and a colour of its own for each burst
    let burst = 0;
    for (let at = 0; at < 8_000; at += at < 5_000 ? 380 : 220) {
      const colour = COLOURS[burst++ % COLOURS.length];
      timers.push(
        setTimeout(() => {
          void confetti({
            ...EVERY,
            colors: [colour, colour, '#ffb02e'],
            shapes: ['circle'],
            flat: true,
            particleCount: 90,
            spread: 360,
            startVelocity: between(22, 34),
            gravity: 0.5,
            ticks: 70,
            scalar: 0.65,
            origin: { x: between(0.08, 0.92), y: between(0.12, 0.55) },
          });
        }, at),
      );
    }
  }

  return () => {
    timers.forEach(clearTimeout);
    confetti.reset();
  };
}
