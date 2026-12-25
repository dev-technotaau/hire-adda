/** The watermark's settings: what is chosen is what is shown and what is saved */
import { fireEvent, render, screen, waitFor } from '@/test/utils';
import type { WatermarkConfig } from '@/types/resume-watermark';
import WatermarkConfigModal from '../WatermarkConfigModal';

let saved: WatermarkConfig;
const updateConfig = jest.fn(async (body: WatermarkConfig) => ({ status: 'success', data: body }));
jest.mock('@/services/super-admin-resume-watermark.service', () => ({
  resumeWatermarkService: {
    getConfig: async () => ({ status: 'success', data: saved }),
    updateConfig: (body: WatermarkConfig) => updateConfig(body),
  },
}));

const open = async (settings: Partial<WatermarkConfig> = {}) => {
  saved = {
    enabled: true,
    position: 'background',
    opacity: 0.1,
    scale: 0.5,
    rotation: -30,
    ...settings,
  };
  render(<WatermarkConfigModal isOpen onClose={() => {}} />);
  await screen.findByText('Preview');
};
const field = (label: string) => screen.getByLabelText(label);
const pick = (label: string, option: string) => {
  fireEvent.click(field(label));
  const choices = screen.getAllByRole('button', { name: option });
  fireEvent.click(choices[choices.length - 1]);
};
const save = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
  await waitFor(() => expect(updateConfig).toHaveBeenCalled());
  return updateConfig.mock.calls[0][0];
};
const marks = () =>
  [...document.querySelectorAll<HTMLImageElement>('img[src="/icons/watermark.svg"]')].map(
    ({ style }) => ({
      turn: /rotate\((.+)deg\)/.exec(style.transform)?.[1],
      width: style.width,
      left: style.left,
      opacity: style.opacity,
    }),
  );

beforeEach(() => updateConfig.mockClear());

it('saves every choice, and shows it in the preview first', async () => {
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Top left' }));
  pick('Size', 'Small');
  pick('Rotation', '15°');
  pick('Opacity', '40%');
  expect(marks()).toMatchObject([{ turn: '15', width: '20%', opacity: '0.4' }]);
  expect(await save()).toEqual({
    enabled: true,
    position: 'top-left',
    opacity: 0.4,
    scale: 0.2,
    rotation: 15,
  });
});

it('starts each position with its usual angle, in the open', async () => {
  await open();
  fireEvent.click(screen.getByRole('button', { name: /Diagonal/ }));
  expect(field('Rotation')).toHaveTextContent('-45°');
  expect(marks()).toMatchObject([{ turn: '-45' }]);
  fireEvent.click(screen.getByRole('button', { name: 'Bottom right' }));
  expect(field('Rotation')).toHaveTextContent('0°');
});

it('keeps an angle that was chosen, also with Diagonal', async () => {
  await open();
  pick('Rotation', '30°');
  fireEvent.click(screen.getByRole('button', { name: 'Centered' }));
  expect(field('Rotation')).toHaveTextContent('30°');
  fireEvent.click(screen.getByRole('button', { name: /Diagonal/ }));
  pick('Rotation', '15°');
  expect((await save()).rotation).toBe(15);
});

it('shows a grid when it is tiled', async () => {
  await open({ position: 'tiled' });
  expect(marks().length).toBeGreaterThan(8);
  expect(new Set(marks().map(({ width }) => width))).toEqual(new Set(['20%']));
});
