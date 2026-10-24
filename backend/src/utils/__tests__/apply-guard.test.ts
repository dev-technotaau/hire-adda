/**
 * The external-apply guard (utils/apply-guard.ts, task 0.6, rule L8): the
 * apply API takes applications only for IN_PLATFORM jobs. A Phase 0 exit
 * criterion of the external-jobs scope.
 */
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { ApplyMethod } from '@prisma/client';
import { assertAppliesOnPlatform } from '../apply-guard';
import { AppError } from '../../middleware/error';

describe('assertAppliesOnPlatform', () => {
  it('lets on-platform jobs through, including ones with no method recorded', () => {
    expect(() => assertAppliesOnPlatform(ApplyMethod.IN_PLATFORM)).not.toThrow();
    expect(() => assertAppliesOnPlatform(null)).not.toThrow();
    expect(() => assertAppliesOnPlatform(undefined)).not.toThrow();
  });

  it.each([ApplyMethod.EXTERNAL_URL, ApplyMethod.EMAIL, ApplyMethod.WALK_IN])(
    'refuses %s jobs with a 400 APPLY_OFF_PLATFORM',
    (method) => {
      let caught: unknown;
      try {
        assertAppliesOnPlatform(method);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(AppError);
      expect(caught).toMatchObject({ statusCode: 400, code: 'APPLY_OFF_PLATFORM' });
    }
  );
});
