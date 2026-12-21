/** @jest-environment node */
/**
 * Large WhatsApp attachments go straight from the browser to storage with a
 * signed PUT, and the signed URL names its bucket in the host. Files are kept
 * in a public bucket or a private one by their folder (docs/r2-storage/PLAN.md,
 * 21 Dec 2026), so connect-src allows every bucket of the account, whichever
 * form NEXT_PUBLIC_R2_UPLOAD_ORIGIN is set in.
 */
import { NextRequest } from 'next/server';

jest.mock('@/lib/page-cache', () => ({
  answerFromPageCache: async () => null,
  isPageCacheFill: () => false,
  PLACEHOLDER_NONCE: 'aGEtcGFnZS1jYWNoZS0wMDAwLW5vbmNlLXBsYWNlaG9sZGVy',
}));

import { proxy } from '@/proxy';

const ACCOUNT = '0123456789abcdef0123456789abcdef';

async function connectSrc(): Promise<string> {
  const res = await proxy(new NextRequest('https://hireadda.in/jobs'));
  const policy = res.headers.get('content-security-policy') ?? '';
  return policy.split(';').find((d) => d.trim().startsWith('connect-src')) ?? '';
}

afterEach(() => {
  delete process.env.NEXT_PUBLIC_R2_UPLOAD_ORIGIN;
});

describe('connect-src for signed uploads', () => {
  it('allows every bucket of the account when set to one bucket’s host', async () => {
    process.env.NEXT_PUBLIC_R2_UPLOAD_ORIGIN = `https://hire-adda.${ACCOUNT}.r2.cloudflarestorage.com`;
    const src = await connectSrc();
    expect(src).toContain(`https://hire-adda.${ACCOUNT}.r2.cloudflarestorage.com`);
    expect(src).toContain(`https://*.${ACCOUNT}.r2.cloudflarestorage.com`);
  });

  it('allows every bucket of the account when set to the account endpoint', async () => {
    process.env.NEXT_PUBLIC_R2_UPLOAD_ORIGIN = `https://${ACCOUNT}.r2.cloudflarestorage.com`;
    expect(await connectSrc()).toContain(`https://*.${ACCOUNT}.r2.cloudflarestorage.com`);
  });

  it('adds only the origin given for any other host, and nothing when unset', async () => {
    process.env.NEXT_PUBLIC_R2_UPLOAD_ORIGIN = 'https://uploads.example.com';
    const src = await connectSrc();
    expect(src).toContain('https://uploads.example.com');
    expect(src).not.toContain('r2.cloudflarestorage.com');
    delete process.env.NEXT_PUBLIC_R2_UPLOAD_ORIGIN;
    expect(await connectSrc()).not.toContain('r2.cloudflarestorage.com');
  });
});

describe('the website’s proxy to the API', () => {
  it('gets no page policy here: it sets its own, so a file keeps its sandbox', async () => {
    const res = await proxy(
      new NextRequest(
        'https://hireadda.in/api/proxy/super-admin/email/threads/t/messages/m/attachments/0',
      ),
    );
    expect(res.headers.get('content-security-policy')).toBeNull();
    expect(res.headers.get('x-nonce')).toBeNull();
  });
});
