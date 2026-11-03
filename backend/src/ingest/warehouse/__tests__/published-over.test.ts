const findFirst = jest.fn();

jest.mock('../../../config/prisma', () => ({
  prisma: { externalJobLinkVersion: { findFirst: (...args: unknown[]) => findFirst(...args) } },
}));

import { publishedOverCheck } from '../published-over';

beforeEach(() => jest.clearAllMocks());

describe('publishedOverCheck', () => {
  it('names the check a person published the record over', async () => {
    findFirst.mockResolvedValueOnce({ version: 3 }).mockResolvedValueOnce({
      note: 'DESCRIPTION_TOO_SHORT',
    });
    await expect(publishedOverCheck('l1')).resolves.toBe('DESCRIPTION_TOO_SHORT');
    // The engine's decision before that publish, never one after it.
    expect(findFirst.mock.calls[1][0].where).toMatchObject({ linkId: 'l1', version: { lt: 3 } });
  });

  it('is null when no one published it by hand', async () => {
    findFirst.mockResolvedValueOnce(null);
    await expect(publishedOverCheck('l1')).resolves.toBeNull();
    expect(findFirst).toHaveBeenCalledTimes(1);
  });

  it('is null when the person published it without overriding a check', async () => {
    findFirst.mockResolvedValueOnce({ version: 2 }).mockResolvedValueOnce(null);
    await expect(publishedOverCheck('l1')).resolves.toBeNull();
  });
});
