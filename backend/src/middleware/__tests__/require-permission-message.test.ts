/**
 * A refused permission is named with its path: an admin without it on the
 * resume watermark page was told "Required: View." (18 Nov 2026).
 */
jest.mock('../../services/permission.service', () => ({
  getEffectivePermissions: async () => ({ grants: [] }),
  resolve: () => false,
}));

import type { Request, Response } from 'express';
import { requirePermission } from '../require-permission';

describe('a refused permission', () => {
  it('is named with its path', async () => {
    const next = jest.fn();
    const req = { user: { id: 'admin-1', role: 'ADMIN' } } as unknown as Request;
    await requirePermission('resume_watermark.on_platform.view')(req, {} as Response, next);
    expect(next.mock.calls[0][0]).toMatchObject({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message:
        'You do not have permission to do this. Required: Resume watermark › On-platform resumes › View.',
    });
  });
});
