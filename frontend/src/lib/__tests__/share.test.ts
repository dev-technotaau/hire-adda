/**
 * Sharing a job (lib/share.ts): always its public page, which anyone can
 * open, and a copied link when the device has no share sheet.
 */
jest.mock('@/components/ui/Toast', () => ({
  showToast: { success: jest.fn(), error: jest.fn() },
}));

import { showToast } from '@/components/ui/Toast';
import { publicJobUrl, shareLink } from '../share';

describe('publicJobUrl', () => {
  it('is the public job page on this origin', () => {
    expect(publicJobUrl({ slug: 'accountant-a1b2c3d4' })).toBe(
      `${window.location.origin}/jobs/accountant-a1b2c3d4`,
    );
    expect(publicJobUrl({ slug: 'accountant-a1b2c3d4', postingVisibility: 'PUBLIC' })).toBe(
      `${window.location.origin}/jobs/accountant-a1b2c3d4`,
    );
  });

  it('is null for a job without a public page', () => {
    expect(publicJobUrl({ slug: null })).toBeNull();
    expect(publicJobUrl({ slug: 'internal-a1b2c3d4', postingVisibility: 'INTERNAL' })).toBeNull();
  });
});

describe('shareLink', () => {
  const nav = navigator as Navigator & { share?: unknown; clipboard?: unknown };

  afterEach(() => {
    delete (nav as { share?: unknown }).share;
    jest.clearAllMocks();
  });

  it('uses the share sheet when there is one', async () => {
    const share = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(nav, 'share', { value: share, configurable: true });
    await shareLink('Accountant', 'https://hireadda.in/jobs/x');
    expect(share).toHaveBeenCalledWith({ title: 'Accountant', url: 'https://hireadda.in/jobs/x' });
    expect(showToast.success).not.toHaveBeenCalled();
  });

  it('treats closing the share sheet as done', async () => {
    const share = jest
      .fn()
      .mockRejectedValue(Object.assign(new Error('closed'), { name: 'AbortError' }));
    Object.defineProperty(nav, 'share', { value: share, configurable: true });
    await shareLink('Accountant', 'https://hireadda.in/jobs/x');
    expect(showToast.success).not.toHaveBeenCalled();
    expect(showToast.error).not.toHaveBeenCalled();
  });

  it('copies the link without a share sheet', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(nav, 'clipboard', { value: { writeText }, configurable: true });
    await shareLink('Accountant', 'https://hireadda.in/jobs/x');
    expect(writeText).toHaveBeenCalledWith('https://hireadda.in/jobs/x');
    expect(showToast.success).toHaveBeenCalledWith('Link copied');
  });
});
