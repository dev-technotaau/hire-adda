/** The small copy button beside a value (first used for the user ID in the super admin's user header). */
import { act, fireEvent, render, screen } from '@testing-library/react';

const mockError = jest.fn();
jest.mock('@/components/ui/Toast', () => ({ showToast: { error: (m: string) => mockError(m) } }));

import CopyIconButton from '../CopyIconButton';

const ID = '0b8f6a0e-6c1f-4b6e-9d55-0d6f2f1f7a10';
const writeText = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(navigator, { clipboard: { writeText } });
});

it('copies the whole value, and says so for a moment', async () => {
  jest.useFakeTimers();
  writeText.mockResolvedValue(undefined);
  render(<CopyIconButton value={ID} label="Copy user ID" />);
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Copy user ID' })));

  expect(writeText).toHaveBeenCalledWith(ID);
  expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
  act(() => jest.advanceTimersByTime(1500));
  expect(screen.getByRole('button', { name: 'Copy user ID' })).toBeInTheDocument();
  jest.useRealTimers();
});

it('never claims a copy the browser refused', async () => {
  writeText.mockRejectedValue(new Error('denied'));
  render(<CopyIconButton value={ID} label="Copy user ID" />);
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Copy user ID' })));

  expect(mockError).toHaveBeenCalledWith(expect.stringContaining('select the text'));
  expect(screen.queryByRole('button', { name: 'Copied' })).not.toBeInTheDocument();
});
