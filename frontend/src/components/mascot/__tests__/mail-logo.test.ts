/**
 * The logo that mail apps show beside our emails (BIMI; the record is in
 * infra/mail/DNS-RECORDS.md). They take only a file that keeps the rules of
 * "SVG Tiny PS", and Google adds a few: a file that breaks one is not shown,
 * and nobody tells us.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');
const file = read('public/icons/logo-bimi.svg');
const root = new DOMParser().parseFromString(file, 'image/svg+xml').documentElement;
const shapes = [...root.children];

it('keeps the rules of the mail apps', () => {
  expect(Buffer.byteLength(file)).toBeLessThanOrEqual(32 * 1024);
  // Square, its size in pixels, and never an x or y here
  expect(Object.fromEntries([...root.attributes].map(({ name, value }) => [name, value]))).toEqual({
    xmlns: 'http://www.w3.org/2000/svg',
    version: '1.2',
    baseProfile: 'tiny-ps',
    width: '512',
    height: '512',
    viewBox: '0 0 236 236',
  });
  expect(shapes[0].outerHTML).toContain('>Hire Adda</title>');

  // Plain shapes: no groups, styles, links, pictures or movement
  const allowed: Record<string, string[]> = {
    title: [],
    desc: [],
    rect: ['width', 'height', 'fill'],
    ellipse: ['cx', 'cy', 'rx', 'ry', 'fill'],
    path: ['d', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin'],
  };
  for (const shape of shapes) {
    expect(Object.keys(allowed)).toContain(shape.tagName);
    expect(shape.children).toHaveLength(0);
    for (const { name } of shape.attributes) expect(allowed[shape.tagName]).toContain(name);
    // This kind of SVG has no arcs
    expect(shape.getAttribute('d') ?? '').not.toMatch(/a/i);
  }

  // White to the very corners: each app cuts its own circle or square, on light and on dark
  expect(shapes[2].outerHTML).toMatch(/^<rect [^>]*width="236" height="236" fill="#fff"/);
});

it('shows the robot of the logo, shape for shape', () => {
  // 6 further right and 23 lower: without groups, every shape has its own numbers
  const moved = (d: string) =>
    d.replace(/([MLCH])([^a-zA-Z]+)/g, (_, command: string, numbers: string) => {
      const places = numbers.match(/-?\d*\.?\d+/g)!.map(Number);
      return (
        command +
        places
          .map((n, i) => Number((n + (command === 'H' || i % 2 === 0 ? 6 : 23)).toFixed(2)))
          .join(' ')
      );
    });
  const robot = [...read('src/app/icon0.svg').matchAll(/<path d="([^"]+)" fill="([^"]+)"/g)];
  expect(robot.length).toBeGreaterThan(100);
  for (const [, d, fill] of robot) expect(file).toContain(`<path d="${moved(d)}" fill="${fill}"`);
});
