/**
 * How wide a tooltip's wrapper is (ui/Tooltip, 5 Dec 2026). The wrapper is a
 * block flex column: in a block or column parent it spans the row and
 * stretches its trigger, so the empty space beside a "Back to Login" link
 * showed the tooltip and took the click. A trigger styled to be as wide as its
 * content now sizes the wrapper to itself; anything else is laid out as before.
 */
import { render } from '@testing-library/react';
import Tooltip, { triggerSizesItself } from '../Tooltip';

const wrapperOf = (container: HTMLElement) => container.querySelector('[data-tooltip]');

describe('a tooltip’s wrapper', () => {
  it('is as wide as a trigger styled to be as wide as its content', () => {
    const { container } = render(
      <div>
        <Tooltip content="Go back to login">
          <a href="/auth/login/candidate" className="mb-6 inline-flex items-center gap-1 text-sm">
            Back to Login
          </a>
        </Tooltip>
      </div>,
    );
    expect(wrapperOf(container)).toHaveClass('w-fit');
  });

  it('keeps the layout of a trigger with a width of its own, or none', () => {
    for (const className of [
      'inline-flex w-full items-center',
      'inline-flex sm:w-48',
      'inline-flex flex-1',
      'flex items-center gap-2',
      'block px-3',
    ]) {
      const { container, unmount } = render(
        <Tooltip content="Tip">
          <button className={className}>Go</button>
        </Tooltip>,
      );
      expect(wrapperOf(container)).not.toHaveClass('w-fit');
      unmount();
    }
  });

  it('takes the caller’s own width over its own', () => {
    const { container } = render(
      <Tooltip content="Change logo" className="w-full">
        <button className="inline-flex items-center gap-1.5 rounded-lg border px-3">Change</button>
      </Tooltip>,
    );
    expect(wrapperOf(container)).toHaveClass('w-full');
    expect(wrapperOf(container)).not.toHaveClass('w-fit');
  });

  it('reads only an element with its classes as a string', () => {
    expect(triggerSizesItself('text')).toBe(false);
    expect(triggerSizesItself(<span>no classes</span>)).toBe(false);
    expect(triggerSizesItself(<a className="inline-block">a</a>)).toBe(true);
    expect(triggerSizesItself(<a className="inline-block w-fit">a</a>)).toBe(true);
    expect(triggerSizesItself(<a className="inline-blockish">a</a>)).toBe(false);
  });
});
