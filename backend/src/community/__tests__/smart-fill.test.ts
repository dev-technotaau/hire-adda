/**
 * Smart fill (PLAN.md 6.4): what a pasted message's lines become, and that
 * nothing in it is ever lost.
 */
jest.mock('../../config/prisma', () => ({ __esModule: true, default: {}, prisma: {} }));
jest.mock('../../config/redis', () => ({ __esModule: true, redis: { status: 'end' } }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../settings', () => ({ getSettings: jest.fn() }));

import { chatHtml, pointsHtml, tidyMessage } from '../chat-text';
import { looksLikeRole, readMessage } from '../smart-fill';
import { textOf } from '../text';
import { fancy } from './fancy';
import {
  readEducation,
  readExperience,
  readOpenings,
  readPay,
  readPlaceList,
} from '../message-fields';

const now = new Date('2026-11-30T10:00:00+05:30');
const labels = [
  'Urgent',
  'Walk-in',
  'Freshers',
  'Work from home',
  'Immediate joining',
  'Part-time',
  'Internship',
];
const read = (...lines: string[]) => {
  const content = readMessage(lines.join('\n'), { now, labels });
  const requirement = content.requirement!;
  return { content, requirement, roles: requirement.roles, intro: textOf(content.body) };
};

describe('a message with labels', () => {
  it('fills every field it names, and leaves nothing over', () => {
    const { content, requirement, roles, intro } = read(
      '*Urgent Requirement* 🔥',
      '',
      '*Company:* ABC Foods Pvt Ltd',
      '*Position:* Field Sales Executive',
      '*Location:* Vijay Nagar, Indore',
      '*Salary:* 15k - 25k + Incentives',
      '*Experience:* 0-2 years',
      '*Qualification:* Any Graduate',
      '*Vacancy:* 10',
      '*Age:* 18-35',
      '*Gender:* Male',
      '',
      '*Contact:* HR Priya 98765 43210',
      '*Email:* hr@abcfoods.in'
    );
    expect(requirement.companyName).toBe('ABC Foods Pvt Ltd');
    expect(roles).toHaveLength(1);
    expect(roles[0]).toMatchObject({
      title: 'Field Sales Executive',
      openings: 10,
      places: ['Vijay Nagar, Indore'],
      payMin: 15000,
      payMax: 25000,
      payPeriod: 'MONTH',
      incentives: 'Incentives',
      experienceMin: 0,
      experienceMax: 2,
      freshers: true,
      education: 'BACHELORS',
      ageMin: 18,
      ageMax: 35,
      gender: 'MALE',
    });
    expect(content.contacts).toEqual([
      expect.objectContaining({
        name: 'Priya',
        title: 'HR',
        phone: '+919876543210',
        email: 'hr@abcfoods.in',
      }),
    ]);
    expect(content.labels).toEqual(['Urgent', 'Freshers']);
    expect(intro).toBe('');
  });

  it('reads fancy letters and labels without a colon', () => {
    const { roles } = read('𝗣𝗼𝘀𝗶𝘁𝗶𝗼𝗻 : HR Executive', 'Salary 18k to 22k', 'Location Bhopal');
    expect(roles[0]).toMatchObject({
      title: 'HR Executive',
      payMin: 18000,
      payMax: 22000,
      places: ['Bhopal'],
    });
  });

  it('keeps a line whole when a field can’t say all of it', () => {
    const { roles, intro } = read(
      'Position: Accountant',
      'Salary: 20k in hand',
      'Experience: 1 year in a CA firm',
      'Timing: 10 am to 7 pm'
    );
    expect(roles[0]).toMatchObject({ payMin: 20000, experienceMin: 1 });
    for (const kept of ['20k in hand', '1 year in a CA firm', '10 am to 7 pm']) {
      expect(intro).toContain(kept);
    }
  });

  it('reads Hindi labels and words', () => {
    const { content, roles } = read(
      'पद: सेल्स एग्जीक्यूटिव',
      'स्थान: इंदौर',
      'वेतन: 15000 - 20000',
      'अनुभव: 1 साल',
      'संपर्क: 9876543210'
    );
    expect(roles[0]).toMatchObject({
      title: 'सेल्स एग्जीक्यूटिव',
      places: ['इंदौर'],
      payMin: 15000,
      payMax: 20000,
      experienceMin: 1,
    });
    expect(content.contacts[0].phone).toBe('+919876543210');
  });
});

describe('who to contact', () => {
  it('puts a name and what they do with the number on the next line', () => {
    for (const person of [
      'Ravi Kumar, HR Manager',
      'Ravi Kumar (HR Manager)',
      'Ravi Kumar - HR Manager',
    ]) {
      const { content, intro } = read(
        'Hiring Telecallers',
        `Contact person: ${person}`,
        'Phone: 98765 43210'
      );
      expect(content.contacts).toEqual([
        expect.objectContaining({
          name: 'Ravi Kumar',
          title: 'HR Manager',
          phone: '+919876543210',
        }),
      ]);
      expect(intro).toBe('');
    }
  });

  it('reads them on the same line too', () => {
    const { content, intro } = read('Hiring Telecallers', 'Call Priya, Recruiter: 98765 43210');
    expect(content.contacts[0]).toMatchObject({ name: 'Priya', title: 'Recruiter' });
    expect(intro).toBe('');
  });

  const people = (line: string) =>
    read('Hiring Accountant', line).content.contacts.map((c) =>
      [c.name, c.title, c.phone || c.whatsapp, c.email].filter(Boolean).join(' ')
    );

  // Until 1 Dec 2026 they all had the first person's name
  it.each([
    ['Contact: Priya 98765 43210 / Rahul 98765 43211'],
    ['Contact Priya - 98765 43210, Rahul - 98765 43211'],
    ['98765 43210 (Priya), 98765 43211 (Rahul)'],
    ['Ms Priya +91 98765 43210 Mr Rahul +91 98765 43211'],
  ])('gives each person on a line their own number: “%s”', (line) => {
    expect(people(line)).toEqual(['Priya +919876543210', 'Rahul +919876543211']);
    expect(read('Hiring Accountant', line).intro).toBe('');
  });

  it('gives each person their own email, job and extra numbers', () => {
    expect(people('Call Amit 98765 43210, amit@abc.com or Neha 98765 43211, neha@abc.com')).toEqual(
      ['Amit +919876543210 amit@abc.com', 'Neha +919876543211 neha@abc.com']
    );
    expect(people('Priya (Recruiter) 98765 43210, Ravi Kumar (HR Manager) 98765 43211')).toEqual([
      'Priya Recruiter +919876543210',
      'Ravi Kumar HR Manager +919876543211',
    ]);
    expect(people('Contact Priya 98765 43210 / 98765 43211, Rahul 98765 43212')).toEqual([
      'Priya +919876543210',
      'Priya +919876543211',
      'Rahul +919876543212',
    ]);
    // One person's, as before
    expect(people('Share CV at hr@abc.com or WhatsApp 98765 43210 Priya')).toEqual([
      'Priya +919876543210 hr@abc.com',
    ]);
  });

  it('never takes a role or a company for somebody’s name', () => {
    expect(people('Hiring Telecallers in Indore, call 98765 43210')).toEqual(['+919876543210']);
    expect(people('Call ABC Foods on 98765 43210')).toEqual(['+919876543210']);
  });

  it('reads numbers and emails however they’re written', () => {
    expect(people(`Contact: Priya ${fancy('98765 43210')}, priya [at] abc [dot] com`)).toEqual([
      'Priya +919876543210 priya@abc.com',
    ]);
    expect(people('Call Priya on ९८७६५ - ४३२१०')).toEqual(['Priya +919876543210']);
  });

  it('keeps anything else that’s said about them', () => {
    const { intro } = read(
      'Hiring Telecallers',
      'Contact person: Ravi Kumar, HR Manager, only after 5 pm on working days',
      'Phone: 98765 43210'
    );
    expect(intro).toContain('only after 5 pm');
  });
});

describe('several roles', () => {
  it('come from a list, and share what’s said after it', () => {
    const { roles, intro } = read(
      '🔥 *Hiring for Multiple Positions* 🔥',
      '',
      '1. Accountant - 2 openings - 20k-25k',
      '2. Sales Manager – 5 nos – 4-6 LPA',
      '3. Telecaller (Female) - 10 posts - 12k to 15k',
      '4. Front Desk Executive - 1',
      '',
      'Location - Vijay Nagar, Indore',
      'Experience - 1-3 years'
    );
    expect(roles.map((r) => [r.title, r.openings, r.payMin])).toEqual([
      ['Accountant', 2, 20000],
      ['Sales Manager', 5, 400000],
      ['Telecaller', 10, 12000],
      ['Front Desk Executive', 1, null],
    ]);
    expect(roles[2].gender).toBe('FEMALE');
    for (const role of roles) {
      expect(role).toMatchObject({ places: ['Vijay Nagar, Indore'], experienceMin: 1 });
    }
    expect(intro).toBe('');
  });

  it('keep their own details when each has its own part', () => {
    const { roles, intro } = read(
      'We are hiring!',
      '',
      '*Sales Executive*',
      'Salary: 15,000',
      'Location: Indore',
      'Experience: Fresher can apply',
      '',
      '*Accountant*',
      'Salary: 20,000 - 25,000',
      'Location: Bhopal',
      'Experience: Min 2 years',
      'Must know Tally and GST'
    );
    expect(roles).toHaveLength(2);
    expect(roles[0]).toMatchObject({ places: ['Indore'], freshers: true });
    expect(roles[1]).toMatchObject({ places: ['Bhopal'], experienceMin: 2, freshers: false });
    expect(intro).toBe('Must know Tally and GST');
  });

  it('with the same name in two cities stay two roles', () => {
    const { roles } = read(
      'Openings:',
      '1) Sales Executive - Indore - 15k',
      '2) Sales Executive - Bhopal - 18k',
      '3) Store Manager - Indore, Ujjain - 30k'
    );
    expect(roles.map((r) => [r.title, r.places, r.payMin])).toEqual([
      ['Sales Executive', ['Indore'], 15000],
      ['Sales Executive', ['Bhopal'], 18000],
      ['Store Manager', ['Indore', 'Ujjain'], 30000],
    ]);
  });

  it('don’t each get a total that was said once', () => {
    const { roles, intro } = read('Positions: Welder, Fitter', 'Total vacancies: 40');
    expect(roles.map((r) => r.openings)).toEqual([null, null]);
    expect(intro).toContain('40');
  });

  it('past the most a post can have stay as text', () => {
    const lines = Array.from({ length: 23 }, (_, i) => `${i + 1}. Grade ${i + 1} Operator`);
    const { roles, intro } = read(...lines);
    expect(roles).toHaveLength(20);
    expect(intro).toContain('Grade 23 Operator');
  });
});

describe('walk-ins', () => {
  it('reads the role a walk-in is for', () => {
    for (const line of [
      'Walk-in interview: Customer Support Executive',
      'Walk in Interview for Customer Support Executive',
      'Mega walk-in drive - Customer Support Executive',
    ]) {
      const { roles, requirement, intro } = read(line, 'Location: Pune', 'Interview date: 5 Dec');
      expect(roles.map((role) => role.title)).toEqual(['Customer Support Executive']);
      expect(requirement.walkIn).toMatchObject({ on: true, from: '2026-12-05' });
      expect(intro).toBe('');
    }
  });

  it('still reads when a walk-in is', () => {
    const { roles, requirement } = read('Position: Driver', 'Walk-in: 5 Dec, 10 am to 4 pm');
    expect(roles).toHaveLength(1);
    expect(requirement.walkIn).toMatchObject({ on: true, from: '2026-12-05', timeFrom: '10:00' });
  });

  it('have their dates, times, whole venue and documents', () => {
    const { content, requirement, roles, intro } = read(
      'WALK-IN INTERVIEW',
      '',
      'Shree Ganesh Industries Pvt. Ltd. is hiring Machine Operators',
      'Salary: Rs. 14,000/- to 18,000/- per month + PF + ESIC',
      'Vacancies: 50',
      '',
      'Interview Date: 3rd to 5th December',
      'Time: 10:00 am to 4:00 pm',
      'Venue: Plot 24, Sector 3,',
      'Pithampur Industrial Area, Dhar (MP)',
      '',
      'Documents required:',
      '- Resume',
      '- 2 photos',
      '',
      'Contact: Mr. Ravi Sharma - 9876543210 / 9123456780'
    );
    expect(requirement.companyName).toBe('Shree Ganesh Industries Pvt. Ltd');
    expect(requirement.walkIn).toMatchObject({
      on: true,
      from: '2026-12-03',
      to: '2026-12-05',
      timeFrom: '10:00',
      timeTo: '16:00',
      venue: 'Plot 24, Sector 3,\nPithampur Industrial Area, Dhar (MP)',
      documents: 'Resume\n2 photos',
    });
    expect(roles[0]).toMatchObject({ openings: 50, payMin: 14000, incentives: 'PF + ESIC' });
    expect(content.contacts.map((c) => [c.name, c.phone])).toEqual([
      ['Ravi Sharma', '+919876543210'],
      ['Ravi Sharma', '+919123456780'],
    ]);
    expect(content.labels).toContain('Walk-in');
    expect(intro).toBe('');
  });

  it('keep the days when they have no date', () => {
    const { requirement, intro } = read(
      'Position: Cashier',
      'Walk-in from Monday to Friday',
      'Venue: 12 MG Road, Indore'
    );
    expect(requirement.walkIn).toMatchObject({ on: true, from: null });
    expect(intro).toContain('Monday to Friday');
  });

  it('aren’t set when the message says there are none', () => {
    const { requirement, content } = read('Position: Cashier', 'No walk-ins please');
    expect(requirement.walkIn.on).toBe(false);
    expect(content.labels).not.toContain('Walk-in');
  });
});

describe('the rest of a message', () => {
  it('puts points under their headings, and links where they belong', () => {
    const { requirement, roles, intro } = read(
      'Opening for Business Development Executive at TechNova Solutions',
      'Work Mode: Hybrid',
      '',
      '*Roles & Responsibilities:*',
      '• Generate leads',
      '',
      '• Prepare reports',
      '',
      '*Skills Required:*',
      'Communication, MS Excel',
      'Last date to apply: 15 December 2026',
      'Apply here: https://forms.gle/AbCdEf123_',
      '#PuneJobs'
    );
    expect(requirement).toMatchObject({
      companyName: 'TechNova Solutions',
      applyBy: '2026-12-15',
      applyUrl: 'https://forms.gle/AbCdEf123_',
    });
    expect(roles[0]).toMatchObject({
      title: 'Business Development Executive',
      workMode: 'HYBRID',
      skills: ['Communication', 'MS Excel'],
      responsibilities: '<ul><li><p>Generate leads</p></li><li><p>Prepare reports</p></li></ul>',
    });
    expect(intro).toBe('#PuneJobs');
  });

  it('keeps all of a message written as one line', () => {
    const line =
      'Urgently looking for Electricians for our plant at Dewas. ITI must. Salary 18000 in hand. Send resume at plant@abc.co.in';
    const { content, roles, intro } = read(line);
    expect(roles[0]).toMatchObject({ title: 'Electricians', payMin: 18000 });
    expect(content.contacts[0].email).toBe('plant@abc.co.in');
    expect(intro).toContain('for our plant at Dewas. ITI must. Salary 18000 in hand.');
  });

  it('never names a hidden client, or leaves out who the message says it is', () => {
    const { requirement, intro } = read('Our client is hiring Nurses for a leading hospital');
    expect(requirement).toMatchObject({ companyName: '', companyHidden: true });
    expect(intro).toContain('for a leading hospital');
    expect(read('We are hiring Nurses').requirement.companyHidden).toBe(false);
  });

  it('takes names only from words that can be names', () => {
    const name = (line: string) => read('Position: Nurse', line).content.contacts[0]?.name;
    expect(name('Call Between 10 AM To 6 PM 98765 43210')).toBe('');
    expect(name('Interested Candidates Whatsapp Resume 98765 43210')).toBe('');
    expect(name('Contact Anita Rao: 98765 43210')).toBe('Anita Rao');
  });

  it('keeps a group’s invitation as text, since it isn’t how to apply', () => {
    const { requirement, intro } = read(
      'Position: Nurse',
      'Join for daily jobs: https://chat.whatsapp.com/AbCdEf'
    );
    expect(requirement.applyUrl).toBe('');
    expect(intro).toContain('chat.whatsapp.com/AbCdEf');
  });

  it('is empty when there’s nothing to read', () => {
    const { content, roles } = read('***', '', '-----');
    expect(roles).toEqual([]);
    expect(content.body).toBe('');
  });

  // Each of these once took seconds or minutes
  it.each([
    ['one huge word', 'a.'.repeat(9_000)],
    ['the same word again and again', 'urgent '.repeat(2_700)],
    ['formatting around every letter', '*a*'.repeat(6_000)],
    ['thousands of lines', '1. Operator\n'.repeat(1_500)],
  ])('reads %s quickly, and still reads the rest', (_name, text) => {
    const started = Date.now();
    const { roles } = read('Position: Nurse', 'Salary: 20k', '', text);
    expect(Date.now() - started).toBeLessThan(3_000);
    expect(roles[0]).toMatchObject({ title: 'Nurse', payMin: 20000 });
  });
});

describe('a role in a sentence', () => {
  it('leaves out that they’re needed', () => {
    for (const line of ['Driver needed in Pune', 'Driver urgently required in Pune']) {
      expect(read(line, 'Salary: 15000').roles[0]).toMatchObject({
        title: 'Driver',
        places: ['Pune'],
      });
    }
  });
});

describe('one piece at a time', () => {
  it('a monthly amount isn’t in millions', () => {
    expect(readPay('12000 Monthly').part).toMatchObject({ payMin: 12000, payPeriod: 'MONTH' });
  });

  it('pay, with its period and extras', () => {
    expect(readPay('500 per day').part).toMatchObject({ payMin: 500, payPeriod: 'DAY' });
    expect(readPay('20k to 30k CTC').part).toMatchObject({ payMax: 30000, payPeriod: 'MONTH' });
    expect(readPay('4-6 LPA')).toMatchObject({ part: { payPeriod: 'YEAR' }, whole: true });
    expect(readPay('Upto 30K (Depends on interview)').part).toMatchObject({
      payMax: 30000,
      payNegotiable: true,
    });
    expect(readPay('Good').part).toEqual({});
  });

  it('experience, including months and messages that don’t want freshers', () => {
    expect(readExperience('6 months').part).toMatchObject({ experienceMin: 0.5 });
    expect(readExperience('2+').part).toMatchObject({ experienceMin: 2, experienceMax: null });
    expect(readExperience('1 year in a CA firm')).toMatchObject({
      part: { experienceMin: 1 },
      whole: false,
    });
    expect(readExperience('Upto 2 years').part).toEqual({ experienceMax: 2 });
    expect(readExperience('Fresher/Experienced').part).toEqual({ freshers: true });
    expect(readExperience('1-2 years, no freshers').part.freshers).toBeUndefined();
  });

  it('education: the lowest level that can apply', () => {
    expect(readEducation('12th / Graduate').part.education).toBe('TWELFTH');
    expect(readEducation('Post Graduate').part.education).toBe('MASTERS');
    expect(readEducation('10+2').part.education).toBe('TWELFTH');
  });

  it('openings, but not from other numbers', () => {
    expect(readOpenings('10th pass', 'bare')).toBeNull();
    expect(readOpenings('25+ Nos')).toBe(25);
    expect(readOpenings('approx 10 (5 men)', 'label')).toBe(10);
  });

  it('places, keeping an area with its city', () => {
    const places = (text: string) => readPlaceList(text).part.places;
    expect(places('Indore, Bhopal & Ujjain')).toEqual(['Indore', 'Bhopal', 'Ujjain']);
    expect(places('Vijay Nagar, Indore')).toEqual(['Vijay Nagar, Indore']);
    expect(readPlaceList('Work from home').part.workMode).toBe('REMOTE');
  });

  it('what reads as a role’s name', () => {
    for (const role of ['Delivery Boys', 'Back Office', 'CNC Operator', 'Nurses']) {
      expect(looksLikeRole(role)).toBe(true);
    }
    for (const other of ['Good communication', 'Coordinate with the manager', 'Own bike']) {
      expect(looksLikeRole(other)).toBe(false);
    }
  });
});

describe('a message’s text', () => {
  // The same examples as the editor's paste, so the two stay in step
  // (frontend/src/lib/__tests__/rich-text-extensions.test.ts)
  it.each([
    ['*Bold* and _italic_ and ~gone~', '<strong>Bold</strong> and <em>italic</em> and <s>gone</s>'],
    ['*Urgent* hiring', '<strong>Urgent</strong> hiring'],
    ['_Noida_ only', '<em>Noida</em> only'],
    ['~Closed~ Open', '<s>Closed</s> Open'],
    ['`REF-1` and ```REF-2```', '<code>REF-1</code> and <code>REF-2</code>'],
    ['*_Both_* here', '<strong><em>Both</em></strong> here'],
    ['📍*Location:* Noida', '📍<strong>Location:</strong> Noida'],
    ['*पद:* सेल्स', '<strong>पद:</strong> सेल्स'],
    ['*A* and *B*', '<strong>A</strong> and <strong>B</strong>'],
    ['(*Immediate*), *now*!', '(<strong>Immediate</strong>), <strong>now</strong>!'],
  ])('“%s” keeps its formatting', (text, html) => {
    expect(chatHtml(text)).toBe(`<p>${html}</p>`);
  });

  it.each([
    '2 * 3 * 4',
    '2 * 3 * 4 and a_b_c',
    'snake_case_name',
    '* not bold*',
    '*not bold *',
    '*half',
    '#work_from_home_jobs',
    'https://abc.in/a_b_c/_next_/x*y',
    'ravi_kumar_hr@abc.in',
    '5*4*3',
  ])('“%s” stays as it is', (text) => {
    expect(chatHtml(text)).toBe(`<p>${text}</p>`);
  });

  it('keeps its lines, lists and quotes together', () => {
    const message = [
      '*Hiring: Sales Executive*',
      '📍 Noida',
      '',
      '- Field sales',
      '- *Two-wheeler* needed',
      '',
      '1. Call us',
      '2) Come for an interview',
      '> Never pay money to get a job',
      'Thanks',
    ].join('\r\n');
    expect(chatHtml(message)).toBe(
      '<p><strong>Hiring: Sales Executive</strong><br>📍 Noida</p>' +
        '<ul><li><p>Field sales</p></li><li><p><strong>Two-wheeler</strong> needed</p></li></ul>' +
        '<ol><li><p>Call us</p></li><li><p>Come for an interview</p></li></ol>' +
        '<blockquote><p>Never pay money to get a job</p></blockquote>' +
        '<p>Thanks</p>'
    );
    expect(chatHtml('• One\n• Two')).toBe('<ul><li><p>One</p></li><li><p>Two</p></li></ul>');
    expect(chatHtml('  ')).toBe('');
    expect(pointsHtml(['Only one'])).toBe('<p>Only one</p>');
  });

  it('is only ever text: nothing typed becomes HTML', () => {
    expect(chatHtml('<b>Not HTML</b>')).toBe('<p>&lt;b&gt;Not HTML&lt;/b&gt;</p>');
    expect(chatHtml('*<img src=x onerror=alert(1)>*\n<b>hi</b> & bye')).toBe(
      '<p><strong>&lt;img src=x onerror=alert(1)&gt;</strong><br>&lt;b&gt;hi&lt;/b&gt; &amp; bye</p>'
    );
  });

  it('loses who sent it, and letters nobody can read aloud', () => {
    expect(tidyMessage('[10:15 AM, 12/1/2026] Priya HR: 𝗨𝗿𝗴𝗲𝗻𝘁 🅷iring')).toBe('Urgent Hiring');
  });
});
