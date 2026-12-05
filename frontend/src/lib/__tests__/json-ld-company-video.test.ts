/**
 * A company's video described to search engines (lib/json-ld.ts
 * companyVideoSchema, 4 Dec 2026): only with a picture, published by the
 * company, not Hire Adda.
 */
import { companyVideoSchema } from '../json-ld';
import { videoEmbedOf } from '../video-embed';

const base = {
  url: '/companies/acme',
  companyName: 'Acme Logistics',
  tagline: 'Warehousing across Maharashtra',
  uploadDate: '2026-06-01T00:00:00.000Z',
};
const embed = (link: string) => {
  const video = videoEmbedOf(link);
  if (!video || video.kind === 'link') throw new Error(`${link} isn't a player`);
  return video;
};

describe('a company’s video', () => {
  it('describes a YouTube video with YouTube’s picture, as the company’s', () => {
    const schema = companyVideoSchema({ ...base, video: embed('https://youtu.be/dQw4w9WgXcQ') });
    expect(schema).toMatchObject({
      '@type': 'VideoObject',
      name: 'Acme Logistics company video',
      description: 'Warehousing across Maharashtra',
      thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      uploadDate: '2026-06-01T00:00:00.000Z',
      contentUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      publisher: { '@id': expect.stringMatching(/\/companies\/acme#organization$/) },
    });
  });

  it('describes a Vimeo video only once Vimeo gave its picture', () => {
    const video = embed('https://vimeo.com/76979871');
    expect(companyVideoSchema({ ...base, video })).toBeNull();
    expect(
      companyVideoSchema({ ...base, tagline: null, video, picture: 'https://i.vimeocdn.com/v/1' }),
    ).toMatchObject({
      description: 'A video from Acme Logistics',
      thumbnailUrl: 'https://i.vimeocdn.com/v/1',
      embedUrl: 'https://player.vimeo.com/video/76979871?dnt=1',
    });
  });

  it('says nothing without an upload date', () => {
    const video = embed('https://youtu.be/dQw4w9WgXcQ');
    expect(companyVideoSchema({ ...base, uploadDate: undefined, video })).toBeNull();
  });
});
