/**
 * The crawler's limits in Settings (PLAN.md §6). Production still holds the
 * numbers the server was suspended with (60,000 websites and 24,000 names a
 * day, 19 Nov 2026): they are over today's ceilings, so the pilot's apply.
 */
jest.mock('../../../config/prisma', () => ({ prisma: {} }));

import { settingsPatchSchema } from '../../admin/settings';
import {
  DEFAULT_GLOBAL_SETTINGS,
  globalSettingsSchema,
  parseGlobalSettings,
} from '../global-settings';

const PILOT = {
  newWebsitesPerDay: 300,
  missingPagesPerDay: 3_000,
  noticesPerDay: 20,
  discoveryWebsitesPerDay: 50,
  discoveryNameProbesPerDay: 0,
};

it('starts at the pilot’s', () => {
  expect(DEFAULT_GLOBAL_SETTINGS).toMatchObject(PILOT);
  expect(globalSettingsSchema.safeParse(DEFAULT_GLOBAL_SETTINGS).success).toBe(true);
});

it('takes the pilot’s in place of November’s, and keeps every other stored value', () => {
  const settings = parseGlobalSettings({
    state: 'STOPPED',
    livenessBudgetPerDay: 50_000,
    publishSharePct: 100,
    discoveryWebsitesPerDay: 60_000,
    discoveryNameProbesPerDay: 24_000,
  });
  expect(settings).toMatchObject({
    ...PILOT,
    state: 'STOPPED',
    livenessBudgetPerDay: 50_000,
    publishSharePct: 100,
  });
});

it.each([
  ['newWebsitesPerDay', 1_000],
  ['missingPagesPerDay', 10_000],
  ['noticesPerDay', 200],
  ['discoveryWebsitesPerDay', 1_000],
  ['discoveryNameProbesPerDay', 1_000],
])('%s can be set to %i at most, and to 0', (key, most) => {
  for (const ok of [0, most]) {
    expect(settingsPatchSchema.safeParse({ [key]: ok }).success).toBe(true);
  }
  for (const refused of [most + 1, -1, 2.5]) {
    expect(settingsPatchSchema.safeParse({ [key]: refused }).success).toBe(false);
  }
});
