import { searchJobsSchema } from '../search.schema';

const parse = (query: Record<string, unknown>) => searchJobsSchema.shape.query.safeParse(query);

describe('the job search query', () => {
  it.each([
    ['workMode', 'REMOTE'],
    ['workMode', 'REMOTE,HYBRID'],
    ['workMode', 'REMOTE|HYBRID'],
    ['shiftType', 'DAY|NIGHT'],
    ['experienceLevel', 'SENIOR|LEAD'],
    ['educationRequired', 'BACHELORS|MASTERS'],
    ['companyType', 'MNC|STARTUP'],
    ['experienceLevel', '!FRESHER'],
  ])('takes %s=%s', (field, value) => {
    const result = parse({ [field]: value });
    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({ [field]: value });
  });

  it.each([
    ['workMode', 'MOON', 'Invalid work mode'],
    ['workMode', 'REMOTE,MOON', 'Invalid work mode'],
    ['companyType', 'UNICORN', 'Invalid company type'],
    ['experienceLevel', '', 'Invalid experience level'],
  ])('refuses %s=%s', (field, value, message) => {
    const result = parse({ [field]: value });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe(message);
  });

  it('asks for none of them by default', () => {
    expect(parse({}).success).toBe(true);
  });
});
