/** Where the watermark goes on a page: every setting counts, in every position (a backend test compares these rules with the server's) */
import { readFileSync } from 'fs';
import { join } from 'path';
import { A4, MARK_SHAPE, markPlaces, markWidth, type MarkSettings } from '../watermark-places';

const places = (position: MarkSettings['position'], scale = 0.5, rotation = 0) =>
  markPlaces(A4, MARK_SHAPE, { position, scale, rotation }).map(({ x, y, angle }) => [
    Math.round(x),
    Math.round(y),
    angle,
  ]);

it('puts one mark in the middle, at the angle asked for', () => {
  for (const position of ['background', 'diagonal', 'center'] as const) {
    expect(places(position, 0.5, 15)).toEqual([[298, 421, 15]]);
    expect(places(position, 0.2, 0)).toEqual([[298, 421, 0]]);
  }
});

it('keeps it 24 points from the edges, turned or not', () => {
  // Half of a page wide: 297.5 by 330 points
  expect(places('top-left')).toEqual([[173, 653, 0]]);
  expect(places('bottom-right')).toEqual([[422, 189, 0]]);
  expect(places('top-center')).toEqual([[298, 653, 0]]);
  // Turned by a quarter it is as wide as it was high
  expect(places('top-left', 0.5, 90)).toEqual([[189, 669, 90]]);
});

it('repeats a smaller one over the whole page when it is tiled', () => {
  const settings = { position: 'tiled', scale: 0.5, rotation: -30 } as const;
  expect(markWidth(A4.width, settings)).toBeCloseTo(A4.width / 5);
  const all = places('tiled', 0.5, -30);
  expect(all).toContainEqual([298, 421, -30]);
  // Three across, and as many on the left as on the right
  const row = all.filter(([, y]) => y === 421).map(([x]) => x);
  expect(row).toEqual([95, 298, 500]);
});

it('has the shape of the mark itself', () => {
  const [, width, height] = /width="(\d+)" height="(\d+)"/.exec(
    readFileSync(join(process.cwd(), 'public/icons/watermark.svg'), 'utf8'),
  )!;
  expect(MARK_SHAPE).toBeCloseTo(Number(height) / Number(width));
});
