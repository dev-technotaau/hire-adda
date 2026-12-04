/**
 * The job forms' new fields (28 Nov 2026; docs/benefits-and-job-fields/PLAN.md):
 * what a save sends for the offer (the list, its names and the two switches
 * in step, never a work mode), the summary's limit, the share text and the
 * saved-search label.
 */
import { JOB_SUMMARY_MAX, buildJobPayload, findJobFormProblem } from '../job-form';
import { shareTextFor } from '../job-share';
import { searchFiltersLabel } from '../search-filters-label';
import type { CreateJobRequest } from '@/types/job';

const base: CreateJobRequest = {
  title: 'Accountant',
  description: '<p>Keep the books for a growing team.</p>',
  location: 'Pune',
  skillsRequired: ['Tally'],
};

describe('a job form’s offer on save', () => {
  it('sends the list as stored, with its names and the two switches in step', () => {
    const payload = buildJobPayload(
      {
        ...base,
        benefitItems: [
          { key: 'accommodation', note: 'At the plant' },
          { key: 'hybrid_work' },
          { key: 'custom', label: 'Diwali hamper', group: 'culture' },
        ],
        relocationAssistance: true,
      },
      'create',
    );
    expect(payload.benefitItems).toEqual([
      { key: 'accommodation', note: 'At the plant' },
      { key: 'custom', label: 'Diwali hamper', group: 'culture' },
    ]);
    expect(payload.jobPerks).toEqual(['Accommodation provided', 'Diwali hamper']);
    expect(payload.accommodationProvided).toBe(true);
    expect(payload.relocationAssistance).toBe(false);
  });

  it('trims the role and summary', () => {
    const payload = buildJobPayload({ ...base, role: '  Accountant ', summary: ' Hi ' }, 'update');
    expect(payload.role).toBe('Accountant');
    expect(payload.summary).toBe('Hi');
  });

  it('refuses a summary over its limit, on the Description step', () => {
    const problem = findJobFormProblem({ ...base, summary: 'x'.repeat(JOB_SUMMARY_MAX + 1) });
    expect(problem?.section).toBe('description');
    expect(problem?.field).toBe('summary');
    expect(findJobFormProblem({ ...base, summary: 'x'.repeat(JOB_SUMMARY_MAX) })).toBeNull();
  });
});

describe('the share text', () => {
  it('adds the summary when the job has one, cut at 200 characters', () => {
    expect(shareTextFor({ id: '1', title: 'Accountant', location: 'Pune' })).toBe(
      'Accountant (Pune)',
    );
    expect(
      shareTextFor({ id: '1', title: 'Accountant', location: 'Pune', summary: 'Own the books.' }),
    ).toBe('Accountant (Pune): Own the books.');
    const long = shareTextFor({ id: '1', title: 'A', summary: 'y'.repeat(300) });
    expect(long.endsWith('…')).toBe(true);
    expect(long.length).toBeLessThanOrEqual('A: '.length + 200);
  });
});

describe('a saved search’s Benefits filter in words', () => {
  it('names the picks and the candidate’s own', () => {
    expect(searchFiltersLabel({ benefits: 'pf|esi' })).toContain('Offers Provident Fund (PF), ESI');
    expect(searchFiltersLabel({ benefitsMine: 'true' })).toContain('Offers their benefits');
  });
});
