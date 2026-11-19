/**
 * Job feeds a careers site publishes (19 Nov 2026): a WordPress job post
 * type's feed, Indeed-style XML; a blog's feed is no job feed.
 */
import { jobFeedLinks, jobsFromFeed } from '../job-feed';

const rss = (title: string, items: Array<[string, string]>) => `<?xml version="1.0"?>
<rss version="2.0"><channel><title>${title}</title>
${items
  .map(
    ([t, link]) =>
      `<item><title>${t}</title><link>${link}</link><guid>${link}</guid><pubDate>Mon, 10 Nov 2026 10:00:00 +0530</pubDate><description><![CDATA[<p>About ${t}</p>]]></description></item>`
  )
  .join('')}
</channel></rss>`;

describe('jobFeedLinks', () => {
  it('names the job feeds a page links, never its blog or comments feed', () => {
    const html = `<html><head>
      <link rel="alternate" type="application/rss+xml" title="CURE » Feed" href="https://www.cure.org.in/feed/">
      <link rel="alternate" type="application/rss+xml" title="CURE » Comments Feed" href="https://www.cure.org.in/comments/feed/">
      <link rel="alternate" type="application/rss+xml" title="CURE » Job Openings Feed" href="https://www.cure.org.in/job-openings/feed/">
    </head><body><a href="/careers/jobs.xml">All jobs (XML)</a></body></html>`;
    expect(jobFeedLinks(html, 'https://www.cure.org.in/job-openings/')).toEqual([
      'https://www.cure.org.in/job-openings/feed/',
      'https://www.cure.org.in/careers/jobs.xml',
    ]);
  });
});

describe('jobsFromFeed', () => {
  it('reads a feed of jobs', async () => {
    const feed = rss('Job Openings', [
      ['Program Officer – Clubfoot', 'https://www.cure.org.in/job-openings/program-officer/'],
      ['Field Coordinator', 'https://www.cure.org.in/job-openings/field-coordinator/'],
    ]);
    const read = await jobsFromFeed(feed, 'https://www.cure.org.in/job-openings/feed/');
    expect(read).toMatchObject({ feed: true, jobFeed: true });
    expect(read.items.map((i) => [i.externalId, i.fields.title])).toEqual([
      ['https://www.cure.org.in/job-openings/program-officer/', 'Program Officer – Clubfoot'],
      ['https://www.cure.org.in/job-openings/field-coordinator/', 'Field Coordinator'],
    ]);
    expect(read.items[0]!.fields.applyUrl).toBe(
      'https://www.cure.org.in/job-openings/program-officer/'
    );
  });

  it('reads no jobs from a blog’s feed', async () => {
    const feed = rss('News', [
      ['Our new plant opens in Pune', 'https://example.com/news/plant'],
      ['Diwali at the office', 'https://example.com/news/diwali'],
    ]);
    await expect(jobsFromFeed(feed, 'https://example.com/feed/')).resolves.toMatchObject({
      feed: true,
      jobFeed: false,
      items: [],
    });
  });

  it('reads Indeed-style XML, and an empty feed as a feed', async () => {
    const xml = `<?xml version="1.0"?><source><job><title><![CDATA[Area Sales Officer]]></title>
      <referencenumber>ASO-7</referencenumber><url>https://shreetmt.com/career/aso</url>
      <city>Pune</city><country>IN</country></job></source>`;
    const read = await jobsFromFeed(xml, 'https://shreetmt.com/jobs.xml');
    expect(read.items.map((i) => [i.externalId, i.fields.title])).toEqual([
      ['ASO-7', 'Area Sales Officer'],
    ]);
    await expect(jobsFromFeed(rss('Jobs', []), 'https://x.in/jobs/feed/')).resolves.toMatchObject({
      feed: true,
      items: [],
    });
    await expect(jobsFromFeed('<html></html>', 'https://x.in/feed/')).resolves.toMatchObject({
      feed: false,
    });
  });
});
