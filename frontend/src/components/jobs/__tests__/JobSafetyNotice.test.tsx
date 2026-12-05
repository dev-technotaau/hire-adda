/**
 * The end of every job page (components/jobs/JobSafetyNotice.tsx, 5 Dec
 * 2026): the card on job scams, then the disclaimer.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import JobSafetyNotice, { FAKE_JOBS_HREF } from '../JobSafetyNotice';

const ROOT = path.resolve(__dirname, '../../../..');
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

describe('the card on job scams', () => {
  it('says never to pay, and links the guide to spotting a fake job', () => {
    render(<JobSafetyNotice />);
    const card = screen.getByRole('region', { name: 'Beware of job scams' });
    expect(card).toHaveTextContent('Hire Adda never asks you to pay for a job or an interview');
    expect(within(card).getByRole('link', { name: 'How to spot a fake job' })).toHaveAttribute(
      'href',
      '/community-guidelines#fake-jobs',
    );
  });

  it('opens the page’s Report form, and has no Report button without one', () => {
    const onReport = jest.fn();
    const { unmount } = render(<JobSafetyNotice onReport={onReport} />);
    fireEvent.click(screen.getByRole('button', { name: 'Report this job' }));
    expect(onReport).toHaveBeenCalledTimes(1);
    unmount();

    render(<JobSafetyNotice />);
    expect(screen.queryByRole('button', { name: 'Report this job' })).toBeNull();
  });

  it('links a section the Community Guidelines still has', () => {
    expect(FAKE_JOBS_HREF.endsWith('#fake-jobs')).toBe(true);
    expect(read('src/app/community-guidelines/page.tsx')).toContain("id: 'fake-jobs',");
  });
});

describe('the disclaimer', () => {
  it('asks people to check the employer, and links the policies', () => {
    const { container } = render(<JobSafetyNotice />);
    expect(container).toHaveTextContent('please check each employer for yourself');
    expect(screen.getByRole('link', { name: 'Community Guidelines' })).toHaveAttribute(
      'href',
      '/community-guidelines',
    );
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute(
      'href',
      '/terms',
    );
    expect(screen.getByRole('link', { name: 'full Disclaimer' })).toHaveAttribute(
      'href',
      '/disclaimer',
    );
  });

  it('is never quoted as a job’s summary in search results', () => {
    const { container } = render(<JobSafetyNotice />);
    expect(container.firstElementChild).toHaveAttribute('data-nosnippet');
  });
});

it.each([
  'src/components/job-search/PublicJobDetailView.tsx',
  'src/app/candidate/jobs/[id]/page.tsx',
])('%s ends with the card and the disclaimer', (file) => {
  expect(read(file)).toContain('<JobSafetyNotice');
});
