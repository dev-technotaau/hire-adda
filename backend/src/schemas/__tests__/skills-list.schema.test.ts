/**
 * Skills reaching the API as one entry ("React, TypeScript", a pasted column)
 * are stored as the skills they hold (18 Nov 2026), on every route that takes
 * a list of skills.
 */
// The rich text sanitiser's DOMPurify loads jsdom, whose @exodus/bytes is an ES
// module CI's Jest can't require (18 Nov 2026); skills hold no HTML.
jest.mock('isomorphic-dompurify', () => ({
  __esModule: true,
  default: { sanitize: (dirty: string) => dirty },
  clearWindow: () => undefined,
}));

import { requirementBodySchema } from '../assisted-hiring.schema';
import { updateCandidateProfileSchema } from '../candidate.schema';
import { createJobSchema, updateJobSchema } from '../job.schema';

describe('skills on the API', () => {
  it("splits a job's skills written as one entry", () => {
    const body = updateJobSchema.shape.body.parse({
      skillsRequired: ['React, Node.js', 'react'],
      niceToHaveSkills: ['Docker\nKubernetes'],
    });
    expect(body.skillsRequired).toEqual(['React', 'Node.js']);
    expect(body.niceToHaveSkills).toEqual(['Docker', 'Kubernetes']);
  });

  it('still needs one required skill when a job is posted', () => {
    const result = createJobSchema.shape.body.safeParse({ skillsRequired: [' , '] });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path[0] === 'skillsRequired')).toBe(true);
    }
  });

  it("splits a candidate's skills", () => {
    const body = updateCandidateProfileSchema.shape.body.parse({
      skills: ['Sales & Negotiation; Field Sales'],
    });
    expect(body.skills).toEqual(['Sales & Negotiation', 'Field Sales']);
  });

  it("splits an assisted hiring brief's skills before its limits apply", () => {
    expect(
      requirementBodySchema.parse({ preferredSkills: ['Excel, Tally'] }).preferredSkills
    ).toEqual(['Excel', 'Tally']);
    // A skill over 60 characters is still cut to 60, as before
    expect(
      requirementBodySchema.parse({ preferredSkills: ['x'.repeat(61)] }).preferredSkills?.[0]
    ).toHaveLength(60);
  });
});
