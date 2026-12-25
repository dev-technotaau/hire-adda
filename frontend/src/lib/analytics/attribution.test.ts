/**
 * A visit through the cookie choice (24 Dec 2026): accepting cookies halfway
 * keeps the visit's id, so its pages before and after are one visit.
 */
import Cookies from 'js-cookie';
import { currentVisit, touchVisit } from './attribution';

const mockConsent = { analytics: false, marketing: false };
jest.mock('./consent', () => ({
  hasAnalyticsConsent: () => mockConsent.analytics,
  hasMarketingConsent: () => mockConsent.marketing,
  trackingLevel: () => (mockConsent.analytics ? 'FULL' : 'BASIC'),
}));

it('goes on under the same id once cookies are accepted, and begins again after half an hour', () => {
  const before = touchVisit('/jobs');
  expect(before).toMatchObject({ isNewSession: true, level: 'BASIC' });
  expect(before.vid).toBeUndefined();

  mockConsent.analytics = true;
  const after = touchVisit('/jobs');
  expect(after).toMatchObject({ sid: before.sid, isNewSession: false, level: 'FULL' });
  expect(after.vid).toBeDefined();
  expect(currentVisit().sid).toBe(before.sid);
  expect(touchVisit('/companies')).toMatchObject({ sid: before.sid, isNewSession: false });

  // The visit's cookie lasts 30 minutes from the last page
  Cookies.remove('ha_trk', { path: '/' });
  const later = touchVisit('/jobs');
  expect(later.isNewSession).toBe(true);
  expect(later.sid).not.toBe(before.sid);

  // Withdrawn: nothing kept joins what follows to what came before
  mockConsent.analytics = false;
  const withdrawn = touchVisit('/jobs');
  expect(withdrawn.sid).not.toBe(later.sid);
  expect(Cookies.get('ha_trk')).toBeUndefined();
});
