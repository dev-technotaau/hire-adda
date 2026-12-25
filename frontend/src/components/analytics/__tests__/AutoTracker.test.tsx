/**
 * What the form reports are told: the field names (30 Nov 2026: a field that
 * gets an id of its own, hooks/use-field-id.ts, is still reported by its
 * label's words, so reports from before and after match), and when a form
 * counts as started and as left (24 Dec 2026).
 */
import { fireEvent, render, screen } from '@/test/utils';
import AutoTracker from '../AutoTracker';
import Input from '@/components/ui/Input';
import { analytics } from '@/lib/analytics/track';
import { clearFormStates } from '@/lib/analytics/form-state';

jest.mock('@/lib/analytics/track', () => ({ analytics: { track: jest.fn() } }));
jest.mock('@/lib/analytics/first-party', () => ({ flushFirstParty: jest.fn() }));

const track = jest.mocked(analytics.track);
const events = () =>
  track.mock.calls.map(([event]) => event as { name: string; props?: Record<string, unknown> });
const starts = () => events().filter((event) => event.name === 'form_start');
const leave = () => window.dispatchEvent(new Event('pagehide'));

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
  fireEvent.change(screen.getByLabelText(label), { target: { value: 'a' } });
  expect(starts()).toEqual([{ name: 'form_start', props: { how: 'typed', firstField: reported } }]);
});

const signUp = (
  <>
    <AutoTracker />
    <div data-track-form="register_candidate">
      <Input name="firstName" label="First Name" />
      <button type="button" data-field="gender">
        Choose
      </button>
      <button type="button" aria-pressed="false">
        Fresher
      </button>
      <button type="button">Continue with Google</button>
    </div>
  </>
);

it('doesn’t start a form for a page that puts the cursor in its first box', () => {
  render(signUp);
  fireEvent.focusIn(screen.getByLabelText('First Name'));
  fireEvent.click(screen.getByText('Continue with Google'));
  leave();
  expect(events()).toEqual([]);
});

it('starts it once, and says which field they were in when they left', () => {
  render(signUp);
  fireEvent.change(screen.getByLabelText('First Name'), { target: { value: 'A' } });
  fireEvent.click(screen.getByText('Choose'));
  leave();
  expect(starts()).toHaveLength(1);
  expect(events()[1]).toMatchObject({ name: 'form_abandon', props: { lastField: 'gender' } });
});

it('takes picking something as a start too', () => {
  render(signUp);
  fireEvent.click(screen.getByText('Fresher'));
  expect(starts()).toEqual([{ name: 'form_start', props: { how: 'picked' } }]);
});
