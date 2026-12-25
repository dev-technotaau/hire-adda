/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Staff views of people's data in the audit log (audit/reads.ts), as requests
 * write them: the community feed's pages (1 Dec 2026), and paths in any case.
 */
import { EventEmitter } from 'events';

const logged: any[] = [];

jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/redis', () => ({
  __esModule: true,
  redis: { set: jest.fn(async () => 'OK') },
}));
jest.mock('../../services/audit.service', () => ({
  AuditService: {
    log: jest.fn(async (entry: any) => {
      logged.push(entry);
    }),
  },
}));

import { auditStaffReads, personalRead } from '../reads';

const ID = '0b8f6c1e-1d2a-4f3b-9c4d-5e6f7a8b9c0d';

/** What's logged when this is opened */
async function open(originalUrl: string, role = 'ADMIN'): Promise<any[]> {
  logged.length = 0;
  const res: any = Object.assign(new EventEmitter(), {
    statusCode: 200,
    locals: {},
    json: () => res,
  });
  const req: any = { method: 'GET', originalUrl, user: { id: 'staff-1', role }, res };
  auditStaffReads()(req, res, () => res.json({ data: { rows: [1, 2] } }));
  res.emit('finish');
  await new Promise((resolve) => setTimeout(resolve, 50));
  return [...logged];
}

describe('the staff dashboard', () => {
  it('has who did what last logged, and its numbers, which name no one, not', () => {
    expect(personalRead('/admin/dashboard/latest')).toMatchObject({ entity: 'User' });
    expect(personalRead('/admin/dashboard')).toBeNull();
    expect(personalRead('/admin/system')).toBeNull();
    expect(personalRead('/admin/system/queues/email-queue/failed')).toMatchObject({
      entity: 'QueueJob',
    });
  });
});

describe('the community feed', () => {
  const feed = (path: string) => personalRead(`/super-admin/community${path}`);

  it('has its posts, reports and Bulk Post logged', () => {
    for (const path of ['', '/removal', '/versions/3']) {
      expect(feed(`/posts/${ID}${path}`)).toEqual({
        action: 'ADMIN_DATA_VIEWED',
        entity: 'CommunityPost',
        entityId: ID,
        pathOnly: true,
      });
    }
    for (const path of ['/posts', '/schedule']) {
      expect(feed(path)).toMatchObject({ entity: 'CommunityPost', entityId: null, pathOnly: true });
    }
    expect(feed('/reports')).toMatchObject({ entity: 'CommunityReport', pathOnly: true });
    for (const path of ['items', `items/${ID}`, `sources/${ID}`]) {
      expect(feed(`/batches/${ID}/${path}`)).toMatchObject({
        entity: 'CommunityImport',
        entityId: ID,
        pathOnly: true,
      });
    }
  });

  it('has nothing logged for pages that show no one’s details', () => {
    const others = [
      '/posts/ids',
      '/posts/options',
      `/posts/${ID}/history`,
      `/batches/${ID}`,
      '/blocked',
      '/insights',
      '/settings',
    ];
    expect(others.filter((path) => feed(path) !== null)).toEqual([]);
  });

  it('never has what was searched for or chosen in the log', async () => {
    const entries = await open(
      '/api/v1/super-admin/community/posts?q=98765+43210&publisher=Ravi+Kumar&page=2'
    );
    expect(entries).toEqual([
      expect.objectContaining({
        action: 'ADMIN_DATA_VIEWED',
        entity: 'CommunityPost',
        performedBy: 'staff-1',
        details: expect.objectContaining({
          url: '/api/v1/super-admin/community/posts',
          rows: 2,
        }),
      }),
    ]);
    expect(JSON.stringify(entries)).not.toMatch(/98765|Ravi/);
  });
});

describe('every page', () => {
  it('keeps its search, unless its rule leaves it out', async () => {
    const [entry] = await open('/api/v1/super-admin/users?q=asha&token=abc');
    expect(entry.details.url).toBe('/api/v1/super-admin/users?q=asha&token=[REDACTED]');
  });

  it('is logged whatever the case of its address: Express finds it in any', async () => {
    const [post] = await open(`/API/v1/Super-Admin/Community/Posts/${ID.toUpperCase()}`);
    expect(post).toMatchObject({ entity: 'CommunityPost', entityId: ID });
    expect(await open('/api/V1/super-admin/USERS')).toHaveLength(1);
  });

  it('is logged only for staff', async () => {
    expect(await open('/api/v1/super-admin/community/posts', 'CANDIDATE')).toEqual([]);
  });
});
