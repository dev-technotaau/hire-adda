/**
 * A Workday job's identity (pipeline/dedupe-keys.ts atsJobIdentity) is its
 * tenant and requisition, at either of Workday's addresses: a site moved from
 * {tenant}.wdN.myworkdayjobs.com to {tenant}.myworkdayjobs.com keeps each of
 * its jobs one job (13 Nov 2026, NXP).
 */
import { atsJobIdentity } from '../dedupe-keys';

describe('atsJobIdentity for a Workday job', () => {
  const path = 'careers/job/Noida/Analog-Validation-Engr_R-10067167';
  const identity = 'WORKDAY|nxp|r-10067167';

  it('reads the data centre address', () => {
    expect(atsJobIdentity(`https://nxp.wd3.myworkdayjobs.com/${path}`)).toBe(identity);
  });

  it('gives a moved site the same identity, with or without a locale', () => {
    expect(atsJobIdentity(`https://nxp.myworkdayjobs.com/${path}`)).toBe(identity);
    expect(atsJobIdentity(`https://nxp.myworkdayjobs.com/en-US/${path}`)).toBe(identity);
  });

  it('names nothing on an address that is no Workday site', () => {
    expect(atsJobIdentity('https://myworkdayjobs.com/careers/job/Noida/x_R-1')).toBeNull();
    expect(atsJobIdentity('https://nxp.example.com/careers/job/Noida/x_R-1')).toBeNull();
  });
});
