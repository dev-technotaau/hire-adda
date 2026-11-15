/**
 * Segment rules on contact fields (typed attributes) and the lead score.
 */
jest.mock('../../config/env', () => ({
  env: { WHATSAPP_OPT_OUT_KEYWORDS: 'STOP', DEFAULT_COUNTRY_CODE: '91' },
}));
jest.mock('../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../config/redis', () => ({ redis: {} }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/feature-flags', () => ({
  isFeatureEnabled: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../utils/whatsapp-realtime', () => ({ emitWa: jest.fn() }));
jest.mock('../storage.service', () => ({
  deleteFileFromR2: jest.fn(),
  downloadFileFromR2: jest.fn(),
  putBufferToR2: jest.fn(),
  getFileUrl: jest.fn(),
  uploadFileToR2: jest.fn(),
}));

import { Prisma } from '@prisma/client';
import { segmentContactWhere } from '../whatsapp-contact.service';

const NOW = Date.UTC(2026, 10, 15, 12, 0, 0);
const one = (field: string, operator: string, value?: unknown) =>
  segmentContactWhere({ rules: [{ field, operator, value }] } as never, NOW);
const missing = { attributes: { path: ['k'], equals: Prisma.DbNull } };

describe('segment rules on contact fields', () => {
  it('compares numbers as numbers', () => {
    expect(one('attr.k', 'gt', '1,000')).toEqual({
      isBlocked: false,
      AND: [{ attributes: { path: ['k'], gt: 1000 } }],
    });
    expect(one('attr.k', 'lte', 5)).toEqual({
      isBlocked: false,
      AND: [{ attributes: { path: ['k'], lte: 5 } }],
    });
  });

  it('compares dates as YYYY-MM-DD, written either way', () => {
    expect(one('attr.k', 'before', '01/12/2026')).toEqual({
      isBlocked: false,
      AND: [{ attributes: { path: ['k'], lt: '2026-12-01' } }],
    });
    expect(one('attr.k', 'withinNextDays', 7)).toEqual({
      isBlocked: false,
      AND: [
        {
          AND: [
            { attributes: { path: ['k'], gte: '2026-11-15' } },
            { attributes: { path: ['k'], lte: '2026-11-22' } },
          ],
        },
      ],
    });
  });

  it('matches "is 5" whether it was stored as 5 or as "5"', () => {
    expect(one('attr.k', 'equals', '5')).toEqual({
      isBlocked: false,
      AND: [
        {
          OR: [
            { attributes: { path: ['k'], equals: '5' } },
            { attributes: { path: ['k'], equals: 5 } },
          ],
        },
      ],
    });
  });

  it('counts contacts without a value as "is not" and "none of"', () => {
    expect(one('attr.k', 'not', 'Gold')).toEqual({
      isBlocked: false,
      AND: [{ OR: [{ NOT: { attributes: { path: ['k'], equals: 'Gold' } } }, missing] }],
    });
    expect(one('attr.k', 'notIn', ['Gold', 'Silver'])).toEqual({
      isBlocked: false,
      AND: [
        {
          OR: [
            {
              NOT: {
                OR: [
                  { attributes: { path: ['k'], equals: 'Gold' } },
                  { attributes: { path: ['k'], equals: 'Silver' } },
                ],
              },
            },
            missing,
          ],
        },
      ],
    });
  });

  it('reads yes/no stored as a boolean or as text', () => {
    expect(one('attr.k', 'isTrue')).toEqual({
      isBlocked: false,
      AND: [
        {
          OR: [
            { attributes: { path: ['k'], equals: true } },
            { attributes: { path: ['k'], equals: 'true' } },
            { attributes: { path: ['k'], equals: 'yes' } },
          ],
        },
      ],
    });
  });

  it('targets the lead score', () => {
    expect(one('score', 'gte', '50')).toEqual({ isBlocked: false, AND: [{ score: { gte: 50 } }] });
    expect(one('score', 'gte', 'lots')).toEqual({ isBlocked: false });
  });
});
