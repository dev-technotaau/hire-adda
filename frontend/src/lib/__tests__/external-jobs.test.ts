/**
 * External jobs on candidate surfaces (lib/external-jobs.ts, lib/job-apply.ts,
 * lib/utils.ts jobPostedAt): every apply goes through /go/job/{id}, the
 * posted date is the source's, and unknown experience or job type is never
 * shown as a real value.
 */
import {
  experienceText,
  externalApplyHref,
  isExternalJob,
  jobTypeKnown,
  sourceLogoOf,
} from '../external-jobs';
import { appliesOnPlatform, candidateApplyHref, resolveApplyAction } from '../job-apply';
import { jobPostedAt } from '../utils';

const ID = '9b2f1a3c-1d2e-4f5a-8b9c-0d1e2f3a4b5c';

describe('isExternalJob', () => {
  it('recognises the origin or the external block', () => {
    expect(isExternalJob({ origin: 'EXTERNAL' })).toBe(true);
    expect(isExternalJob({ external: { applyPath: `/go/job/${ID}` } })).toBe(true);
    expect(isExternalJob({ origin: 'NATIVE' })).toBe(false);
    expect(isExternalJob(null)).toBe(false);
  });
});

describe('externalApplyHref', () => {
  it('goes through /go/job with the surface', () => {
    expect(externalApplyHref(ID, 'card')).toBe(`/go/job/${ID}?surface=card`);
  });
});

describe('experienceText', () => {
  it('shows the range when the source gave one', () => {
    expect(experienceText({ experienceMin: 2, experienceMax: 5 })).toBe('2-5+ yrs');
  });

  it('says it was not given instead of claiming 0 years', () => {
    expect(experienceText({ experienceMin: 0, experienceKnown: false })).toBe(
      'Experience not given',
    );
    expect(experienceText({ experienceMin: 0, external: { experienceKnown: false } })).toBe(
      'Experience not given',
    );
  });
});

describe('jobTypeKnown', () => {
  it('trusts the external block, then the flag, else assumes known', () => {
    expect(jobTypeKnown({ external: { jobTypeKnown: false } })).toBe(false);
    expect(jobTypeKnown({ jobTypeKnown: false })).toBe(false);
    expect(jobTypeKnown({})).toBe(true);
  });
});

describe('resolveApplyAction', () => {
  it('sends a job from another source through /go/job with its wording', () => {
    const action = resolveApplyAction(
      {
        id: ID,
        origin: 'EXTERNAL',
        applyMethod: 'EXTERNAL_URL',
        external: { attribution: { ctaLabel: 'Apply on acme.com' } },
      },
      'detail',
    );
    expect(action).toEqual({
      kind: 'source',
      href: `/go/job/${ID}?surface=detail`,
      label: 'Apply on acme.com',
    });
  });

  it('never exposes the raw link of a job from another source', () => {
    const action = resolveApplyAction({
      id: ID,
      origin: 'EXTERNAL',
      externalApplyUrl: 'https://track.example/c/1',
    });
    expect(JSON.stringify(action)).not.toContain('track.example');
  });

  it('keeps the native methods', () => {
    expect(resolveApplyAction({ applyMethod: 'IN_PLATFORM' })).toEqual({ kind: 'in_platform' });
    expect(
      resolveApplyAction({
        applyMethod: 'EXTERNAL_URL',
        externalApplyUrl: 'https://www.acme.example/apply',
      }),
    ).toEqual({
      kind: 'external',
      url: 'https://www.acme.example/apply',
      host: 'acme.example',
    });
    expect(
      resolveApplyAction({ applyMethod: 'EXTERNAL_URL', externalApplyUrl: 'javascript:alert(1)' })
        .kind,
    ).toBe('unavailable');
  });

  it('opens the apply form only for jobs that take applications here', () => {
    expect(appliesOnPlatform({ applyMethod: 'IN_PLATFORM' })).toBe(true);
    expect(appliesOnPlatform({ applyMethod: 'IN_PLATFORM', origin: 'EXTERNAL' })).toBe(false);
    expect(appliesOnPlatform({ applyMethod: 'EMAIL' })).toBe(false);
  });

  it('sends signed-in users from a public card to the candidate job page', () => {
    expect(candidateApplyHref(ID)).toBe(`/candidate/jobs/${ID}?action=apply`);
  });
});

describe('jobPostedAt', () => {
  const base = { createdAt: '2026-10-20T10:00:00.000Z', publishedAt: '2026-10-21T10:00:00.000Z' };

  it('prefers the source’s posting date for a job from another source', () => {
    expect(jobPostedAt({ ...base, external: { postedAt: '2026-10-01T00:00:00.000Z' } })).toBe(
      '2026-10-01T00:00:00.000Z',
    );
    expect(jobPostedAt({ ...base, postedAt: '2026-10-02T00:00:00.000Z' })).toBe(
      '2026-10-02T00:00:00.000Z',
    );
    expect(jobPostedAt({ ...base, sourcePostedAt: '2026-10-03T00:00:00.000Z' })).toBe(
      '2026-10-03T00:00:00.000Z',
    );
  });

  it('is when a native job went live, else when it was written', () => {
    expect(jobPostedAt(base)).toBe(base.publishedAt);
    expect(jobPostedAt({ createdAt: base.createdAt })).toBe(base.createdAt);
  });
});

describe('sourceLogoOf', () => {
  const logo = {
    logoUrl: 'https://zunastatic-abf.kxcdn.com/images/global/jobs_by_adzuna.png',
    linkUrl: 'https://www.adzuna.in',
    rel: 'nofollow sponsored',
    minLogoPx: [116, 23] as [number, number],
    sourceName: 'Adzuna',
  };

  it("takes a search hit's logo", () => {
    expect(sourceLogoOf({ sourceLogo: logo })).toEqual(logo);
  });

  it("builds it from a job page's attribution", () => {
    expect(
      sourceLogoOf({
        external: {
          attribution: {
            cardLabel: 'via Adzuna',
            detailLine: 'Via Adzuna',
            ctaLabel: 'Apply on adzuna.in',
            rel: logo.rel,
            sourceName: logo.sourceName,
            linkUrl: logo.linkUrl,
            logoUrl: logo.logoUrl,
            minLogoPx: logo.minLogoPx,
            destinationHost: 'adzuna.in',
          },
        },
      }),
    ).toEqual(logo);
  });

  it('is null for a source without one', () => {
    expect(sourceLogoOf({})).toBeNull();
    expect(
      sourceLogoOf({
        external: {
          attribution: {
            cardLabel: 'Company site',
            detailLine: "Listed on Acme's careers site",
            ctaLabel: "Apply on Acme's site",
            rel: 'nofollow',
            sourceName: 'Lever',
            linkUrl: null,
            logoUrl: null,
            destinationHost: 'jobs.lever.co',
          },
        },
      }),
    ).toBeNull();
  });
});
