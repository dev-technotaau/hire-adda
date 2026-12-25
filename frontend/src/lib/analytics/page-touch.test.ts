/**
 * Whether anyone was there (24 Dec 2026): the first touch of a page is told at
 * once, a robot's page never tells one.
 */
import { queuePageView } from './first-party';
import { pageShown } from './page-tracker';

jest.mock('./first-party', () => ({
  firstPartyAllowed: () => true,
  flushFirstParty: jest.fn(),
  queuePageClick: jest.fn(),
  queuePageView: jest.fn(),
  sendFirstParty: jest.fn(),
}));

const sent = () => jest.mocked(queuePageView).mock.calls.map(([beacon]) => beacon);

it('says once that someone moved the mouse, and that nobody did', () => {
  // The browser's own events can't be made in a test: the listener is called as it calls it
  const listen = jest.spyOn(window, 'addEventListener');
  pageShown('/jobs');
  const move = listen.mock.calls.find(([name]) => name === 'mousemove')![1] as (e: object) => void;
  expect(sent()).toHaveLength(1);
  expect(sent()[0].acted).toBeUndefined();

  // A script's own event proves nothing
  move({ isTrusted: false });
  expect(sent()).toHaveLength(1);
  move({ isTrusted: true });
  move({ isTrusted: true });
  expect(sent()).toHaveLength(2);
  expect(sent()[1]).toMatchObject({ id: sent()[0].id, t: 'start', path: '/jobs', acted: true });

  pageShown('/companies');
  expect(sent()[2]).toMatchObject({ t: 'leave', path: '/jobs', acted: true });
  window.dispatchEvent(new Event('pagehide'));
  expect(sent().at(-1)).toMatchObject({ t: 'leave', path: '/companies', acted: false });
});
