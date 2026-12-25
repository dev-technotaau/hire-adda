/** The picture a shared link shows: the launch's, "We're live" in January, and the usual one */
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { generateMetadata } from '@/components/common/SEO';
import { OG_IMAGE_VARIANTS, sharePictures, type OgImageVariant } from '../og-images';

const on = (time: string) => jest.useFakeTimers({ now: Date.parse(`${time}+05:30`) });
const names = (pictures: OgImageVariant[]) => pictures.map((p) => p.url);
afterEach(() => jest.useRealTimers());

/** A JPEG's own size, from its frame header */
function sizeOf(url: string): [number, number] {
  const file = readFileSync(join(process.cwd(), 'public', url));
  for (let at = 2; at < file.length; at += 2 + file.readUInt16BE(at + 2)) {
    if (file[at + 1] >= 0xc0 && file[at + 1] <= 0xc2) {
      return [file.readUInt16BE(at + 7), file.readUInt16BE(at + 5)];
    }
  }
  throw new Error(`${url} has no size`);
}

it('is the launch’s until midnight, then "We’re live", then the usual one again', () => {
  on('2026-12-31T23:59:59');
  expect(names(sharePictures('/', ''))[0]).toBe('/images/og-launch-wide.jpg');
  on('2027-01-01T00:00:00');
  expect(names(sharePictures('/', ''))[0]).toBe('/images/og-live-wide.jpg');
  on('2027-02-01T00:00:00');
  expect(names(sharePictures('/', ''))).toEqual(names(OG_IMAGE_VARIANTS));
});

it('never puts our launch on a link to a job, a company or a post', () => {
  on('2026-12-28T10:00:00');
  for (const page of ['/jobs/data-analyst-pune-o6cxzln4', '/companies/acme', '/community/x']) {
    expect(names(sharePictures(page, 'Data Analyst'))).toEqual(names(OG_IMAGE_VARIANTS));
    expect(sharePictures(page, 'Data Analyst')[0].alt).toBe('Data Analyst');
  }
});

it('changes by itself in a page’s metadata, which is made once when the server starts', () => {
  on('2026-12-28T10:00:00');
  const page = generateMetadata({ title: 'About Us', url: '/about' });
  const wide = () => [
    (page.openGraph!.images as OgImageVariant[])[0].url,
    (page.twitter!.images as string[])[0],
  ];
  expect(wide()).toEqual(['/images/og-launch-wide.jpg', '/images/og-launch-wide.jpg']);
  on('2027-01-02T10:00:00');
  expect(wide()).toEqual(['/images/og-live-wide.jpg', '/images/og-live-wide.jpg']);
});

it('leaves a page its own picture', () => {
  on('2026-12-28T10:00:00');
  const page = generateMetadata({ title: 'About Us', url: '/about', image: '/images/own.png' });
  expect((page.openGraph!.images as OgImageVariant[])[0].url).toBe('/images/own.png');
  expect(page.twitter!.images).toEqual(['/images/own.png']);
});

it('names only pictures that exist, in the size they really are', () => {
  for (const time of ['2026-12-28T10:00:00', '2027-01-02T10:00:00', '2027-03-01T10:00:00']) {
    on(time);
    for (const { url, width, height } of sharePictures('/', '')) {
      expect(existsSync(join(process.cwd(), 'public', url))).toBe(true);
      expect(sizeOf(url)).toEqual([width, height]);
    }
  }
});
