/**
 * A job card as the server sends it is what React finds in the browser. From
 * 24 Oct to 26 Dec 2026 it wasn't: the company's line was a paragraph with a
 * block in it (the badge's tooltip). A browser closes such a paragraph early,
 * so every visitor's browser threw the job list away and drew it again.
 */
import { act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ComponentProps } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server.edge';
import PublicJobCard from '../PublicJobCard';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => '/jobs',
  useSearchParams: () => new URLSearchParams(),
}));

type Job = ComponentProps<typeof PublicJobCard>['job'];
const company = { id: 'c1', slug: 'example-company', companyName: 'Example Company' };
const job: Job = {
  id: 'j1',
  slug: 'example-role',
  title: 'Example role',
  description: '<p>An example, only for this test.</p>',
  location: 'Example City',
  experienceMin: 1,
  createdAt: '2026-12-20T10:00:00.000Z',
  skillsRequired: ['Example skill'],
  company,
} as Job;

it.each<[string, Partial<Job>]>([
  ['from another site', { origin: 'EXTERNAL', sourceLabel: 'Company site' }],
  ['of a verified company', { company: { ...company, isVerified: true } }],
  ['of a company with reviews', { company: { ...company, averageRating: 4.2, totalReviews: 12 } }],
  ['of a confidential company', { isConfidential: true, company: null }],
])('is drawn once for a job %s', async (_, more) => {
  const card = (
    <QueryClientProvider client={new QueryClient()}>
      <PublicJobCard job={{ ...job, ...more }} />
    </QueryClientProvider>
  );
  const box = document.createElement('div');
  box.innerHTML = renderToString(card);
  document.body.append(box);
  const drawnAgain = jest.fn();
  let root: Root | undefined;
  await act(async () => {
    root = hydrateRoot(box, card, { onRecoverableError: drawnAgain });
  });
  expect(box).toHaveTextContent('Example role');
  expect(drawnAgain).not.toHaveBeenCalled();
  act(() => root!.unmount());
  box.remove();
});
