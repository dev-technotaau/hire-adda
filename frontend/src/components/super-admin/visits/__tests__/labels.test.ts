import { clickFact, outcomeLabel, thingLabel, viaLabel, windowLabel } from '../labels';

describe('clickFact', () => {
  it('names an ad by its platform', () => {
    expect(clickFact('gclid', true)).toEqual(['Ad click', 'Google Ads']);
    expect(clickFact('fbclid', true)).toEqual(['Ad click', 'Meta (Facebook, Instagram)']);
  });

  it('never calls an ordinary Facebook link an ad', () => {
    expect(clickFact('fbclid', false)).toEqual(['Link clicked on', 'Facebook or Instagram']);
  });
});

it('says how a visit ended in words', () => {
  expect(outcomeLabel('left')).toBe('Left without a second page');
  expect(outcomeLabel('left:job_search')).toBe('Left from: Job search');
  expect(outcomeLabel('converted:Sign-up')).toBe('Converted: Sign-up');
});

it('names a link by its words, else its mark’s, and where it sat', () => {
  expect(viaLabel({ cta: 'hero_signup', label: 'Sign up', place: 'nav' })).toBe('Sign up · menu');
  expect(viaLabel({ cta: 'hero_signup', label: null, place: 'pricing_table' })).toBe(
    'Hero signup · pricing table',
  );
  expect(viaLabel({ cta: null, label: null })).toBe('A link or button');
});

it('names a window nobody listed by its code’s words', () => {
  expect(windowLabel('resume-checkup')).toBe('Resume check-up');
  expect(windowLabel('salary_calculator')).toBe('Salary calculator');
});

it.each([
  ['a[href=/]', 'A link to /'],
  ['button#apply-now', 'A button (apply now)'],
  ['a[cta=hero_signup][href=/auth/register]', 'A link to /auth/register (hero signup)'],
  ['input[type=checkbox]', 'A tick box'],
  ['div[role=button]', 'A button'],
  ['div', 'A blank area'],
  ['svg', 'An icon or drawing'],
  ['text', 'Words in a chart'],
  ['h2', 'Some text'],
  [null, 'Something'],
])('says what %s is', (element, words) => {
  expect(thingLabel(element)).toBe(words);
});
