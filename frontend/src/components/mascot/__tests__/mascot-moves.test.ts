/** How the logo's robot moves: it starts and ends as it is drawn, and never glides or floats */
import { createRobot, legAt, type Act, type Frame } from '../mascot-moves';

const play = (robot: ReturnType<typeof createRobot>, act: Act, ticks: number): Frame[] =>
  Array.from({ length: ticks }, () => robot.tick(act));
/** What moves away from the drawing; a puff of snow that doesn't show has no place */
const moved = (frame: Frame): string[] =>
  Object.entries(frame.moves).flatMap(([part, by]) => (by && !part.startsWith('puff') ? part : []));
const height = (foot: string): number =>
  Number(/translate\([-\d.]+ ([-\d.]+)\)/.exec(foot)?.[1] ?? 0);

it('stands as the logo draws it, winking', () => {
  const frame = createRobot().tick('rest');
  expect(frame.still).toBe(true);
  expect(moved(frame)).toEqual([]);
  expect(frame.shows).toMatchObject({ standsNear: 1, kicksFar: 1, eye: 1, wink: 1 });
  expect(frame.shows).toMatchObject({ kicksNear: 0, standsFar: 0, wide: 0, blink: 0, wave1: 0 });
});

it('begins and ends each stride with its feet as they are drawn', () => {
  const frames = play(createRobot(), 'walk', 61);
  for (const start of [0, 20, 40, 60]) {
    const { moves } = frames[start];
    expect([moves.thighNear, moves.footNear, moves.thighFar, moves.footFar]).toEqual([
      '',
      '',
      '',
      '',
    ]);
  }
  expect(frames[10].moves.footNear).not.toBe('');
});

it('always has a foot on the snow, or as good as', () => {
  for (let at = 0; at < 20; at++) {
    // The near foot is drawn standing, the far one a little in the air
    const near = -height(legAt('near', at + 10, 0).foot);
    const far = 3.3 - height(legAt('far', at, 0).foot);
    expect(Math.min(near, far)).toBeLessThan(2.5);
  }
});

it('walks to the end of its stride before it stops, then comes to rest', () => {
  const robot = createRobot();
  play(robot, 'walk', 8);
  const stopping = play(robot, 'rest', 13);
  expect(stopping.slice(0, -1).every((frame) => frame.shows.wide === 1)).toBe(true);
  expect(stopping.at(-1)!.shows.wink).toBe(1);
  // Its case and its muffler still swing
  expect(stopping.at(-1)!.still).toBe(false);
  const after = play(robot, 'rest', 80).at(-1)!;
  expect(after.still).toBe(true);
  expect(moved(after)).toEqual([]);
});

it('hurries at twice the pace, and stops with its stride too', () => {
  const robot = createRobot();
  const frames = play(robot, 'hurry', 21);
  for (const start of [0, 10, 20]) expect(frames[start].moves.footFar).toBe('');
  expect(frames[5].moves.footFar).not.toBe('');
  play(robot, 'hurry', 4);
  const stopping = play(robot, 'rest', 6);
  expect(stopping.at(-2)!.shows.wide).toBe(1);
  expect(stopping.at(-1)!.shows.wink).toBe(1);
});

it('looks for the way to one side and then to the other', () => {
  const gaze = play(createRobot(), 'search', 50).map(({ moves }) =>
    Number(/translate\((-?[\d.]+)/.exec(moves.eyes)?.[1] ?? 0),
  );
  expect(Math.max(...gaze)).toBeGreaterThan(2);
  expect(Math.min(...gaze)).toBeLessThan(-2);
});

it('calls out: the megaphone goes up, and its sound goes out in waves', () => {
  const frames = play(createRobot(), 'announce', 13);
  const first = (wave: 'wave1' | 'wave2' | 'wave3') => frames.findIndex((f) => f.shows[wave] > 0);
  expect(first('wave1')).toBeGreaterThan(-1);
  expect(first('wave2')).toBeGreaterThan(first('wave1'));
  expect(first('wave3')).toBeGreaterThan(first('wave2'));
  expect(Number(/rotate\((-?[\d.]+)/.exec(frames[8].moves.megaphone)![1])).toBeLessThan(-5);
});

it('blinks for a moment', () => {
  const robot = createRobot();
  robot.blink();
  const shut = play(robot, 'rest', 6).filter((frame) => frame.shows.blink === 1);
  expect(shut.length).toBeGreaterThan(0);
  expect(shut.length).toBeLessThan(4);
});

it('looks where the mouse is, and then holds still', () => {
  const robot = createRobot();
  let frame = robot.tick('rest', [1, -1]);
  for (let i = 0; i < 40; i++) frame = robot.tick('rest', [1, -1]);
  const [x, y] = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(frame.moves.eyes)!.slice(1).map(Number);
  expect(x).toBeGreaterThan(2);
  expect(y).toBeLessThan(-1);
  expect(frame.still).toBe(true);
});
