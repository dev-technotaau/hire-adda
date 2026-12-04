/**
 * The form reports' field names (30 Nov 2026): a field that gets an id of its
 * own (hooks/use-field-id.ts) is still reported by its label's words, as when
 * they were its id, so reports from before and after match.
 */
import { fireEvent, render, screen } from '@/test/utils';
import AutoTracker from '../AutoTracker';
import Input from '@/components/ui/Input';
import { analytics } from '@/lib/analytics/track';
import { clearFormStates } from '@/lib/analytics/form-state';

jest.mock('@/lib/analytics/track', () => ({ analytics: { track: jest.fn() } }));
jest.mock('@/lib/analytics/first-party', () => ({ flushFirstParty: jest.fn() }));

const track = jest.mocked(analytics.track);

/** The field each form was started with, as reported */
const startedWith = () =>
  track.mock.calls
    .map(([event]) => event as { name: string; props?: { firstField?: string } })
    .filter((event) => event.name === 'form_start')
    .map((event) => event.props?.firstField);

beforeEach(() => {
  track.mockClear();
  clearFormStates();
});

it.each([
  ['its label’s words', <Input key="f" label="First Name" />, 'First Name', 'first-name'],
  ['its name, when it has one', <Input key="f" name="email" label="Email" />, 'Email', 'email'],
  ['the page’s id for it', <Input key="f" id="headline" label="Title" />, 'Title', 'headline'],
])('reports a field by %s', (_how, field, label, reported) => {
  render(
    <>
      <AutoTracker />
      <form>{field}</form>
    </>,
  );
  fireEvent.focusIn(screen.getByLabelText(label));
  expect(startedWith()).toEqual([reported]);
});
