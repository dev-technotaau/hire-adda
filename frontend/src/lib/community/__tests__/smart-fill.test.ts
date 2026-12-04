/**
 * Putting what smart fill found in the form (docs/community-feed/PLAN.md
 * 6.4): it fills in what's empty, replaces nothing, loses nothing, and marks
 * what it filled in until that's changed.
 */
import type { PostContent, RequirementContent, RoleContent } from '@/types/community-admin';
import { blankContact, blankContent, blankRequirement, blankRole } from '../post-content';
import { applySmartFill, stillFilled, usefulDetails } from '../smart-fill';

const limits = { roles: 20, contacts: 5, labels: 5 };

const role = (over: Partial<RoleContent>): RoleContent => ({ ...blankRole(), ...over });
const post = (
  requirement: Partial<RequirementContent> = {},
  over: Partial<PostContent> = {},
): PostContent => ({
  ...blankContent('REQUIREMENT'),
  requirement: { ...blankRequirement(), ...requirement },
  ...over,
});
const found = post(
  {
    companyName: 'ABC Foods',
    roles: [role({ title: 'Cashier', openings: 5, payMin: 12000, payPeriod: 'MONTH' })],
    applyBy: '2026-12-15',
  },
  {
    body: '<p>Own bike needed</p>',
    labels: ['Urgent'],
    contacts: [{ ...blankContact(), name: 'Priya', phone: '+919876543210' }],
  },
);

it('fills in an empty form, and says which fields it filled in', () => {
  const { paths, of } = applySmartFill(blankContent('REQUIREMENT'), found, limits);
  expect(of.requirement?.companyName).toBe('ABC Foods');
  expect(of.requirement?.roles).toEqual([found.requirement?.roles[0]]);
  expect(of.contacts).toEqual(found.contacts);
  expect(of).toMatchObject({ body: found.body, labels: ['Urgent'] });
  expect([...paths].sort()).toEqual(
    [
      'body',
      'contacts.0.name',
      'contacts.0.phone',
      'labels',
      'requirement.applyBy',
      'requirement.companyName',
      'requirement.roles.0.openings',
      'requirement.roles.0.payMin',
      'requirement.roles.0.payPeriod',
      'requirement.roles.0.title',
    ].sort(),
  );
});

it('never replaces anything already there', () => {
  const mine = post(
    { companyName: 'XYZ Ltd', roles: [role({ title: 'Cashier', payMin: 15000 })] },
    { body: '<p>My words</p>' },
  );
  const { paths, of } = applySmartFill(mine, found, limits);
  expect(of.requirement?.companyName).toBe('XYZ Ltd');
  expect(of.requirement?.roles).toHaveLength(1);
  expect(of.requirement?.roles[0]).toMatchObject({ payMin: 15000, openings: 5 });
  expect(of.body).toBe('<p>My words</p><p>Own bike needed</p>');
  expect(paths).not.toContain('requirement.companyName');
  expect(paths).not.toContain('requirement.roles.0.payMin');
});

it('adds a role that isn’t there yet, and the same message only once', () => {
  const mine = post({ roles: [role({ title: 'Nurse' }), role({ title: 'Guard' })] });
  const once = applySmartFill(mine, found, limits).of;
  expect(once.requirement?.roles.map((r) => r.title)).toEqual(['Nurse', 'Guard', 'Cashier']);
  expect(applySmartFill(once, found, limits)).toEqual({ paths: [], of: once });
});

it('knows a contact however its number is written', () => {
  const mine = post({}, { contacts: [{ ...blankContact(), phone: '98765 43210' }] });
  expect(applySmartFill(mine, found, limits).of.contacts).toEqual(mine.contacts);
});

it('keeps a hidden company hidden', () => {
  const hidden = post({ companyHidden: true });
  expect(applySmartFill(hidden, found, limits).of.requirement).toMatchObject({
    companyName: '',
    companyHidden: true,
  });
  const named = post({ companyName: 'XYZ Ltd' });
  expect(applySmartFill(named, hidden, limits).of.requirement).toMatchObject({
    companyName: 'XYZ Ltd',
    companyHidden: false,
  });
});

it('marks each field until it’s changed', () => {
  const fill = applySmartFill(blankContent('REQUIREMENT'), found, limits);
  expect(stillFilled(fill, fill.of).size).toBe(fill.paths.length);
  const changed: PostContent = {
    ...fill.of,
    requirement: { ...(fill.of.requirement as RequirementContent), companyName: 'ABC Foods Ltd' },
  };
  const marked = stillFilled(fill, changed);
  expect(marked.has('requirement.companyName')).toBe(false);
  expect(marked.has('requirement.roles.0.title')).toBe(true);
  expect(stillFilled(null, changed).size).toBe(0);
});

it('counts a detail as added once every role has it, and points to one that doesn’t', () => {
  const content = post({
    roles: [role({ title: 'Nurse', openings: 2 }), role({ title: 'Guard' })],
  });
  const openings = () => usefulDetails(content).find((d) => d.label === 'Openings');
  expect(openings()).toMatchObject({ done: false, path: 'requirement.roles.1.openings' });
  (content.requirement as RequirementContent).roles[1].openings = 3;
  expect(openings()?.done).toBe(true);
});
