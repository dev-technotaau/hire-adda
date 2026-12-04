/**
 * The feed's fixed colours (PLAN.md 5.13, 6.8): every one a post can have is
 * easy to read, wherever it's used, and the website offers the same ones.
 */
import fs from 'fs';
import path from 'path';
import {
  gradientFor,
  POST_BACKGROUNDS,
  POST_HIGHLIGHTS,
  POST_TEXT_COLOURS,
  PUBLISHER_GRADIENTS,
} from '../palette';

type Rgb = [number, number, number];

const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

const luminance = (colour: Rgb): number => {
  const [r, g, b] = colour.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: Rgb, b: Rgb): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

/** Every colour along a gradient, not only its ends */
const along = (from: string, to: string): Rgb[] => {
  const [a, b] = [rgb(from), rgb(to)];
  return Array.from(
    { length: 21 },
    (_, step) => a.map((c, i) => Math.round(c + ((b[i] - c) * step) / 20)) as Rgb
  );
};

const WHITE: Rgb = [255, 255, 255];
const NEAR_BLACK = rgb('#111827');

describe('the colours in posts', () => {
  it.each([...POST_TEXT_COLOURS])('%s is easy to read on white and every highlight', (colour) => {
    for (const behind of [WHITE, ...POST_HIGHLIGHTS.map(rgb)]) {
      expect(contrast(rgb(colour), behind)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps normal text easy to read on every highlight', () => {
    for (const highlight of POST_HIGHLIGHTS) {
      expect(contrast(NEAR_BLACK, rgb(highlight))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(Object.entries(POST_BACKGROUNDS))(
    'white text is easy to read across the whole %s background',
    (_name, [from, to]) => {
      for (const colour of along(from, to)) {
        expect(contrast(WHITE, colour)).toBeGreaterThanOrEqual(4.5);
      }
    }
  );

  it.each(PUBLISHER_GRADIENTS.map((g) => [g[0], g[1]]))(
    'a white letter is easy to read from %s to %s',
    (from, to) => {
      for (const colour of along(from, to)) {
        expect(contrast(WHITE, colour)).toBeGreaterThanOrEqual(4.5);
      }
    }
  );
});

describe('a publisher’s gradient', () => {
  it('is always the same for the same name', () => {
    expect(gradientFor('ravikumar')).toBe(gradientFor('ravikumar'));
    expect(gradientFor('ravikumar')).toBeLessThan(PUBLISHER_GRADIENTS.length);
  });

  it('uses all of them for different names', () => {
    const used = new Set(Array.from({ length: 400 }, (_, i) => gradientFor(`publisher${i}`)));
    expect(used.size).toBe(PUBLISHER_GRADIENTS.length);
  });
});

describe('the website’s copy', () => {
  const source = fs.readFileSync(
    path.resolve(__dirname, '../../../../frontend/src/lib/community/palette.ts'),
    'utf8'
  );
  const section = (name: string): string[] => {
    const start = source.indexOf(`export const ${name}`);
    expect(start).toBeGreaterThan(-1);
    const end = source.indexOf('\n\n', source.indexOf('= ', start));
    return source.slice(start, end).match(/#[0-9a-f]{6}/g) ?? [];
  };

  it('has the same colours, in the same order', () => {
    expect(section('POST_TEXT_COLOURS')).toEqual([...POST_TEXT_COLOURS]);
    expect(section('POST_HIGHLIGHTS')).toEqual([...POST_HIGHLIGHTS]);
    expect(section('POST_BACKGROUNDS')).toEqual(Object.values(POST_BACKGROUNDS).flat());
    expect(section('PUBLISHER_GRADIENTS')).toEqual(PUBLISHER_GRADIENTS.flat());
  });
});
