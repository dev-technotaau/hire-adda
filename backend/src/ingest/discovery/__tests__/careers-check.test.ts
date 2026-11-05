/**
 * An employer's own careers site is checked when none of the ATSs on its
 * website is one a running source reads (discovery/discover.ts, 5 Nov 2026):
 * it used to be checked only when no ATS at all was found.
 */
import { needsCareersSiteCheck } from '../careers-check';

const readable = (ats: string) => ats === 'GREENHOUSE' || ats === 'WORKDAY';

describe('needsCareersSiteCheck', () => {
  it('checks a website with no ATS', () => {
    expect(needsCareersSiteCheck([], readable)).toBe(true);
  });

  it('checks a website whose ATSs no running source reads', () => {
    expect(needsCareersSiteCheck([{ ats: 'ICIMS' }, { ats: 'SUCCESSFACTORS' }], readable)).toBe(
      true
    );
    expect(needsCareersSiteCheck([{ ats: 'DARWINBOX' }], readable)).toBe(true);
  });

  it("doesn't when an ATS a running source reads is there", () => {
    expect(needsCareersSiteCheck([{ ats: 'ICIMS' }, { ats: 'WORKDAY' }], readable)).toBe(false);
  });
});
