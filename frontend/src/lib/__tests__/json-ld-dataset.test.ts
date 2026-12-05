/**
 * Dataset markup (lib/json-ld.ts datasetSchema), 5 Dec 2026: only what's true
 * of the list. Its last change when it's known, never "now"; no start date
 * unless one is given; and `variableMeasured` naming what each record holds,
 * not the list's size.
 */
import { datasetSchema } from '../json-ld';

const base = {
  url: '/jobs',
  name: 'Hire Adda — Public Job Board (India)',
  description: 'Continuously-updated dataset of job postings across India.',
};

describe('Dataset markup', () => {
  it('names what each record holds', () => {
    const schema = datasetSchema({ ...base, variables: ['Job title', 'Company'] });
    expect(schema.variableMeasured).toEqual(['Job title', 'Company']);
    expect(datasetSchema(base)).not.toHaveProperty('variableMeasured');
  });

  it('says when it changed only when that’s known, and claims no start date', () => {
    const plain = datasetSchema(base);
    expect(plain).not.toHaveProperty('dateModified');
    expect(plain).not.toHaveProperty('datePublished');
    expect(plain).not.toHaveProperty('temporalCoverage');
    expect(datasetSchema({ ...base, dateModified: '2026-12-04T10:00:00.000Z' })).toMatchObject({
      dateModified: '2026-12-04T10:00:00.000Z',
    });
  });
});
