/**
 * Websites for seeds that have none, from a company's Wikipedia infobox
 * (discovery/seed-websites.ts, 5 Nov 2026).
 */
jest.mock('../../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../http/client', () => ({ ingestHttp: {} }));

import type { IngestHttpClient, IngestResponse } from '../../http/client';
import {
  lookUpWebsite,
  websiteFromWikipediaHtml,
  wikipediaTitles,
  wikipediaUrl,
} from '../seed-websites';

const companyPage = (website: string, boxClass = 'infobox ib-company vcard') => `
<html><body>
<table class="${boxClass}"><tbody>
<tr><th scope="row" class="infobox-label">Type</th><td class="infobox-data">Public</td></tr>
<tr><th scope="row" class="infobox-label">Industry</th><td class="infobox-data">Food and beverage</td></tr>
<tr><th scope="row" class="infobox-label">Website</th><td class="infobox-data"><span class="url"><a rel="nofollow" class="external text" href="${website}">site</a></span></td></tr>
</tbody></table>
<p>Body</p>
</body></html>`;

describe('wikipediaTitles', () => {
  it('tries the name, then the name with "Limited"', () => {
    expect(wikipediaTitles('Coffee Day Enterprises')).toEqual([
      'Coffee Day Enterprises',
      'Coffee Day Enterprises Limited',
    ]);
  });

  it('reads an all-caps name in title case, short words kept', () => {
    expect(wikipediaTitles('JINDAL STEEL')).toEqual([
      'Jindal Steel',
      'Jindal Steel Limited',
      'JINDAL STEEL',
    ]);
    expect(wikipediaTitles('NTPC GREEN ENERGY')[0]).toBe('NTPC Green Energy');
  });

  it('tries a leading "The" away, with "Limited"', () => {
    expect(wikipediaTitles('The Indian Hotels Company')).toEqual([
      'The Indian Hotels Company',
      'The Indian Hotels Company Limited',
      'Indian Hotels Company Limited',
    ]);
  });

  it('adds no second "Limited"', () => {
    expect(wikipediaTitles('Aarti Drugs Limited')).toEqual(['Aarti Drugs Limited']);
  });
});

describe('wikipediaUrl', () => {
  it('makes a /wiki/ address', () => {
    expect(wikipediaUrl('Mahindra & Mahindra')).toBe(
      'https://en.wikipedia.org/wiki/Mahindra_%26_Mahindra'
    );
  });
});

describe('websiteFromWikipediaHtml', () => {
  it("reads a company infobox's website", () => {
    expect(websiteFromWikipediaHtml(companyPage('https://www.coffeeday.com/'))).toBe(
      'https://www.coffeeday.com/'
    );
  });

  it('takes an infobox with company rows even without the company class', () => {
    expect(websiteFromWikipediaHtml(companyPage('https://example.in/', 'infobox vcard'))).toBe(
      'https://example.in/'
    );
  });

  it("doesn't read a person's or a place's infobox", () => {
    const person = `<table class="infobox biography vcard"><tr><th class="infobox-label">Born</th><td>1950</td></tr>
<tr><th class="infobox-label">Website</th><td><a class="external text" href="https://person.example/">x</a></td></tr></table>`;
    expect(websiteFromWikipediaHtml(person)).toBeNull();
  });

  it("doesn't read a disambiguation page", () => {
    const page = `<div id="disambigbox"></div>${companyPage('https://www.coffeeday.com/')}`;
    expect(websiteFromWikipediaHtml(page)).toBeNull();
  });

  it('is null with no website row, or a link to Wikipedia itself', () => {
    expect(
      websiteFromWikipediaHtml('<table class="infobox ib-company"><tr></tr></table>')
    ).toBeNull();
    expect(websiteFromWikipediaHtml(companyPage('https://en.wikipedia.org/wiki/X'))).toBeNull();
  });
});

describe('lookUpWebsite', () => {
  it('tries the next title when an article is missing', async () => {
    const asked: string[] = [];
    const http = {
      request: jest.fn(async (url: string): Promise<IngestResponse> => {
        asked.push(url);
        return url.endsWith('Coffee_Day_Enterprises')
          ? { outcome: 'http_error', status: 404, url, body: '', bytes: 0 }
          : {
              outcome: 'ok',
              status: 200,
              url,
              body: companyPage('https://www.coffeeday.com/'),
              bytes: 1,
            };
      }),
    } as unknown as IngestHttpClient;
    await expect(lookUpWebsite(http, 'Coffee Day Enterprises')).resolves.toEqual({
      website: 'https://www.coffeeday.com/',
      title: 'Coffee Day Enterprises Limited',
    });
    expect(asked).toHaveLength(2);
  });

  it('is null when no title leads to a company with a website', async () => {
    const http = {
      request: jest.fn(
        async (url: string): Promise<IngestResponse> => ({
          outcome: 'http_error',
          status: 404,
          url,
          body: '',
          bytes: 0,
        })
      ),
    } as unknown as IngestHttpClient;
    await expect(lookUpWebsite(http, 'Nowhere Co')).resolves.toBeNull();
  });
});
