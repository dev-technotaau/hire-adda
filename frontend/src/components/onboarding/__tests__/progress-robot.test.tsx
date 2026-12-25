/** The robot on the onboarding's progress bar: on its way, turning back, and calling out at the end */
import { act, render } from '@testing-library/react';
import ProgressRobot from '../ProgressRobot';

jest.mock(
  'next/dynamic',
  () => () =>
    function Robot(props: { act: string; turned: boolean; winter: boolean }) {
      return <i data-testid="robot" data-act={props.act} data-turned={props.turned} />;
    },
);

const robot = () => document.querySelector('[data-testid="robot"]') as HTMLElement;
const does = () => robot().dataset.act;
const pass = (ms: number) => act(() => void jest.advanceTimersByTime(ms));
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('stands at the step someone comes back to', () => {
  render(<ProgressRobot progress={43} />);
  expect(does()).toBe('rest');
  expect(robot().parentElement!.style.transform).toContain('43%');
});

it('hurries to the next step and stops there', () => {
  const { rerender } = render(<ProgressRobot progress={0} />);
  rerender(<ProgressRobot progress={17} />);
  expect(does()).toBe('hurry');
  expect(robot().dataset.turned).toBe('false');
  pass(1_500);
  expect(does()).toBe('rest');
});

it('turns round to go back, and faces forward again', () => {
  const { rerender } = render(<ProgressRobot progress={50} />);
  rerender(<ProgressRobot progress={33} />);
  expect(robot().dataset.turned).toBe('true');
  pass(1_500);
  expect(robot().dataset.turned).toBe('false');
});

it('calls out when it reaches the end', () => {
  const { rerender } = render(<ProgressRobot progress={83} />);
  rerender(<ProgressRobot progress={100} />);
  pass(1_500);
  expect(does()).toBe('announce');
  pass(2_100);
  expect(does()).toBe('rest');
});

it('keeps up with someone quicker than it', () => {
  const { rerender } = render(<ProgressRobot progress={0} />);
  rerender(<ProgressRobot progress={100} />);
  pass(300);
  rerender(<ProgressRobot progress={83} />);
  pass(1_500);
  // It never got to the end, so it has nothing to call out
  expect(does()).toBe('rest');
});

it('is a picture only: the words above the bar say the same', () => {
  const { container } = render(<ProgressRobot progress={10} />);
  expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
});
