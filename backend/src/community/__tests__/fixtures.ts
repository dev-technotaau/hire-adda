/* eslint-disable @typescript-eslint/no-explicit-any */
import type { CommunityKey, Actor } from '../access';
import { contentSchema, type CommunityContent } from '../content';

/** Posts and staff for the community feed's tests. */

type Part = Record<string, any>;

/** An id for tests, the same each time */
export const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const social = (over: Part = {}): CommunityContent =>
  contentSchema.parse({
    type: 'SOCIAL',
    body: '<p>Interviews this week at our Noida office. Please bring your resume.</p>',
    ...over,
  });

export const role = (over: Part = {}): Part => ({
  title: 'Sales Executive',
  openings: 5,
  places: ['Noida'],
  payMin: 300000,
  payMax: 500000,
  payPeriod: 'YEAR',
  experienceMin: 1,
  experienceMax: 3,
  ...over,
});

export const requirement = (over: Part = {}, part: Part = {}): CommunityContent =>
  contentSchema.parse({
    type: 'REQUIREMENT',
    contactConsent: true,
    contacts: [{ name: 'Ravi Kumar', title: 'HR', phone: '98765 43210' }],
    requirement: { companyName: 'ABC Foods', roles: [role()], ...part },
    ...over,
  });

/** Someone who may do everything, or only the keys given. */
export const staff = (
  id = uuid(1),
  keys: CommunityKey[] | null = null,
  roleName = keys === null ? 'SUPER_ADMIN' : 'ADMIN'
): Actor => ({
  id,
  role: roleName,
  can: (key) => keys === null || keys.includes(key),
});
