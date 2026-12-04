import { blankContent } from '../post-content';
import { hashtagsIn, suggestedHashtags } from '../hashtags';

/**
 * Hashtags in the post editor (docs/community-feed/PLAN.md 6.2). These are
 * the API's examples too (backend/src/community/__tests__/text.test.ts): the
 * editor shows the ones a post will be saved with.
 */

describe('hashtags in a text', () => {
  it('finds them in any script, once each', () => {
    expect(hashtagsIn('#Hiring in #नोएडा and #hiring_now, not a#b or #123')).toEqual([
      'hiring',
      'नोएडा',
      'hiring_now',
    ]);
  });

  it('reads fancy letters, and never takes a phone number', () => {
    // "NoidaJobs" in mathematical bold
    const fancy = [...'NoidaJobs']
      .map((ch) => {
        const start = /[A-Z]/.test(ch) ? 0x1d5d4 - 65 : 0x1d5ee - 97;
        return String.fromCodePoint(start + ch.charCodeAt(0));
      })
      .join('');
    expect(hashtagsIn(`#${fancy} #call9876543210`)).toEqual(['noidajobs']);
  });
});

describe('suggested hashtags', () => {
  it('come from the post’s place and labels', () => {
    const content = {
      ...blankContent('SOCIAL'),
      place: 'Indore, Madhya Pradesh',
      labels: ['Immediate joining'],
    };
    expect(suggestedHashtags(content)).toEqual(['Indore', 'IndoreJobs', 'ImmediateJoining']);
  });
});
