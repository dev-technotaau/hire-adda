/**
 * The company page's photos and video card on the Overview tab (4 Dec 2026),
 * so search engines see what was only on the Gallery tab.
 */
import { render, screen } from '@testing-library/react';
import OfficeMediaStrip, { officePhotosOf } from '../OfficeMediaStrip';
import { videoEmbedOf } from '@/lib/video-embed';

const photos = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    url: `https://res.cloudinary.com/x/office-${i + 1}.jpg`,
    ...(i === 0 ? { caption: 'Front desk', location: 'Pune' } : {}),
  }));
const youtube = videoEmbedOf('https://youtu.be/dQw4w9WgXcQ');

const strip = (over: Partial<Parameters<typeof OfficeMediaStrip>[0]> = {}) =>
  render(
    <OfficeMediaStrip
      companyName="Acme Logistics"
      city="Pune"
      video={null}
      photos={[]}
      galleryHref="?tab=gallery"
      {...over}
    />,
  );

describe('the photos and video card', () => {
  it('shows the video, then two photos, and the way to all of them', () => {
    strip({ video: youtube, photos: photos(5) });
    expect(screen.getByRole('heading', { name: 'Photos and video' })).toBeInTheDocument();
    expect(screen.getByTitle('Acme Logistics video')).toHaveAttribute(
      'src',
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    );
    expect(screen.getAllByRole('img').map((img) => img.getAttribute('alt'))).toEqual([
      'Front desk · Pune',
      'Acme Logistics office in Pune, photo 2 of 5',
    ]);
    expect(screen.getByRole('link', { name: 'See all 5 photos' })).toHaveAttribute(
      'href',
      '?tab=gallery',
    );
  });

  it('shows three photos without a video, the third not on a phone', () => {
    strip({ photos: photos(3) });
    expect(screen.getByRole('heading', { name: 'Office photos' })).toBeInTheDocument();
    const tiles = screen.getAllByRole('listitem');
    expect(tiles).toHaveLength(3);
    expect(tiles[2]).toHaveClass('max-sm:hidden');
    // Every photo is shown: nothing more to see
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('links to a video on another site, as it can’t play here', () => {
    strip({ video: videoEmbedOf('https://example.com/our-video') });
    expect(screen.getByRole('heading', { name: 'Company video' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Watch Acme Logistics.s video/ })).toHaveAttribute(
      'href',
      'https://example.com/our-video',
    );
  });

  it('isn’t there without a video or a photo', () => {
    const { container } = strip();
    expect(container).toBeEmptyDOMElement();
  });

  it('reads only photos with an address from the company’s JSON', () => {
    expect(
      officePhotosOf([
        { url: 'a.jpg', caption: 'Desk', location: '' },
        { caption: 'No picture' },
        null,
        'b.jpg',
      ]),
    ).toEqual([{ url: 'a.jpg', caption: 'Desk' }]);
    expect(officePhotosOf(null)).toEqual([]);
  });
});
