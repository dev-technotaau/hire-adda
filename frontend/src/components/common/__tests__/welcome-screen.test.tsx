/** The welcome after onboarding: the robot's part in it, and the line for the launch */
import { act, render, screen } from '@testing-library/react';
import { LaunchProvider } from '@/components/launch/season';
import { phaseAt } from '@/lib/launch';
import { useAuthStore } from '@/store/auth.store';
import WelcomeScreen from '../WelcomeScreen';

jest.mock('canvas-confetti', () => {
  const fire = jest.fn();
  return { __esModule: true, default: Object.assign(fire, { create: () => fire }) };
});
jest.mock(
  'next/dynamic',
  () => () =>
    function Robot(props: { act: string }) {
      return <i data-testid="robot" data-act={props.act} />;
    },
);

const welcome = (time: string, role = 'CANDIDATE') => {
  const now = Date.parse(`${time}+05:30`);
  jest.useFakeTimers({ now });
  localStorage.setItem(`ha_${role.toLowerCase()}_onboarding_u1_skipped`, 'true');
  useAuthStore.setState({
    user: { id: 'u1', email: 'asha@example.com', firstName: 'Asha', lastName: 'Rao', role },
  } as never);
  return render(
    <LaunchProvider phase={phaseAt(now)}>
      <WelcomeScreen />
    </LaunchProvider>,
  );
};
const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

beforeEach(() => localStorage.clear());
afterEach(() => {
  useAuthStore.setState({ user: null } as never);
  jest.useRealTimers();
});

it('greets by name with the crest, and the robot beside it', () => {
  welcome('2027-05-01T10:00:00');
  expect(screen.getByRole('dialog')).toHaveTextContent('Welcome,Asha!');
  expect(screen.getByTestId('robot')).toBeInTheDocument();
  // The crest, for what they came to do
  expect(document.querySelector('#wc-ring')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Continue to dashboard/ })).toBeInTheDocument();
});

it('thanks who joined before the launch', () => {
  welcome('2026-12-27T10:00:00', 'EMPLOYER');
  expect(screen.getByRole('dialog')).toHaveTextContent(
    'You joined before our launch on 1 January 2027. Thank you!',
  );
});

it('wishes a happy New Year in January, and says neither after it', () => {
  const { unmount } = welcome('2027-01-05T10:00:00');
  expect(screen.getByRole('dialog')).toHaveTextContent('Happy New Year 2027!');
  unmount();
  localStorage.clear();
  welcome('2027-02-01T00:00:00');
  expect(screen.getByRole('dialog')).not.toHaveTextContent(/2027/);
});

it('stays two seconds longer while there is that line to read', async () => {
  welcome('2026-12-27T10:00:00');
  await pass(6_500);
  expect(localStorage.getItem('ha_welcomed_CANDIDATE_u1')).toBeNull();
  await pass(2_000);
  expect(localStorage.getItem('ha_welcomed_CANDIDATE_u1')).toBe('1');
});
