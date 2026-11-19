/**
 * JobPosting markup as microdata and RDFa, read like JSON-LD (19 Nov 2026:
 * SAP SuccessFactors career sites publish microdata only, so Asian Paints'
 * 522 job pages read as having no posting).
 */
import { extractJobPostingNodes, extractJobPostings } from '../jobposting-jsonld';
import { markupJobPostings, normaliseMarkupDate } from '../jobposting-markup';
import { JOBPOSTING_JSON_MAP, jsonGetter, mapItem } from '../../mediums/field-map';

// As careers.asianpaints.com writes its job pages (trimmed)
const SUCCESSFACTORS = `
<html><body>
<div class="jobDisplayShell" itemscope="itemscope" itemtype="http://schema.org/JobPosting">
  <h1><span itemprop="title" data-careersite-propertyid="title">EXECUTIVE N- FIELD OPERATIONS</span></h1>
  <span itemprop="jobLocation" itemscope itemtype="http://schema.org/Place">
    <span itemprop="address" itemscope itemtype="http://schema.org/PostalAddress">
      <meta itemprop="addressLocality" content="Dahej">
      <meta itemprop="addressRegion" content="GJ">
      <meta itemprop="addressCountry" content="IN">
    </span>
  </span>
  <meta itemprop="datePosted" content="Wed Oct 28 07:00:00 UTC 2026">
  <meta itemprop="hiringOrganization" content="Asian Paints Ltd">
  <span itemprop="title" class="rtltextaligneligible">EXECUTIVE N- FIELD OPERATIONS</span>
  <span itemprop="description"><p>Run the plant's <b>field operations</b>.</p></span>
  <span itemprop="description"><ul><li>BE Chemical</li></ul></span>
</div>
<div itemscope itemtype="http://schema.org/Organization"><span itemprop="name">Not a job</span></div>
</body></html>`;

const RDFA = `
<div vocab="http://schema.org/" typeof="JobPosting">
  <h2 property="title">Sales Officer</h2>
  <div property="description"><p>Sell paint.</p></div>
  <span property="datePosted" content="2026-11-01">1 Nov</span>
  <div property="hiringOrganization" typeof="Organization"><span property="name">Berger</span></div>
  <div property="jobLocation" typeof="Place">
    <div property="address" typeof="PostalAddress">
      <span property="addressLocality">Kolkata</span><span property="addressCountry">IN</span>
    </div>
  </div>
  <a property="url" href="/career/sales-officer">Apply</a>
</div>`;

describe('JobPosting microdata', () => {
  it('reads a SuccessFactors job page as its JSON-LD would be', () => {
    const [job, ...rest] = markupJobPostings(SUCCESSFACTORS);
    expect(rest).toHaveLength(0);
    expect(job).toMatchObject({
      '@type': 'JobPosting',
      title: 'EXECUTIVE N- FIELD OPERATIONS',
      datePosted: '2026-10-28T07:00:00+00:00',
      hiringOrganization: { name: 'Asian Paints Ltd' },
      jobLocation: {
        '@type': 'Place',
        address: { addressLocality: 'Dahej', addressRegion: 'GJ', addressCountry: 'IN' },
      },
    });
    // The description's parts, as markup
    expect(job.description).toContain('<b>field operations</b>');
    expect(job.description).toContain('<li>BE Chemical</li>');
  });

  it('maps through the JSON-LD field map unchanged', () => {
    const [node] = extractJobPostingNodes(SUCCESSFACTORS);
    const item = mapItem(node, JOBPOSTING_JSON_MAP, jsonGetter, { sourceUrl: 'u' });
    expect(item.fields).toMatchObject({
      title: 'EXECUTIVE N- FIELD OPERATIONS',
      companyName: 'Asian Paints Ltd',
    });
    const [summary] = extractJobPostings(SUCCESSFACTORS);
    expect(summary.india).toBe(true);
    expect(summary.places).toEqual(expect.arrayContaining(['Dahej']));
  });
});

describe('JobPosting RDFa', () => {
  it('reads properties, nested items and links', () => {
    const [job] = markupJobPostings(RDFA, 'https://www.bergerpaints.com/career');
    expect(job).toMatchObject({
      title: 'Sales Officer',
      datePosted: '2026-11-01',
      hiringOrganization: { name: 'Berger' },
      jobLocation: { address: { addressLocality: 'Kolkata', addressCountry: 'IN' } },
      url: 'https://www.bergerpaints.com/career/sales-officer',
    });
  });
});

describe('page markup', () => {
  it('prefers JSON-LD when a page has both', () => {
    const both = `<script type="application/ld+json">{"@type":"JobPosting","title":"From JSON-LD"}</script>${SUCCESSFACTORS}`;
    expect(extractJobPostingNodes(both).map((n) => n.title)).toEqual(['From JSON-LD']);
  });

  it('finds nothing on a page with neither', () => {
    expect(markupJobPostings('<div itemscope itemtype="http://schema.org/Product"></div>')).toEqual(
      []
    );
  });

  it("writes Java's dates as ISO 8601", () => {
    expect(normaliseMarkupDate('Wed Oct 28 07:00:00 IST 2026')).toBe('2026-10-28T07:00:00+05:30');
    expect(normaliseMarkupDate('2026-10-28')).toBe('2026-10-28');
    expect(normaliseMarkupDate('Wed Oct 28 07:00:00 XYZ 2026')).toBe(
      'Wed Oct 28 07:00:00 XYZ 2026'
    );
  });
});
