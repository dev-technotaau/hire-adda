/**
 * A link in a long list loads its page ahead only when someone is about to
 * use it, not as it scrolls into view (components/common/IntentLink.tsx).
 */
import { fireEvent, render, screen } from '@testing-library/react';
import IntentLink from '../IntentLink';

const mockPrefetch = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ prefetch: mockPrefetch }) }));

beforeEach(() => mockPrefetch.mockReset());

const link = () => screen.getByRole('link', { name: 'Jobs in Pune' });

it('is a plain link to its page, loaded nothing ahead while it only shows', () => {
  render(
    <IntentLink href="/jobs/in/pune" className="chip">
      Jobs in Pune
    </IntentLink>,
  );
  expect(link()).toHaveAttribute('href', '/jobs/in/pune');
  expect(link()).toHaveClass('chip');
  expect(mockPrefetch).not.toHaveBeenCalled();
});

it('loads the page ahead when the pointer reaches it, it gets focus, or a touch starts', () => {
  const onMouseEnter = jest.fn();
  render(
    <IntentLink href="/jobs/in/pune" onMouseEnter={onMouseEnter}>
      Jobs in Pune
    </IntentLink>,
  );
  fireEvent.mouseEnter(link());
  fireEvent.focus(link());
  fireEvent.touchStart(link());
  expect(mockPrefetch).toHaveBeenCalledTimes(3);
  expect(mockPrefetch).toHaveBeenCalledWith('/jobs/in/pune');
  // Its own handlers still run
  expect(onMouseEnter).toHaveBeenCalledTimes(1);
});

it('still works when loading ahead fails', () => {
  mockPrefetch.mockImplementation(() => {
    throw new Error('Router not ready');
  });
  render(<IntentLink href="/jobs/in/pune">Jobs in Pune</IntentLink>);
  expect(() => fireEvent.mouseEnter(link())).not.toThrow();
  expect(link()).toHaveAttribute('href', '/jobs/in/pune');
});
