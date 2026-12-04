/**
 * Hiding phone numbers and emails (PLAN.md D2, D10): in every way people
 * write them, in any field of a post, and without hiding pay or dates.
 */
jest.mock('../../config/prisma', () => ({ __esModule: true, default: {}, prisma: {} }));

import {
  contactsInHtml,
  findContacts,
  HIDDEN_HTML,
  HIDDEN_TEXT,
  isContactLink,
  isWhatsAppLink,
  maskHtml,
  maskText,
  withoutContact,
} from '../contact-text';
import { editTexts, maskContent, typedContacts } from '../texts';
import { char, fancy, keycaps } from './fancy';
import { requirement, role, social, uuid } from './fixtures';

describe('finding phone numbers', () => {
  it.each([
    '9876543210',
    '98765 43210',
    '98765-43210',
    '+91 98765 43210',
    '+91-9876543210',
    '91 98765 43210',
    '09876543210',
    '(+91) 98765.43210',
    '9 8 7 6 5 4 3 2 1 0',
    '+971 50 123 4567',
    '0120-4567890',
    '1800 123 4567',
    '९८७६५४३२१०',
    `98765${String.fromCharCode(0x200b)}43210`,
  ])('finds %s', (number) => {
    const found = findContacts(`Call ${number} today`);
    expect(found).toHaveLength(1);
    expect(found[0].kind).toBe('PHONE');
    expect(maskText(`Call ${number} today`)).not.toMatch(/[\d०-९]{4}/);
  });

  it.each([
    'Salary 25,000 to 30,000 a month',
    'Salary 60000-90000',
    'Pay: ₹9876543210 turnover',
    'From 01-12-2026 to 15-12-2026',
    'Reference 20261130',
    'Pin code 201301',
    '10:00 AM to 5:00 PM',
    '3.5 to 6 LPA for 2024 and 2025 batches',
    'Pay 60000 - 90000 or 8000 - 100000',
    `${fancy('25,000 to 30,000')} a month`,
    `₹${fancy('9876543210')} turnover`,
    'वेतन ₹१५,००० से ₹२०,०००',
    'Timings 9.00 - 1.00, 2.00 - 6.00',
    'From 9 - 12 - 2026 to 12 - 12 - 2026',
    `${keycaps('1')} Cook ${keycaps('2')} Driver ${char(0x2462)} Guard`,
    'Apply @ careers.abc.com, or visit us @ www.abc.com',
    'Interview @ 10.30 am, salary @ 25000. In hand',
    'HR @ Zoho, hiring @ Outlook Group',
    'Follow @hireadda. In the comments, tag @friend . Com',
    'Work at abc. Dot the i. Join at gmail office',
  ])('leaves “%s” alone', (text) => {
    expect(findContacts(text)).toEqual([]);
  });
});

// All but the Hindi digits were shown before the tap until 1 Dec 2026
describe('finding them however they’re written', () => {
  it.each([
    ['a fancy font', fancy('98765 43210'), '98765 43210'],
    ['keycap emoji', keycaps('9876543210'), '9876543210'],
    ['spaced keycap emoji', [...'9876543210'].map(keycaps).join(' '), '9 8 7 6 5 4 3 2 1 0'],
    [
      'circles',
      [...'987654321'].map((d) => char(0x245f + Number(d))).join('') + char(0x24ea),
      '9876543210',
    ],
    ['Hindi digits', '९८७६५ ४३२१०', '98765 43210'],
    ['a non-breaking hyphen', `98765${char(0x2011)}43210`, '98765-43210'],
    ['an invisible mark inside', `98765${char(0x200e)} 43210`, '98765 43210'],
    ['a line through it', [...'9876543210'].map((d) => d + char(0x336)).join(''), '9876543210'],
    ['a dash with spaces', '98765 - 43210', '98765 - 43210'],
    ['dashes with spaces', '+91 - 987 - 654 - 3210', '+91 - 987 - 654 - 3210'],
    ['a landline with spaced dashes', '0120 - 456 - 7890', '0120 - 456 - 7890'],
    ['an email in a fancy font', fancy('hr@abc.com'), 'hr@abc.com'],
    ['an email in small capitals', 'ʜʀ@ᴀʙᴄ.ᴄᴏᴍ', 'hr@abc.com'],
    ['a full-width email', `hr${char(0xff20)}abc${char(0xff0e)}com`, 'hr@abc.com'],
    ['an invisible space in an email', `hr${char(0x200b)}@abc${char(0x00ad)}.com`, 'hr@abc.com'],
    ['a space after the @', 'hr@ abc.com', 'hr@abc.com'],
    ['a space before the @', 'hr @abc.com', 'hr@abc.com'],
    ['a name with spaces round the @', 'ravi.kumar @ abc.co.in', 'ravi.kumar@abc.co.in'],
    ['spaces round everything', 'ravi @ gmail . com', 'ravi@gmail.com'],
    ['spaces round the dot', 'hr@abc . com', 'hr@abc.com'],
    ['a bracketed dot', 'hr@abc[dot]com', 'hr@abc.com'],
    ['a bracketed @', 'hr(@)abc(.)com', 'hr@abc.com'],
    ['“at” and “dot”', 'ravi at gmail dot com', 'ravi@gmail.com'],
    ['“at” alone', 'ravi at gmail.com', 'ravi@gmail.com'],
    ['no ending', 'ravi@gmail', 'ravi@gmail'],
  ])('reads %s', (_name, typed, plain) => {
    const text = `Call ${typed} today`;
    expect(findContacts(text)).toEqual([
      { kind: expect.any(String), text: plain, index: 5, end: 5 + typed.length },
    ]);
    expect(maskText(text)).toBe(`Call ${HIDDEN_TEXT} today`);
    expect(maskHtml(`<p>${text}</p>`)).toBe(`<p>Call ${HIDDEN_HTML} today</p>`);
  });

  it('finds a number next to a circled one, or in WhatsApp’s marks', () => {
    for (const typed of [
      `9876543210${char(0x2460)}`,
      `${char(0x2776)}9876543210`,
      '*98765* *43210*',
      '_98765_-_43210_',
    ]) {
      expect(maskText(typed)).toContain(HIDDEN_TEXT);
      expect(maskText(typed)).not.toMatch(/\d{3}/);
    }
  });

  it('keeps two apart', () => {
    expect(findContacts('98765 - 43210 / 98765 - 43211').map((f) => f.text)).toEqual([
      '98765 - 43210',
      '98765 - 43211',
    ]);
  });
});

describe('finding emails and chat links', () => {
  it.each([
    ['hr@abc.co.in', 'EMAIL'],
    ['ravi.kumar+jobs@gmail.com', 'EMAIL'],
    ['ravi [at] gmail [dot] com', 'EMAIL'],
    ['ravi(at)gmail.com', 'EMAIL'],
    ['https://wa.me/919876543210', 'PHONE'],
    ['https://www.wa.me/919876543210', 'PHONE'],
    ['wa.me/919876543210?text=Hi', 'PHONE'],
    ['https://wa.me/message/ABC123', 'PHONE'],
    ['wa.link/abc123', 'PHONE'],
    ['https://api.whatsapp.com/send?phone=919876543210', 'PHONE'],
    ['t.me/+919876543210', 'PHONE'],
  ])('finds %s', (text, kind) => {
    const found = findContacts(`Send your resume: ${text}`);
    expect(found.map((f) => f.kind)).toEqual([kind]);
  });

  // Posts are searched every time they're shown, so long text can't be slow
  it('stays quick on long text with no spaces, and still finds what comes after it', () => {
    for (const text of ['x'.repeat(60_000), 'a.'.repeat(30_000), '1'.repeat(60_000)]) {
      const started = Date.now();
      const found = findContacts(`${text} ravi@abc.com`).map((f) => f.text);
      expect(found).toContain('ravi@abc.com');
      expect(Date.now() - started).toBeLessThan(2_000);
    }
  });

  it('finds an email however much is put in front of it', () => {
    expect(findContacts(`${'.'.repeat(200)}ravi@abc.com`)[0].text).toMatch(/ravi@abc\.com$/);
  });

  it('keeps a group invitation: it isn’t anyone’s number', () => {
    const invite =
      'Join https://chat.whatsapp.com/AbCdEfGhIjK and https://whatsapp.com/channel/0029Va';
    expect(findContacts(invite)).toEqual([]);
    for (const link of [
      'https://chat.whatsapp.com/AbCdEfGhIjK',
      'https://t.me/+7AbCdEfGhIjK',
      'https://t.me/hireadda',
      // Sharing a message, and a different site
      'https://wa.me/?text=Hi',
      'https://api.whatsapp.com/send?text=Hi',
      'https://mywa.me/9876543',
    ]) {
      expect(isContactLink(link)).toBe(false);
      expect(findContacts(link)).toEqual([]);
    }
  });

  it('knows a link that is itself a contact detail', () => {
    expect(isContactLink('https://wa.me/919876543210')).toBe(true);
    expect(isContactLink('wa.me/919876543210')).toBe(true);
    for (const chat of ['www.wa.me/919876543210', 'wa.me/message/ABC123', 'https://wa.link/abc']) {
      expect(isContactLink(chat)).toBe(true);
      expect(isWhatsAppLink(chat)).toBe(true);
    }
    expect(isContactLink('mailto:hr@abc.in')).toBe(true);
    expect(isContactLink('https://careers.abc.in/jobs/1')).toBe(false);
    expect(isWhatsAppLink('https://wa.me/919876543210')).toBe(true);
    expect(isWhatsAppLink('tel:+919876543210')).toBe(false);
  });
});

describe('hiding them in formatted text', () => {
  it('replaces each with a chip to tap', () => {
    expect(maskHtml('<p>Call <strong>98765 43210</strong> or hr@abc.in</p>')).toBe(
      `<p>Call <strong>${HIDDEN_HTML}</strong> or ${HIDDEN_HTML}</p>`
    );
  });

  it('hides links that call, email or open a chat, with their addresses', () => {
    const html =
      '<p><a href="tel:+919876543210">Call us</a> <a href="mailto:hr@abc.in">Email</a> ' +
      '<a href="https://wa.me/919876543210">Chat</a> <a href="https://abc.in">Site</a></p>';
    const masked = maskHtml(html);
    expect(masked).not.toMatch(/9876543210|hr@abc\.in/);
    expect(masked).toContain('https://abc.in');
  });

  it('hides a number that formatting splits', () => {
    const masked = maskHtml('<p>Call 987<strong>654</strong>3210 now</p>');
    expect(masked.replace(/<[^>]+>/g, '')).not.toMatch(/987|3210/);
    expect(masked).toContain('data-contact-hidden');
  });

  // Each was shown before the tap until 1 Dec 2026: its parts were read with
  // a space between them, so nothing looked like an email
  it.each([
    'hr@<strong>abc</strong>.in',
    '<u>hr</u>@abc.in',
    'hr<em>@</em>abc<s>.</s>in',
    'hr@abc<mark style="background-color: #fef08a">.in</mark>',
    'hr@<a href="https://abc.in">abc.in</a>',
    '<span style="color: #b91c1c">hr</span>@abc<code>.in</code>',
    'wa.me/<strong>91987</strong>6543210',
  ])('hides “%s” however it’s formatted', (split) => {
    for (const html of [`<p>Write to ${split} today</p>`, `<ul><li><p>${split}</p></li></ul>`]) {
      expect(contactsInHtml(html)).toHaveLength(1);
      const words = maskHtml(html).split(HIDDEN_HTML).join('');
      expect(words.replace(/<[^>]+>/g, '')).not.toMatch(/hr|abc|987/);
    }
  });

  it('hides one that could still be read across blocks, or outside any', () => {
    for (const html of [
      '<p>Call <strong>98765</strong></p><p>43210 or <em>Ravi</em></p>',
      'Call 987<b>65</b>43210',
      '<p>hr@abc.in, or</p><p>98765</p><p>43210</p>',
    ]) {
      const masked = maskHtml(html);
      expect(masked).toContain('data-contact-hidden');
      expect(contactsInHtml(masked)).toEqual([]);
      expect(masked.replace(/<[^>]+>/g, '')).not.toMatch(/98765|43210|hr@/);
    }
  });

  it('gives back text without contact details exactly as it was', () => {
    const html = '<p>Interviews at <em>10 AM</em> &amp; 4 PM</p><ul><li>Bring a resume</li></ul>';
    expect(maskHtml(html)).toBe(html);
  });

  it('never turns typed text into HTML', () => {
    const masked = maskHtml('<p>&lt;img src=x&gt; 98765 43210</p>');
    expect(masked).toContain('&lt;img src=x&gt;');
    expect(masked).not.toContain('<img');
  });
});

describe('short texts for the filters', () => {
  it('are exactly as typed, or without the contact detail and what was round it', () => {
    for (const text of ['Urgent', 'Sales & Marketing (B2B)', 'C++', 'Walk-in - today', '', '+91']) {
      expect(withoutContact(text)).toBe(text);
    }
    const tidied: Array<[typed: string, shown: string]> = [
      ['Telecaller (98765 43210)', 'Telecaller'],
      ['Telecaller - 98765 43210', 'Telecaller'],
      ['Call: +91 98765 43210', 'Call'],
      ['98765 43210 | Indore', 'Indore'],
      ['Ravi, hr@abc.in, Noida', 'Ravi, , Noida'],
      ['98765 43210', ''],
    ];
    for (const [typed, shown] of tidied) expect(withoutContact(typed)).toBe(shown);
  });
});

describe('every field of a post', () => {
  const NUMBER = '98765 43210';

  /** A post with a number typed in every field that takes words */
  const everywhere = () =>
    requirement(
      {
        headline: `Hiring now ${NUMBER}`,
        body: `<p>Call ${NUMBER}</p>`,
        publisher: { name: `Ravi ${NUMBER}`, line: `Call ${NUMBER}`, kind: 'PERSON' },
        labels: ['Urgent'],
        place: `Noida ${NUMBER}`,
        media: [{ id: uuid(5), alt: `Poster ${NUMBER}`, caption: `Call ${NUMBER}` }],
        files: [{ id: uuid(6), title: `Form ${NUMBER}` }],
        poll: {
          question: `Call ${NUMBER}?`,
          options: [
            { key: 'yes1', text: `Yes ${NUMBER}` },
            { key: 'no11', text: 'No' },
          ],
        },
        link: { url: 'https://abc.in', title: `ABC ${NUMBER}`, description: `Call ${NUMBER}` },
        button: { text: 'Chat with us', url: 'https://wa.me/919876543210' },
        contacts: [{ name: 'Ravi', phone: NUMBER }],
      },
      {
        companyName: `ABC ${NUMBER}`,
        about: `About us: ${NUMBER}`,
        agencyName: `Agency ${NUMBER}`,
        industry: `Food ${NUMBER}`,
        interviewRounds: `Two, call ${NUMBER}`,
        interviewMode: `Phone ${NUMBER}`,
        applyUrl: 'wa.me/919876543210',
        applyText: `Call ${NUMBER}`.slice(0, 30),
        applyNote: `<p>Call ${NUMBER}</p>`,
        reference: `REF ${NUMBER}`,
        walkIn: {
          on: true,
          from: '2026-12-01',
          venue: `Sector 62, call ${NUMBER}`,
          documents: `Resume, or call ${NUMBER}`,
          mapUrl: 'https://wa.me/919876543210',
        },
        roles: [
          role({
            title: `Sales ${NUMBER}`,
            department: `Sales ${NUMBER}`,
            skills: [`Excel ${NUMBER}`],
            joining: `Call ${NUMBER}`,
            incentives: `Call ${NUMBER}`,
            bond: `Call ${NUMBER}`,
            responsibilities: `<p>Call ${NUMBER}</p>`,
            requirements: `<p>Call ${NUMBER}</p>`,
            benefits: `<p>Call ${NUMBER}</p>`,
            benefitItems: [{ key: 'custom', label: `Cab ${NUMBER}`, group: 'OTHER' }],
          }),
        ],
      }
    );

  it('has nothing left to find once it’s hidden', () => {
    const post = everywhere();
    expect(typedContacts(post).length).toBeGreaterThan(20);
    const { contacts: _fields, ...shown } = maskContent(post);
    expect(JSON.stringify(shown)).not.toMatch(/98765|43210/);
  });

  it('keeps ids, choices and dates exactly as they were', () => {
    const post = everywhere();
    const masked = maskContent(post);
    expect(masked.media[0].id).toBe(post.media[0].id);
    expect(masked.poll?.options[0].key).toBe('yes1');
    expect(masked.requirement?.walkIn.from).toBe('2026-12-01');
    expect(masked.requirement?.roles[0].payPeriod).toBe('YEAR');
    expect(masked.labels).toEqual(['Urgent']);
    expect(masked.contacts).toEqual(post.contacts);
  });

  it('doesn’t count the source and notes, which visitors never see', () => {
    const post = social({ source: `Group of ${NUMBER}`, notes: `Spoke to ${NUMBER}` });
    expect(typedContacts(post)).toEqual([]);
    // But what changes every text still reaches them (removing someone's details)
    const edited = editTexts(post, { plain: maskText, html: maskHtml, link: (u) => u });
    expect(edited.source).toContain(HIDDEN_TEXT);
    expect(edited.notes).toContain(HIDDEN_TEXT);
  });
});
