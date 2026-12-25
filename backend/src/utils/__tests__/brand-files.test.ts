/**
 * The logo the server puts on invoices and CVs is the website's own
 * (26 Dec 2026): a change to one that misses the other shows here.
 */
import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '../../../..');
const read = (file: string) => fs.readFileSync(path.join(root, file));

it('puts the website’s square logo on invoices, as shapes and not as a painting', () => {
  const logo = read('backend/src/templates/invoice/logo_square.svg').toString('utf8');
  expect(logo).toBe(read('frontend/public/icons/logo_square.svg').toString('utf8'));
  // Every invoice carries it: the painted one added 275 KB to each
  expect(logo).not.toContain('<image');
  expect(logo.length).toBeLessThan(60_000);
});

it('stamps CVs with a picture of the website’s mark, no larger than a page needs', () => {
  const png = read('backend/src/assets/watermark-logo.png');
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  const mark = /width="(\d+)" height="(\d+)"/.exec(
    read('frontend/public/icons/watermark.svg').toString('utf8')
  )!;
  expect(height / width).toBeCloseTo(Number(mark[2]) / Number(mark[1]), 2);
  // Unpacked for every CV: 4 bytes a point
  expect(width * height).toBeLessThan(4_000_000);
  expect(png.length).toBeLessThan(150_000);
});
