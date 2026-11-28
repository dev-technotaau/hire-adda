/** Standing among applicants at their stage (STAGE-FEATURES FP3, EP3). */
import { peerStandingText } from '../match-links';

describe('peerStandingText', () => {
  it('says the band among peers, never a count', () => {
    expect(peerStandingText({ label: 'freshers', band: 'TOP_25', tooFew: false })).toBe(
      'Top 25% of freshers who applied',
    );
    expect(
      peerStandingText({ label: 'applicants with 3–6 years', band: 'TOP_50', tooFew: false }),
    ).toBe('Top half of applicants with 3–6 years who applied');
  });

  it('says nothing with too few peers', () => {
    expect(peerStandingText({ label: 'freshers', band: null, tooFew: true })).toBeNull();
  });
});
