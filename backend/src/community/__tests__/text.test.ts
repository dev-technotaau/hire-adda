/**
 * A post's text as it's cleaned, searched and shown (PLAN.md 5.13, 6.2, 8),
 * who it's from (6.8), and the site's rich text cleaning for list fields.
 */
import type { Request, Response } from 'express';
import { richText } from '../../middleware/rich-text';
import { xssSanitize } from '../../middleware/xss-sanitize';
import { RICH_TEXT_FIELDS } from '../content';
import { linkWarning, videoLink, webUrl } from '../links';
import { placeName, readPlaces } from '../places';
import { imitatesUs, namedPublisher, publisherLetter } from '../publisher';
import {
  charCount,
  cleanPostHtml,
  hashtagKey,
  hashtagsIn,
  isBlank,
  linkHashtags,
  nameKey,
  searchable,
  searchWords,
  shorten,
  textOf,
  wordCount,
} from '../text';
import { char, fancy } from './fancy';

const clean = (html: string) => cleanPostHtml(html, 60_000);

describe('cleaning a post’s text', () => {
  it('keeps the editor’s formatting', () => {
    const html =
      '<h3>Today</h3><p><strong>Bold</strong> <em>italic</em> <u>under</u> <s>struck</s></p>' +
      '<ul><li>One</li></ul><ol><li>Two</li></ol><blockquote><p>Quote</p></blockquote>';
    expect(clean(html)).toBe(html);
  });

  it('removes anything that could run or load something', () => {
    const html = clean(
      '<p onclick="x()">Hi<script>alert(1)</script><img src="x" onerror="x()">' +
        '<iframe src="https://x.in"></iframe><svg onload="x()"></svg></p>' +
        '<a href="javascript:alert(1)">link</a><form><input></form>'
    );
    expect(html).not.toMatch(/script|onclick|onerror|onload|<img|<iframe|<svg|<form|javascript/i);
    expect(html).toContain('Hi');
    expect(html).toContain('link');
  });

  it('keeps only the fixed colours, however the browser wrote them', () => {
    expect(clean('<p><span style="color: rgb(30, 64, 175)">Blue</span></p>')).toContain(
      'style="color: #1e40af"'
    );
    const dropped = clean(
      '<p><span style="color: #eeeeee; font-size: 40px; position: fixed">Pale</span></p>'
    );
    expect(dropped).toBe('<p>Pale</p>');
    expect(clean('<p><mark style="background-color: #fef9c3">Note</mark></p>')).toContain(
      'background-color: #fef9c3'
    );
    expect(clean('<p><mark style="background-color: #000000">Note</mark></p>')).not.toContain(
      '#000000'
    );
  });

  it('makes page headings the post’s own', () => {
    expect(clean('<h1>One</h1><h2>Two</h2><h5>Five</h5>')).toBe(
      '<h3>One</h3><h3>Two</h3><h4>Five</h4>'
    );
  });

  it('marks links as not ours, and opens them in a new tab', () => {
    const html = clean('<p><a href="https://abc.in/?a=1&amp;b=2" rel="x" onclick="y">Site</a></p>');
    expect(html).toContain('href="https://abc.in/?a=1&amp;b=2"');
    expect(html).toContain('rel="nofollow ugc noopener noreferrer"');
    expect(html).toContain('target="_blank"');
    expect(html).not.toContain('onclick');
  });

  it('knows an empty editor', () => {
    expect(isBlank('<p></p>')).toBe(true);
    expect(isBlank('<p>&nbsp;</p>')).toBe(true);
    expect(isBlank('<p>Hi</p>')).toBe(false);
  });
});

describe('formatting kept in every role (middleware/rich-text)', () => {
  const send = (body: unknown) => {
    const req = { body, path: '/api/v1/super-admin/community/posts', query: {} } as Request;
    xssSanitize()(req, {} as Response, () => undefined);
    richText(
      'post',
      RICH_TEXT_FIELDS.map((f) => `content.${f}`)
    )(req, {} as Response, () => undefined);
    return req.body as { content: Record<string, any> };
  };

  it('keeps each role’s formatting, and strips it everywhere else', () => {
    const { content } = send({
      content: {
        headline: '<b>Hiring</b>',
        body: '<p>Intro <strong>bold</strong><script>x</script></p>',
        requirement: {
          applyNote: '<p><em>Email</em> us</p>',
          about: '<p>About</p>',
          roles: [
            { title: '<i>One</i>', responsibilities: '<ul><li>Sell</li></ul>' },
            { title: 'Two', requirements: '<p>A <u>degree</u></p>', benefits: '<p>Cab</p>' },
          ],
        },
      },
    });
    expect(content.headline).toBe('Hiring');
    expect(content.body).toBe('<p>Intro <strong>bold</strong></p>');
    expect(content.requirement.applyNote).toBe('<p><em>Email</em> us</p>');
    expect(content.requirement.about).toBe('About');
    expect(content.requirement.roles[0]).toEqual({
      title: 'One',
      responsibilities: '<ul><li>Sell</li></ul>',
    });
    expect(content.requirement.roles[1].requirements).toBe('<p>A <u>degree</u></p>');
    expect(content.requirement.roles[1].benefits).toBe('<p>Cab</p>');
  });

  it('copes with lists and values of the wrong kind', () => {
    expect(() => send({ content: { requirement: { roles: 'none' } } })).not.toThrow();
    expect(() => send({ content: { requirement: { roles: [null, 4, {}] } } })).not.toThrow();
    expect(() => send({ content: null })).not.toThrow();
  });
});

describe('a text without its formatting', () => {
  it('has no spaces where there were none', () => {
    expect(textOf('<p>Bring <strong>two resumes</strong>, or <em>one</em>.</p>')).toBe(
      'Bring two resumes, or one.'
    );
    expect(textOf('<p>Re<u>sume</u> at <a href="https://abc.in">abc.in</a>!</p>')).toBe(
      'Resume at abc.in!'
    );
    // Screen readers and search can't read fancy letters
    expect(textOf(`<p><strong>${fancy('Urgent')}</strong> ʜɪʀɪɴɢ</p>`)).toBe('Urgent hiring');
    // Blocks still end a line
    expect(textOf('<h3>Jobs</h3><ul><li><p>One</p></li></ul><p>Two<br>Three</p>')).toMatch(
      /^Jobs\n• One\n+Two\nThree$/
    );
  });
});

describe('hashtags', () => {
  it('finds them in any script, once each', () => {
    expect(hashtagsIn('#Hiring in #नोएडा and #hiring_now, not a#b or #123')).toEqual([
      'hiring',
      'नोएडा',
      'hiring_now',
    ]);
    expect(hashtagKey('#Work From Home')).toBe('workfromhome');
    expect(hashtagKey('#1')).toBeNull();
  });

  it('reads fancy letters, and never takes a phone number', () => {
    expect(hashtagsIn(`#${fancy('NoidaJobs')} #call9876543210`)).toEqual(['noidajobs']);
    expect(hashtagKey('ʜɪʀɪɴɢ')).toBe('hiring');
    expect(hashtagKey('कॉल९८७६५४३२१०')).toBeNull();
    // The link goes to the same hashtag, shown as it was typed
    expect(linkHashtags(`<p>#${fancy('Noida')}</p>`)).toBe(
      `<p><a href="/community?tag=noida" data-hashtag="noida">#${fancy('Noida')}</a></p>`
    );
  });

  it('links them to the feed, but never inside another link', () => {
    const html = linkHashtags('<p>#Noida <a href="https://abc.in/#jobs">#jobs</a></p>');
    expect(html).toContain('<a href="/community?tag=noida" data-hashtag="noida">#Noida</a>');
    expect(html).toContain('<a href="https://abc.in/#jobs">#jobs</a>');
  });
});

describe('search, counts and names', () => {
  it('searches Hindi and other scripts as they’re written', () => {
    expect(searchable('  सेल्स   एग्जीक्यूटिव ')).toBe('सेल्स एग्जीक्यूटिव');
    expect(searchWords('Sales, EXECUTIVE  sales')).toEqual(['sales', 'executive']);
    expect(searchWords('a b c d e f g h i j')).toHaveLength(8);
    expect(searchable('C++ and .NET / R&D')).toBe('c++ and .net / r&d');
    expect(searchable(`${fancy('Sales')} ʜɪʀɪɴɢ`)).toBe('sales hiring');
  });

  it('counts words and what readers see as characters', () => {
    expect(wordCount('Hiring 5 people in Noida — urgent!')).toBe(6);
    expect(wordCount('हमें सेल्स के लिए लोग चाहिए')).toBe(6);
    expect(charCount('👨‍👩‍👧‍👦नि')).toBe(2);
  });

  it('compares names without case, spaces or accents, keeping vowel signs', () => {
    expect(nameKey('  José   ÁLVAREZ ')).toBe('josealvarez');
    expect(nameKey('रवि')).not.toBe(nameKey('रव'));
  });

  it('shortens at a word', () => {
    expect(shorten('Sales Executive in Noida', 18)).toBe('Sales Executive…');
    expect(shorten('Short', 18)).toBe('Short');
  });
});

describe('publishers', () => {
  it.each([
    ['Ravi Kumar', 'R'],
    ['Mr. Ravi Kumar', 'R'],
    ['Dr Anita Rao', 'A'],
    ['श्री रवि कुमार', 'र'],
    ['Prof. Dr. Sen', 'S'],
    ['Dr', 'D'],
    ['7 Seas Travels', '7'],
    ['"Quoted" Name', 'Q'],
    ['***', '#'],
  ])('“%s” gets %s', (name, letter) => {
    expect(publisherLetter(name)).toBe(letter);
  });

  it.each([
    'Hire Adda',
    'HIREADDA',
    'Hire  Adda Pune',
    'Нire Аdda',
    'H1re Adda',
    'Hiire Adda',
    fancy('Hire Adda'),
    'ʜɪʀᴇ ᴀᴅᴅᴀ',
    `${char(0x1f177)}ire Adda`,
  ])('refuses “%s”, which could pass for us', (name) => {
    expect(imitatesUs(name, 'Hire Adda')).toBe(true);
  });

  it.each(['Ravi Kumar', 'ABC Consultants', 'Hiring Team', 'Adda Foods'])('allows “%s”', (name) => {
    expect(imitatesUs(name, 'Hire Adda')).toBe(false);
  });

  it('never gives a named publisher a logo, and keeps one gradient for a name', () => {
    const one = namedPublisher({ name: 'Ravi Kumar', kind: 'PERSON' });
    const two = namedPublisher({ name: ' ravi  KUMAR ', kind: 'PERSON' });
    expect(one.logo).toBeNull();
    expect(one.official).toBe(false);
    expect(one.gradient).toBe(two.gradient);
  });
});

describe('links and places', () => {
  it('opens only real web addresses', () => {
    expect(webUrl('careers.abc.in/jobs')?.href).toBe('https://careers.abc.in/jobs');
    for (const bad of [
      'javascript:alert(1)',
      'http://127.0.0.1/',
      'http://localhost/',
      'http://[::1]/',
      'https://user:pass@abc.in',
      'ftp://abc.in',
      'not a link',
      '',
    ]) {
      expect(webUrl(bad)).toBeNull();
    }
  });

  it('flags short, lookalike and insecure links', () => {
    expect(linkWarning(webUrl('https://bit.ly/x') as URL)).toMatch(/short link/);
    expect(linkWarning(webUrl('https://xn--80ak6aa92e.com') as URL)).toMatch(/look like/);
    expect(linkWarning(webUrl('http://abc.in') as URL)).toMatch(/isn't a secure/);
    expect(linkWarning(webUrl('https://abc.in') as URL)).toBeNull();
  });

  it('reads YouTube and Vimeo links, and nothing else', () => {
    expect(videoLink('https://youtu.be/dQw4w9WgXcQ?t=1m5s')).toEqual({
      kind: 'youtube',
      id: 'dQw4w9WgXcQ',
      hash: null,
      start: 65,
    });
    expect(videoLink('https://www.youtube.com/shorts/dQw4w9WgXcQ')?.id).toBe('dQw4w9WgXcQ');
    expect(videoLink('https://vimeo.com/123456789/abcdef1234')).toMatchObject({
      kind: 'vimeo',
      id: '123456789',
      hash: 'abcdef1234',
    });
    expect(videoLink('https://evil.com/watch?v=dQw4w9WgXcQ')).toBeNull();
  });

  it('gives each city one name, whatever was typed', () => {
    expect(placeName('Bangalore')).toBe('Bengaluru');
    expect(placeName('Bengaluru, Karnataka')).toBe('Bengaluru');
    expect(placeName('Work from home')).toBe('Remote');
    expect(placeName('Dubai, UAE')).toBe('Dubai');
    expect(readPlaces('Mumbai / Pune').map((p) => p.name)).toEqual(['Mumbai', 'Pune']);
    expect(readPlaces('Noida')[0].state).toBe('Uttar Pradesh');
  });
});
